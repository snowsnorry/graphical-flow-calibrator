import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { simulation } from '../scripts/demo.js';
import { client } from '../src/api.js';

const { AUTOCAL_JS, STREAMLINE_SURFACES_JS } = process.env;

test('Streamline accepts the Brew button, menus and Settings action', { skip: !STREAMLINE_SURFACES_JS }, () => {
  const parser = readFileSync(STREAMLINE_SURFACES_JS, 'utf8').replace(/^export /gm, '');
  const parse = runInNewContext(parser + '\nparseSkinAnswer');
  const code = readFileSync('dist/graphical-flow-calibrator.reaplugin/plugin.js', 'utf8');
  const plugin = runInNewContext(code + '\ncreatePlugin({})');
  const result = parse(JSON.parse(plugin.__httpRequestHandler({ endpoint: 'skin' }).body));
  assert.equal(result.surfaces[0].menu, 'shot-history');
  assert.equal(result.surfaces[0].action.presentation, 'overlay');
  assert.equal(result.surfaces[1].menu, 'profile');
  assert.equal(result.surfaces[1].action.size, 'full');
  assert.equal(result.surfaces[1].action.closeButton, false);
  assert.equal(result.settingsOpen.presentation, 'overlay');
  const brew = result.surfaces.find(s => s.id === 'brew-flow');
  assert.equal(brew.kind, 'tile-hint');
  assert.equal(brew.tile, 'temperature');
  assert.equal(brew.text, '📈 Flow');
  assert.equal(brew.action.type, 'open');
  assert.equal(brew.action.view, 'active-profile');
  assert.equal(brew.action.presentation, 'overlay');
  assert.equal(brew.action.size, 'full');
  assert.equal(result.settingsOpen.view, '');
});

test('AutoCal 2.1.1 on a simulated Decaid host accepts the Manual request', { skip: !AUTOCAL_JS }, async () => {
  const history = simulation();
  const shot = await client(history).shot('demo-0');
  const writes = [];
  const state = {
    devices: [{ type: 'machine', id: 'test', available: true, state: 'connected' }],
    'machine/info': shot.machine,
    'machine/state': { state: { state: 'idle' } },
    'machine/calibration': { flowMultiplier: 0.835 },
    workflow: { profileHash: shot.hash, profile: { title: 'Adaptive v2', version: '2', steps: [{ name: 'Pour' }] } },
    shots: { items: [] }
  };
  const fetch = async (url, opts) => {
    const path = new URL(url).pathname.slice('/api/v1/'.length);
    assert.ok(Object.hasOwn(state, path), path);
    if (opts.method === 'POST') {
      assert.equal(path, 'machine/calibration');
      state[path] = JSON.parse(opts.body);
      writes.push(state[path]);
    }
    return { status: 200, ok: true, json: async () => structuredClone(state[path]) };
  };
  const create = runInNewContext(readFileSync(AUTOCAL_JS, 'utf8') + '\ncreatePlugin',
    { fetch, setTimeout, clearTimeout, setInterval, clearInterval });
  const plugin = create({
    emit() {}, log() {},
    storage(message) {
      if (message.type === 'write') queueMicrotask(() => plugin.onEvent({ name: 'storageWrite', payload: message.data }));
    }
  });
  const api = client(async (url, opts) => {
    const endpoint = url.split('/').pop();
    assert.equal(url, '/api/v1/plugins/auto-flow-cal.reaplugin/' + endpoint);
    const reply = await plugin.__httpRequestHandler({ endpoint, method: opts.method, body: opts.body, query: {} });
    return { status: reply.status, json: async () => JSON.parse(reply.body) };
  });
  try {
    plugin.onLoad({ Enabled: true });
    await plugin.onEvent({ name: 'storageRead', payload: { key: 'calibration-v2', value: null } });
    const view = await api.view();
    assert.equal(view?.canSetMode, true, JSON.stringify(view));
    assert.deepEqual(writes, []);
    const after = await api.apply(shot, 0.81, view, () => true);
    assert.equal(after.profile.mode, 'manual');
    assert.equal(after.value, 0.81);
    assert.deepEqual(writes, [{ flowMultiplier: 0.81 }]);
  } finally {
    plugin.onUnload();
  }
});
