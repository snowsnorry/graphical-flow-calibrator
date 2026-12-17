import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { simulation } from '../scripts/demo.js';
import { client } from '../src/api.js';
import { isLiveSkin, skinUrl } from '../src/window.js';
import { preview, readShot, blockedReason, identityWarning, validMultiplier } from '../src/calibration.js';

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

test('overlay responds synchronously and limits framing to an exact same-host origin', () => {
  const code = readFileSync('dist/graphical-flow-calibrator.reaplugin/plugin.js','utf8');
  const plugin = runInNewContext(code + '\ncreatePlugin({})');
  const policy = (referer, host = 'tablet.test:9100', embed = '1') => {
    const request = { endpoint: 'ui', query: {embed}, headers: {host, referer} };
    return plugin.__httpRequestHandler(request).headers['Content-Security-Policy'];
  };
  const self = /frame-ancestors 'self';/;
  const ref = 'http://Tablet.test:31234/brew?shot=123';
  assert.match(policy(ref), /frame-ancestors 'self' http:\/\/tablet\.test:31234;/);
  assert.match(policy('https://tablet.test/'), /frame-ancestors 'self' https:\/\/tablet\.test:443;/);
  assert.match(policy(ref, 'tablet.test:8080', '0'), self);
  for (const host of ['', 'tablet.test; *', 'tablet.test:65536', '*.test']) assert.match(policy(ref, host), self);
  for (const invalid of [undefined, 'http://outside.test/', 'http://tablet.test.evil/', 'http://tablet.test@evil/',
    'http://user@tablet.test/', 'file://tablet.test/', 'http://tablet.test:0/', 'http://tablet.test:65536/',
    'http://tablet.test:3000; *', 'http://tablet.test:31234/\r\nX-Fake: test']) assert.match(policy(invalid), self);
});

test('cross-port frames require a live matching skin, with no default port fallback', () => {
  const url = 'http://tablet.test:9100/ui';
  const status = { serving: true, port: 31234 };
  assert.ok(isLiveSkin(url, 'http://tablet.test:31234/brew', status));
  for (const ref of ['', 'https://tablet.test:31234/', 'http://tablet.test:3000/', 'http://outside.test:31234/']) {
    assert.equal(isLiveSkin(url, ref, status), false);
  }
  for (const bad of [null, {}, { serving:false, port:3000 }, { serving:true, port:'3000' },
    { serving:true, port:0 }, { serving:true, port:65536 }]) {
    assert.equal(isLiveSkin(url, 'http://tablet.test:3000/', bad), false);
  }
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
  assert.equal(manifest.author, 'Oleg Philippov');
  assert.ok(code.includes(readFileSync('LICENSE','utf8')));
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
  assert.equal((await api.shot('demo-4')).base, 1);
  assert.match(identityWarning(await api.shot('demo-2'),view),/different profile/);
});

test('missing or unsupported Recorded defaults to 1 without modifying the source record', async () => {
  const { shot, view, writes } = await setup();
  assert.equal(shot.baseSource, 'recorded');
  for (const machine of [undefined, ...[null, 0, '0.85', 0.8501, 3].map(flowCalibration =>
    ({ ...shot.machine, flowCalibration }))]) {
    const record = { ...shot.record, workflow: { ...shot.record.workflow, machine } };
    const imported = readShot(record, record.id);
    assert.equal(imported.base, 1);
    assert.equal(imported.baseSource, 'default');
    assert.deepEqual(preview([[0, 2]], imported.base, 0.9), [[0, 1.8]]);
    assert.equal(blockedReason(imported, view), '');
    imported.base = 0.85;
    assert.equal(record.workflow.machine?.flowCalibration, machine?.flowCalibration);
  }
  assert.deepEqual(writes(), []);
});

test('history filters by name and warns when recipe versions differ or cannot be verified', async () => {
  const { api, view } = await setup();
  const page = await api.list(5, 2, 'Adaptive v2');
  assert.deepEqual(page.items.map(r => r.id), ['demo-7', 'demo-8']);
  assert.equal(page.total, 24);
  assert.equal((await api.list(0, 30, 'adaptive v2')).total, 0);
  assert.match(identityWarning(await api.shot('demo-7'), view), /different profile/);
  assert.match(identityWarning(await api.shot('demo-8'), view), /profile version is unverified/);
  const other = await api.shot('demo-1');
  other.machine.serialNumber = 'other';
  assert.match(identityWarning(other, view), /different machine/);
});

test('an imported shot can apply to the reviewed active target with no historical identity', async () => {
  const { api, view, writes } = await setup();
  const imported = await api.shot('demo-4');
  assert.match(identityWarning(imported, view), /machine and profile version are unverified/);
  assert.equal(blockedReason(imported, view), '');
  const after = await api.apply(imported, 0.811, view, active);
  assert.equal(after.value, 0.811);
  assert.equal(writes().length, 1);
  assert.equal(JSON.parse(writes()[0].opts.body).profileKey, view.profile.key);
});

test('readback must still point to the reviewed active machine and profile', async () => {
  for (const change of [v => v.target.serial = 'other', v => v.profile.key = 'other',
    v => v.profile.hash = v.profileHash = 'profile:00000000000000000009']) {
    const transport = simulation();
    let posted = false;
    const api = client(async (url, opts) => {
      if (opts.method === 'POST') posted = true;
      const response = await transport(url, opts);
      if (!posted || !url.endsWith('/view')) return response;
      const data = await response.json();
      change(data);
      return { status: 200, json: async () => data };
    });
    await assert.rejects(api.apply(await api.shot('demo-4'), 0.811, await api.view(), active), /Could not verify/);
  }
});

test('history sends profile names with special characters as one query parameter', async () => {
  const name = ' D-Flow / Кофе + 2 & 3? #1 ';
  const api = client(async url => {
    const query = new URL(url, 'http://demo.invalid').searchParams;
    assert.deepEqual(Object.fromEntries(query), {limit:'30', offset:'0', order:'desc', profileTitle:name});
    return { status: 200, json: async () => ({items:[], total:0}) };
  });
  await api.list(0, 30, name);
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
    {profile:{...view.profile,key:'new'}}, {canSetMode:false}, {outsideUpdater:true},
    {profile:{...view.profile,title:'Another'}}, {target:{...view.target,model:'other'}},
    {target:null}, {target:{...view.target,serial:'0'}}, {calibrationWritesAllowed:false},
    {profileHash:'profile:00000000000000000009',profile:{...view.profile,hash:'profile:00000000000000000009'}}
  ]) {
    await assert.rejects(api.apply(shot,0.81,{...view,...patch},active));
  }
  await assert.rejects(api.apply(shot,0.81,view,()=>false));
  await assert.rejects(api.apply(shot,0.8115,view,active));
  const imported = await api.shot('demo-4');
  await assert.rejects(api.apply(imported,0.81,{...view,target:{...view.target,serial:'other'}},active));
  await assert.rejects(api.apply(imported,0.81,{...view,context:'stale'},active));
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
