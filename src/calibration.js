export function seconds(value) {
  if (typeof value === 'string') {
    if (!value.trim()) return NaN;
    if (!Number.isFinite(Number(value))) return Date.parse(value) / 1000;
    value = Number(value);
  }
  if (!Number.isFinite(value)) return NaN;
  return Math.abs(value) > 1e11 ? value / 1000 : value;
}

function series(measurements, source, field) {
  const values = new Map();
  for (const sample of measurements) {
    const point = sample?.[source];
    const t = seconds(point?.timestamp);
    // Several DE1 frames can contain the very same scale reading.
    if (Number.isFinite(t) && Number.isFinite(point?.[field]) && !values.has(t)) {
      values.set(t, point[field]);
    }
  }
  return [...values].sort((a, b) => a[0] - b[0]);
}

export function validMultiplier(value) {
  return Number.isFinite(value) && value >= 0.35 && value <= 2 &&
    Math.abs(value - Math.round(value * 1000) / 1000) < 1e-9;
}

export function readShot(record, requestedId) {
  if (!record || String(record.id) !== requestedId) throw Error('The requested shot was not returned.');
  const workflow = record.workflow || {};
  const machine = workflow.machine;
  const base = machine?.flowCalibration;
  if (!validMultiplier(base)) throw Error('This shot has no supported flow calibration. Choose another shot.');
  const rows = Array.isArray(record.measurements) ? record.measurements : [];
  const flow = series(rows, 'machine', 'flow');
  const scale = series(rows, 'scale', 'weightFlow');
  if (flow.length < 2 || !flow.some(p => p[1] > 0)) throw Error('This shot has no usable machine flow.');
  if (scale.length < 2 || !scale.some(p => p[1] > 0)) throw Error('This shot has no usable weight flow. Choose a shot recorded with a scale.');
  const start = flow[0][0];
  const duration = flow[flow.length - 1][0] - start;
  if (!Number.isFinite(duration) || duration < 0.001) throw Error('This shot has an invalid time range.');
  // Keep the two original clocks aligned. Clip stale scale readings from outside the shot.
  const relative = points => points.map(([t, v]) => [t - start, v]);
  const weights = relative(scale).filter(([t]) => t >= 0 && t <= duration);
  if (weights.length < 2 || !weights.some(p => p[1] > 0)) throw Error('Scale and machine data do not overlap.');
  return { record, machine, hash: workflow.profileHash, base, start, duration, flow: relative(flow), scale: weights };
}

export function preview(flow, base, value) {
  return flow.map(([t, v]) => [t, v * value / base]);
}

export function blockedReason(shot, view) {
  if (!shot) return 'Choose a shot to calibrate.';
  if (!view) return 'AutoCal unavailable. Check the plugin and refresh.';
  if (view.outsideUpdater) return 'The calibration changed outside AutoCal. Review the value in AutoCal first.';
  if (view.canSetMode !== true || !validMultiplier(view.value) || view.error) {
    return 'AutoCal is not ready. Check the machine and AutoCal, then refresh.';
  }
  const { machine, hash } = shot;
  const target = view.target;
  const profile = view.profile;
  if (machine.provenanceStatus !== 'captured' || !machine.model ||
      !String(machine.serialNumber ?? '').trim() || String(machine.serialNumber) === '0') {
    return 'Preview only. This shot has no verified machine identity.';
  }
  if (!target?.serial || machine.model !== target.model || String(machine.serialNumber) !== String(target.serial)) {
    return 'Preview only. This shot belongs to a different machine.';
  }
  if (typeof hash !== 'string' || !/^profile:[0-9a-f]{20}$/.test(hash) || !view.profileHash) {
    return 'Preview only. Decaid must provide a profile hash for both profiles.';
  }
  if (hash !== view.profileHash || profile?.hash !== hash) {
    return 'Preview only. Load the same profile version on the DE1 and refresh.';
  }
  if (typeof profile.key !== 'string' || !profile.key || !profile.title ||
      !['auto', 'manual'].includes(profile.mode) || !view.context || typeof view.context !== 'string') {
    return 'Preview only. AutoCal did not provide a valid active profile.';
  }
  return '';
}

// Never substitute a newer context for the one the operator reviewed.
export function manualRequest(shot, value, reviewed, fresh) {
  if (!validMultiplier(value) || blockedReason(shot, reviewed) || blockedReason(shot, fresh) ||
      reviewed.context !== fresh.context || reviewed.profile.key !== fresh.profile.key ||
      reviewed.profile.mode !== fresh.profile.mode || reviewed.value !== fresh.value) {
    throw Error('The machine or profile changed. Refresh and review the settings.');
  }
  return { mode: 'manual', value, profileKey: reviewed.profile.key, context: reviewed.context };
}

export function verified(shot, value, view) {
  return !blockedReason(shot, view) && view.profile.mode === 'manual' &&
    view.profile.manualValue === value && view.value === value && !view.profile.awaitingApply;
}
