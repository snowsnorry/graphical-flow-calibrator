import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { simulation } from '../scripts/demo.js';
import { client } from '../src/api.js';
import { skinUrl } from '../src/window.js';
import { preview, readShot, blockedReason, validMultiplier } from '../src/calibration.js';

const active = () => true;
test('return links stay on the API host or the current skin port', () => {
  const url = 'http://tablet.test:8080/api/v1/plugins/test/ui';
  const status = { serving: true, port: 31234 };
  const skin = 'http://tablet.test:31234/';
  assert.equal(skinUrl(url, skin + '?view=brew', status), skin + '?view=brew');
  assert.equal(skinUrl(url, '/history', status), skin + 'history');
  assert.equal(skinUrl(url, null), 'http://tablet.test:3000/');
  for (const unsafe of ['http://tablet.test:9999/', 'http://other.test/', '//outside.test',
    '/\\outside.test', 'javascript:alert(1)', 'http://user:pass@tablet.test:31234/']) {
    assert.equal(skinUrl(url, unsafe, status), skin);
  }
});

test('only the live skin port can embed the plugin across origins', async () => {
  const code = readFileSync('dist/graphical-flow-calibrator.reaplugin/plugin.js','utf8');
  const fetch = async url => {
    assert.equal(url, 'http://localhost:8080/api/v1/webui/server/status');
    return { json: async () => ({ serving: true, port: 31234 }) };
  };
  const plugin = runInNewContext(code + '\ncreatePlugin({})', { fetch, setTimeout, clearTimeout });
  const policy = async host => {
    const request = { endpoint: 'ui', query: {embed:'1'}, headers: {host, referer:'https://outside.test/'} };
    return (await plugin.__httpRequestHandler(request)).headers['Content-Security-Policy'];
  };
  assert.match(await policy('tablet.test:8080'), /frame-ancestors 'self' tablet\.test:31234;/);
  assert.match(await policy('tablet.test; *'), /frame-ancestors 'self';/);
  assert.doesNotMatch(await policy('tablet.test:8080'), /outside/);
});
async function setup(intercept = () => {}) {
  const calls = [];
  const send = simulation();
  const api = client(async (url, opts) => {
    calls.push({url, opts});
    return intercept(url, opts) ?? send(url, opts);
  });
  const shot = await api.shot('demo-0');
  const view = await api.view();
  return { api, shot, view, writes: () => calls.filter(c => c.opts.method === 'POST') };
}

test('the package exposes only the menu and static UI', () => {
  const base = 'dist/graphical-flow-calibrator.reaplugin/';
  const manifest = JSON.parse(readFileSync(base + 'manifest.json'));
  const code = readFileSync(base + 'plugin.js','utf8');
  const plugin = runInNewContext(code + '\ncreatePlugin({})');
  assert.equal(plugin.id, manifest.id);
  assert.equal(plugin.version, manifest.version);
  assert.deepEqual(manifest.permissions, ['api']);
  const handle = plugin.__httpRequestHandler;
  assert.equal(handle({endpoint:'ui', method:'POST'}).status, 405);
  assert.equal(handle({endpoint:'mode'}).status, 404);
  const ui = handle({endpoint:'ui', requestId:42});
  assert.equal(ui.requestId, 42);
  assert.match(ui.body, /start\(window.fetch/);
  assert.doesNotMatch(ui.body, /simulation\(|demo-0|\/machine\/calibration|<script src/);
  assert.equal(JSON.parse(handle({endpoint:'skin'}).body).surfaces[0].menu,'shot-history');
});

test('each sensor uses its own timestamps, ignoring stale or repeated samples', () => {
  const t = Date.parse('2026-01-01T10:00:00Z');
  const sample = (ms, scaleMs, v) => ({
    machine:{timestamp:t+ms, flow:2},
    scale:{timestamp:new Date(t+scaleMs).toISOString(), weightFlow:v}
  });
  const record = {id:'a', workflow:{machine:{flowCalibration:0.8}}, measurements:[
    sample(0,-500,0), sample(100,125,1.5), sample(200,125,1.5), sample(500,375,2)
  ]};
  const shot = readShot(record,'a');
  assert.deepEqual(shot.scale, [[0.125,1.5],[0.375,2]]);
  assert.equal(shot.duration,0.5);
  assert.equal(preview(shot.flow,shot.base,1)[0][1],2.5);
  assert.equal(shot.flow[0][1],2);
  assert.throws(() => readShot(record,'wrong'),/requested shot/);
});

test('the multiplier grid includes both ends and rejects invalid precision', () => {
  for (const n of [0.35,0.351,0.815,1,2]) assert.ok(validMultiplier(n));
  for (const n of [null,NaN,Infinity,'0.8',0.349,2.001,0.8501]) assert.ok(!validMultiplier(n));
});

test('history paginates and handles missing scale or historical calibration', async () => {
  const { api, view } = await setup();
  assert.equal((await api.list(30)).items.length,4);
  await assert.rejects(api.shot('demo-3'),/weight flow/);
  await assert.rejects(api.shot('demo-4'),/calibration/);
  assert.match(blockedReason(await api.shot('demo-2'),view),/same profile/);
});

test('matching Manual change issues exactly one POST and verifies the new state', async () => {
  const { api, shot, view, writes } = await setup();
  assert.deepEqual(writes(),[]);
  const confirmed = await api.apply(shot,0.81,view,active);
  assert.equal(confirmed.value,0.81);
  assert.equal(confirmed.profile.mode,'manual');
  assert.equal(writes().length,1);
  assert.equal(writes()[0].url,'/api/v1/plugins/auto-flow-cal.reaplugin/mode');
  assert.deepEqual(JSON.parse(writes()[0].opts.body),{mode:'manual',value:0.81,profileKey:view.profile.key,context:view.context});
});

test('unverified or changed identities, closed windows and out-of-range values block writes', async () => {
  const {api,shot,view,writes} = await setup();
  for (const patch of [
    {context:'stale'}, {value:1}, {profileHash:null}, {target:{...view.target,serial:'other'}},
    {profile:{...view.profile,key:'new'}}, {canSetMode:false}, {outsideUpdater:true}
  ]) {
    await assert.rejects(api.apply(shot,0.81,{...view,...patch},active));
  }
  await assert.rejects(api.apply(shot,0.81,view,()=>false));
  await assert.rejects(api.apply(shot,0.8115,view,active));
  delete shot.machine.provenanceStatus;
  await assert.rejects(api.apply(shot,0.81,view,active));
  assert.deepEqual(writes(),[]);
});

for (const [label,status,expected] of [
  ['stale context',409,/busy/], ['pending',202,/pending/], ['missing acknowledgement',503,/unconfirmed/],
  ['mismatched readback',200,/Could not verify/], ['network failure',0,/unconfirmed/]
]) {
  test(label + ' never retries or reports verified success', async () => {
    const { api, shot, view, writes } = await setup((url, opts) => {
      if (opts.method !== 'POST') return;
      if (!status) throw Error('network');
      return { status, json: async () => ({saved:true,profile:'Adaptive v2',mode:'manual'}) };
    });
    await assert.rejects(api.apply(shot,0.8,view,active),expected);
    assert.equal(writes().length,1);
  });
}
