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
      // A Decaid skin and its plugins can be served on different ports.
      // Allow only the skin on this host. Never reflect arbitrary origins.
      var source = request.headers || {};
      var hostname = String(source.host || source.Host || '').match(/^([a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d+)?$/i);
      if (!hostname) return page('');
      var timer;
      var deadline = new Promise(function (resolve) {
        timer = setTimeout(function () { resolve(null); }, 800);
      });
      var state = fetch('http://localhost:8080/api/v1/webui/server/status', { method: 'GET' })
        .then(function (res) { return res.json(); }).catch(function () { return null; });
      return Promise.race([state, deadline]).then(function (info) {
        clearTimeout(timer);
        var port = info && info.serving && info.port;
        if (!Number.isInteger(port) || port < 1 || port > 65535) return page('');
        return page(' ' + hostname[1] + ':' + port);
      });
    }
  };
}
