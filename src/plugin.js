// The build embeds the manifest metadata and the static HTML page.
function createPlugin(host) {
  'use strict';
  var open = { type: 'open', presentation: 'overlay', size: 'full', closeButton: false, closeOnShot: true };
  var skin = {
    version: 1,
    settingsOpen: open,
    surfaces: [
      // Streamline always appends the first 14 characters of the plugin name.
      { id: 'calibrate-flow', kind: 'menu-item', menu: 'shot-history', label: 'Open', action: open },
      { id: 'profile-flow', kind: 'menu-item', menu: 'profile', label: 'Open', action: open },
      {
        id: 'brew-flow', kind: 'tile-hint', tile: 'temperature', text: '📈 Flow', size: 'medium',
        title: 'Calibrate flow for the active profile',
        action: Object.assign({}, open, { view: 'active-profile' })
      }
    ]
  };
  return {
    id: METADATA.id,
    version: METADATA.version,
    onLoad: function () {},
    onUnload: function () {},
    onEvent: function () {},
    __httpRequestHandler: function (request) {
      var headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
      function reply(status, body) {
        return { requestId: request.requestId, status: status, headers: headers, body: body };
      }
      if (request.method && request.method !== 'GET') return reply(405, '{"error":"read_only"}');
      if (request.endpoint === 'skin') return reply(200, JSON.stringify(skin));
      if (request.endpoint !== 'ui') return reply(404, '{"error":"not_found"}');
      headers['Content-Type'] = 'text/html; charset=utf-8';
      function page(ancestor) {
        headers['Content-Security-Policy'] = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'" + ancestor + "; base-uri 'none'; form-action 'none'";
        return reply(200, PAGE);
      }
      if (!request.query || request.query.embed !== '1') return page('');
      // The plugin runtime need not provide URL. Rebuild only the origin,
      // never copy arbitrary header text into CSP. The browser checks the
      // live skin port before starting the calibrator.
      var source = request.headers || {};
      var host = String(source.host || source.Host || '').toLowerCase().match(/^([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::(\d{1,5}))?$/);
      var ref = String(source.referer || source.Referer || '').toLowerCase().match(/^(https?):\/\/([a-z0-9.-]+)(?::(\d{1,5}))?(?:\/[^\s\\]*)?$/);
      if (!host || !ref || host[1] !== ref[2]) return page('');
      if (host[2] && (+host[2] < 1 || +host[2] > 65535)) return page('');
      var port = ref[3] ? +ref[3] : (ref[1] === 'https' ? 443 : 80);
      if (port < 1 || port > 65535) return page('');
      return page(' ' + ref[1] + '://' + host[1] + ':' + port);
    }
  };
}
