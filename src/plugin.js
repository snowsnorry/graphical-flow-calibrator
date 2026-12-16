// The build embeds the manifest metadata and the static HTML page.
function createPlugin(host) {
  'use strict';
  var open = { type: 'open', presentation: 'overlay', size: 'full', closeButton: false, closeOnShot: true };
  var skin = {
    version: 1,
    settingsOpen: open,
    surfaces: [
      { id: 'calibrate-flow', kind: 'menu-item', menu: 'shot-history', label: 'Calibrate flow', action: open }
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
      headers['Content-Security-Policy'] = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
      return reply(200, PAGE);
    }
  };
}
