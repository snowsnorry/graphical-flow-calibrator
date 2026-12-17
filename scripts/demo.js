// Synthetic shot history. This transport never forwards a request to the network.
export function simulation() {
  const hash = 'profile:1234567890abcdef1234';
  const machine = { provenanceStatus: 'captured', model: 'DE1Plus', serialNumber: 'DEMO' };
  const names = ['Adaptive v2', 'Adaptive v2', 'Blooming espresso', 'Adaptive v2', 'Adaptive v2', 'Turbo shot', 'Adaptive v2'];
  const records = Array.from({ length: 34 }, (_, id) => {
    const title = names[id % names.length];
    const timestamp = new Date(Date.UTC(2026, 11, 16 - Math.floor(id / 3), 9 - id % 3, 43 - id % 7 * 6)).toISOString();
    return {
      id: 'demo-' + id, timestamp,
      workflow: {
        profile: { title }, profileHash: title === names[0] ? hash :
          title === names[2] ? 'profile:00000000000000000001' : 'profile:00000000000000000002',
        machine: { ...machine, flowCalibration: [0.85, 0.839, 0.92, 0.82][id % 4] }
      },
      annotations: { actualDoseWeight: 18, actualYield: 36 + (id * 3 % 9) / 10 }
    };
  });
  // The fifth shot models an import with neither a machine snapshot nor a recipe hash.
  delete records[4].workflow.machine;
  delete records[4].workflow.profileHash;
  // Two earlier Adaptive v2 shots with a different or unknown recipe version.
  records[7].workflow.profileHash = 'profile:00000000000000000003';
  delete records[8].workflow.profileHash;
  const model = {
    value: 0.835, context: 'demo:1', canSetMode: true, profileHash: hash,
    profile: { key: 'demo', title: names[0], hash, mode: 'auto' },
    target: { model: machine.model, serial: machine.serialNumber }
  };
  function measurements(id) {
    const start = Date.parse(records[id].timestamp);
    const duration = 32 - id % 5 * 1.5;
    let weight = 0, last = 0;
    return Array.from({length: Math.round(duration * 10) + 1}, (_, i) => {
      const t = i / 10;
      const pour = Math.max(0, t - 8);
      const tail = Math.max(0, Math.min(1, (duration - t) / 1.2));
      const rate = 1.16 + 0.03 * pour + 0.12 * Math.sin(t * 0.72) + 0.035 * Math.sin(t * 3.8 + id);
      const factor = id === 0 ? 1.177 - 0.005 * (t - 20) : 1.17 - id % 4 * 0.075;
      const flow = (t < 8 ? 4.7 * (1 - Math.exp(-t * 3)) / (1 + Math.exp((t - 5.3) * 2)) +
        1.18 / (1 + Math.exp((6.4 - t) * 3)) : rate * factor) * tail;
      const weightFlow = Math.max(0, (rate + 0.05 * Math.sin(6 * t)) * (1 - Math.exp(-pour / 1.7)) * tail);
      weight += (last + weightFlow) * 0.05;
      last = weightFlow;
      const pressure = id === 5 ? 5 + Math.sin(5 * t) : Math.min(t, 6);
      const profileFrame = t < 8 ? 0 : id === 2 && t > duration - 2 ? 2 : 1;
      return {
        machine: { timestamp: start + i * 100, flow, pressure, profileFrame, state: 'espresso' },
        scale: id === 3 ? null : { timestamp: start + i * 100, weightFlow, weight: id === 6 ? weight * 0.75 : weight }
      };
    });
  }
  return async (url, opts) => {
    const { pathname, searchParams } = new URL(url, 'http://demo.invalid');
    const json = (data, status = 200) => ({ status, json: async () => structuredClone(data) });
    if (pathname.endsWith('/workflow')) return json(records[0].workflow);
    if (pathname.startsWith('/api/v1/profiles/')) {
      const id = decodeURIComponent(pathname.split('/').pop());
      const record = records.find(r => r.workflow.profileHash === id);
      return record ? json({ id, profile: record.workflow.profile }) : json({}, 404);
    }
    if (pathname.endsWith('/shots')) {
      const offset = Number(searchParams.get('offset'));
      const title = searchParams.get('profileTitle');
      const matches = title === null ? records : records.filter(r => r.workflow.profile.title === title);
      return json({ items: matches.slice(offset, offset + Number(searchParams.get('limit'))), total: matches.length });
    }
    const match = pathname.match(/\/shots\/demo-(\d+)$/);
    if (match && records[+match[1]]) return json({ ...records[+match[1]], measurements: measurements(+match[1]) });
    if (pathname.endsWith('/view')) return json(model);
    if (pathname.endsWith('/mode') && opts.method === 'POST') {
      const body = JSON.parse(opts.body);
      if (body.context !== model.context || body.profileKey !== model.profile.key || body.mode !== 'manual') return json({}, 409);
      model.profile.mode = 'manual';
      model.value = model.profile.manualValue = body.value;
      model.context += '1';
      return json({ saved: true, mode: 'manual', profile: model.profile.title, waiting: false });
    }
    return json({}, 404);
  };
}
