// Standalone pages must return to the active skin port on the same host.
export function skinUrl(current, raw, status) {
  const page = new URL(current);
  const skin = new URL('/', page);
  const port = status?.serving && status.port;
  skin.port = String(Number.isInteger(port) && port > 0 && port <= 65535 ? port : 3000);
  if (!raw) return skin.href;
  try {
    const target = new URL(raw, skin);
    if (!target.username && !target.password && (target.origin === skin.origin ||
        (target.origin === page.origin && !target.pathname.startsWith('/api/')))) return target.href;
  } catch { /* Invalid links return to the dashboard. */ }
  return skin.href;
}

export function setupFullscreen(button) {
  const root = document.documentElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  const active = () => document.fullscreenElement || document.webkitFullscreenElement;
  // WebKit can report a permissions error just reading fullscreenEnabled in
  // a cross-origin sandbox. Streamline does not delegate that permission.
  const crossOriginFrame = window.parent !== window &&
    (!document.referrer || new URL(document.referrer).origin !== location.origin);
  let focusOnly = crossOriginFrame || !request || !exit ||
    !(document.fullscreenEnabled ?? document.webkitFullscreenEnabled);

  function sync() {
    const expanded = focusOnly ? root.classList.contains('expanded') : !!active();
    const label = focusOnly ? (expanded ? 'Show shot history' : 'Expand chart') :
      (expanded ? 'Exit fullscreen' : 'Enter fullscreen');
    button.setAttribute('aria-pressed', String(expanded));
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  // Cross-origin overlays without fullscreen permission still fill Streamline.
  // Leave the parent in its original fullscreen state and offer extra chart space.
  button.onclick = async () => {
    try {
      if (focusOnly) root.classList.toggle('expanded');
      else if (active()) await exit.call(document);
      else await request.call(root);
    } catch {
      if (!active()) {
        focusOnly = true;
        root.classList.add('expanded');
      }
    }
    sync();
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      root.classList.remove('expanded');
      sync();
    }
  });
  sync();
}
