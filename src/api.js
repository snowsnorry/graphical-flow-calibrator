import { manualRequest, readShot, verified } from './calibration.js';

export function client(send) {
  const root = '/api/v1';
  const autocal = root + '/plugins/auto-flow-cal.reaplugin';
  async function request(url, body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), body ? 30000 : 15000);
    try {
      const response = await send(url, {
        method: body ? 'POST' : 'GET', signal: controller.signal, cache: 'no-store', redirect: 'error',
        ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      });
      return { status: response.status, data: await response.json() };
    } finally {
      clearTimeout(timeout);
    }
  }
  async function get(url) {
    const { status, data } = await request(url);
    if (status !== 200 || !data) throw Error('Read failed');
    return data;
  }
  const view = () => get(autocal + '/view').catch(() => null);
  return {
    view,
    workflow: () => get(root + '/workflow'),
    skinStatus: () => get(root + '/webui/server/status'),
    async profileTitle(id) {
      const record = await get(root + '/profiles/' + encodeURIComponent(id));
      return record.id === id ? record.profile?.title : null;
    },
    async list(offset, limit = 30, profileTitle = '') {
      const query = new URLSearchParams({ limit, offset, order: 'desc' });
      if (profileTitle) query.set('profileTitle', profileTitle);
      const page = await get(root + '/shots?' + query);
      if (!Array.isArray(page.items)) throw Error('Invalid history');
      return page;
    },
    async shot(id) {
      if (!id || id === '.' || id === '..') throw Error('Invalid shot ID.');
      let record;
      try {
        record = await get(root + '/shots/' + encodeURIComponent(id));
      } catch {
        throw Error('Could not load this shot. Refresh or choose another shot.');
      }
      return readShot(record, id);
    },
    async apply(shot, value, reviewed, active) {
      const fresh = await view();
      const body = manualRequest(shot, value, reviewed, fresh);
      if (!active()) throw Error('Review cancelled.');
      // A timeout may happen after AutoCal has accepted the command. Never retry a write.
      const reply = await request(autocal + '/mode', body).catch(() => null);
      if (reply?.status === 409) throw Error('AutoCal is busy or the profile changed. Refresh and review.');
      if (!reply || ![200, 202].includes(reply.status) || reply.data?.saved !== true ||
          reply.data.mode !== 'manual' || reply.data.profile !== reviewed.profile.title) {
        throw Error('Change unconfirmed. Check AutoCal before starting a shot or trying again.');
      }
      if (reply.status === 202 || reply.data.waiting) {
        throw Error('Saved in Manual. Application pending. Check AutoCal before starting a shot.');
      }
      const after = await view();
      if (!verified(shot, value, after, reviewed)) {
        throw Error('Saved in Manual. Could not verify the machine value. Check AutoCal before brewing.');
      }
      return after;
    }
  };
}
