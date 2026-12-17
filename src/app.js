import { blockedReason, identityWarning, seconds, validMultiplier, verified } from './calibration.js';
import { recordedControls } from './recorded.js';
import { client } from './api.js';
import { chart } from './chart.js';
import { rangeControls, percentage } from './range.js';
import { crossOriginFrame, isLiveSkin, setupFullscreen, skinUrl } from './window.js';

export function start(send, demo = false) {
  const api = client(send);
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const embedded = window.parent !== window;
  let skinVerified = demo || !crossOriginFrame();
  setupFullscreen($('fullscreen'));
  if (params.get('theme') === 'light') document.documentElement.classList.add('light');
  $('demo').hidden = !demo;
  if (demo) $('warning').textContent = 'This demo simulates AutoCal locally. It cannot change a machine.';
  const plot = chart($('canvas'), $('tooltip'));
  const range = rangeControls($, n => adjust(n, true), format);
  const loadOriginal = recordedControls($, demo, originalChanged);
  const mobile = matchMedia('(max-width:760px)');
  const slider = $('slider');
  const dialog = $('confirmDialog');
  let shot = null, view = null, selected = '', generation = 0, busy = false, closed = false;
  let adjusted = false, previewed = false;
  let records = new Map(), offset = 0, listing = 0, lastDay = '', message = '', tone = '';
  const isHash = id => typeof id === 'string' && /^profile:[0-9a-f]{20}$/.test(id);
  let followBrew = params.get('view') === 'active-profile', resolvingProfile = false;
  let profileId = followBrew ? '' : params.get('profileId') || '';
  let filterName = '';
  const value = () => Number(slider.value) / 1000;
  const defaultValue = () => validMultiplier(view?.value) ? view.value : shot?.base;
  function format(n) { return validMultiplier(n) ? '×' + n.toFixed(3) : '—'; }
  const usableName = name => typeof name === 'string' && name.trim() ? name : '';
  const profileName = r => usableName(r?.workflow?.profile?.title);
  const title = r => profileName(r) || r.workflow?.name || 'Untitled shot';
  function stamp(r) {
    const date = new Date(seconds(r.timestamp) * 1000);
    if (!Number.isFinite(date.getTime())) return ['Unknown date', '—'];
    return [
      date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
      date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    ];
  }
  function amounts(r) {
    const dose = r.annotations?.actualDoseWeight ?? r.workflow?.context?.targetDoseWeight;
    const yieldGrams = r.annotations?.actualYield;
    return [dose, yieldGrams].filter(n => Number.isFinite(n) && n > 0).map(n => +n.toFixed(1) + ' g').join(' → ');
  }
  function textNode(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }
  function append(r) {
    if (r?.id == null) return;
    const id = String(r.id);
    if (records.has(id)) return;
    const [day, time] = stamp(r);
    if (day !== lastDay) {
      const label = textNode('p', day);
      label.className = 'day';
      $('list').append(label);
      lastDay = day;
    }
    const row = document.createElement('button');
    row.className = 'row';
    row.setAttribute('aria-current', String(id === selected));
    const base = r.workflow?.machine?.flowCalibration;
    row.append(textNode('strong', title(r)), textNode('time', time),
      textNode('span', amounts(r) || r.workflow?.context?.coffeeName || 'Espresso'),
      textNode('small', validMultiplier(base) ? format(base) : ''));
    row.onclick = () => select(id);
    records.set(id, row);
    $('list').append(row);
  }
  function showFilter() {
    const active = !!(filterName || profileId);
    $('filter').disabled = !skinVerified || busy || (!active && !profileName(shot?.record));
    $('filter').setAttribute('aria-pressed', String(active));
    $('filterText').textContent = active ? filterName || 'Selected profile' : 'This profile only';
    $('filter').title = active ? 'Show all profiles' : 'Show shots with the same profile name';
    $('filter').setAttribute('aria-label', $('filter').title);
    $('historyTitle').textContent = active && mobile.matches ? 'History · ' + $('filterText').textContent : 'Shot history';
  }
  async function openProfile() {
    // Resolve the workflow on tap, not when Streamline caches the tile.
    const ticket = ++listing;
    ++generation;
    resolvingProfile = true;
    render();
    let name = '';
    if (followBrew) {
      const workflow = await api.workflow().catch(() => null);
      name = usableName(workflow?.profile?.title);
    } else if (isHash(profileId)) {
      name = usableName(await api.profileTitle(profileId).catch(() => null));
    }
    if (ticket !== listing || closed) return;
    resolvingProfile = false;
    if (!name || name !== filterName) {
      selected = message = tone = '';
      shot = view = null;
    }
    filterName = name;
    if (!name) {
      records.clear();
      $('list').replaceChildren();
      $('more').hidden = true;
      const heading = followBrew ? 'Active profile unavailable' : 'Profile unavailable';
      $('listStatus').textContent = heading + '.';
      empty(heading, followBrew ? 'Load a profile in Decaid and tap refresh.' :
        'Could not load the profile name. Tap refresh or clear the history filter.');
      return;
    }
    if (selected) select(selected, true);
    else empty(filterName, 'Loading shots for this profile…');
    historyPage(true);
  }
  async function historyPage(first = false) {
    const ticket = ++listing;
    if (first) {
      offset = 0;
      lastDay = '';
      records.clear();
      $('list').replaceChildren();
      $('shots').scrollTop = 0;
    }
    $('more').hidden = true;
    $('listStatus').textContent = 'Loading history…';
    try {
      const page = await api.list(offset, 30, filterName);
      if (ticket !== listing || closed) return;
      for (const record of page.items) {
        if (!filterName || profileName(record) === filterName) append(record);
      }
      offset += page.items.length;
      const more = page.items.length > 0 && offset < page.total;
      $('more').hidden = !more;
      $('listStatus').textContent = records.size ? '' : more ? 'No matches on this page.' :
        filterName ? 'No shots with this profile name.' : 'No shots in history.';
      if (!selected && records.size) select(records.keys().next().value);
      if (!records.size && !selected) empty(filterName || 'No saved shots', more ?
        'Load older shots to continue.' : filterName ?
        'No shots with this profile name. Clear the history filter to see all shots.' :
        'Record a shot with a scale, then refresh.');
    } catch {
      if (ticket !== listing) return;
      $('listStatus').textContent = 'History unavailable. Tap refresh to retry.';
      if (!selected) empty('History unavailable', 'Check the Decaid connection and refresh.');
    }
  }

  function render() {
    showFilter();
    const v = value();
    const reason = blockedReason(shot, view);
    const applied = !reason && verified(shot, v, view);
    const ready = !reason;
    const mismatch = ready ? identityWarning(shot, view) : '';
    $('connection').classList.toggle('online', !!ready);
    $('connectionText').textContent = ready ? 'AutoCal · ' + (view.profile?.mode === 'manual' ? 'Manual' : 'Auto') : 'AutoCal';
    $('current').textContent = format(view?.value);
    $('recorded').textContent = format(shot?.base);
    const editable = shot && shot.baseSource !== 'recorded';
    $('recordedWarning').toggleAttribute('hidden', !editable);
    $('recordedControl').disabled = !editable || busy || resolvingProfile;
    $('recordedControl').title = editable ? 'Edit original multiplier' : '';
    $('recordedControl').setAttribute('aria-label', 'Recorded ' + format(shot?.base) + (editable ?
      (shot.baseSource === 'manual' ? ', entered manually' : ', default') + '. Edit original multiplier' : ''));
    $('multiplier').textContent = shot ? format(v) : '—';
    $('delta').textContent = shot ? percentage(v, defaultValue()) : '';
    slider.style.setProperty('--pct', ((v - 0.35) / 1.65 * 100) + '%');
    slider.setAttribute('aria-valuetext', v.toFixed(3));
    slider.disabled = !shot || busy || resolvingProfile;
    range.render(shot, v, defaultValue(), slider.disabled);
    $('reset').disabled = slider.disabled || v === defaultValue();
    $('minus').disabled = slider.disabled || v <= 0.35;
    $('plus').disabled = slider.disabled || v >= 2;
    $('apply').disabled = busy || resolvingProfile || !!reason || !validMultiplier(v);
    $('refresh').disabled = busy || resolvingProfile;
    $('close').disabled = busy;
    $('history').inert = !skinVerified || busy || resolvingProfile;
    $('status').className = tone || (shot && (reason || mismatch) ? 'warn' : '');
    $('status').textContent = message || (shot ? reason || mismatch || (applied ? 'Manual already matches this value.' :
      'Compare the curves during steady flow.') : '');
    plot(shot, v);
  }

  function originalChanged(persisted) {
    const preview = range.rebase(previewed);
    slider.value = Math.round(1000 * (preview ?? defaultValue()));
    adjusted = previewed = preview !== undefined;
    message = persisted ? '' : 'Browser storage unavailable. This change lasts only until the page closes.';
    tone = persisted ? '' : 'warn';
    render();
  }

  function empty(heading, detail) {
    $('title').textContent = heading;
    $('meta').textContent = '';
    $('empty').hidden = false;
    $('empty').textContent = detail;
    render();
  }
  async function select(id, preserve = false) {
    if (busy) return;
    const ticket = ++generation;
    const draft = value();
    const previous = preserve && draft !== defaultValue() ? shot : null;
    records.get(selected)?.setAttribute('aria-current', 'false');
    selected = id;
    records.get(id)?.setAttribute('aria-current', 'true');
    $('picker').setAttribute('aria-expanded', 'false');
    shot = view = null;
    message = tone = '';
    empty('Loading shot…', 'Loading measurements…');
    const pending = api.view();
    try {
      const loaded = await api.shot(id);
      if (ticket !== generation) return;
      if (filterName && profileName(loaded.record) !== filterName) throw Error('This shot does not match the selected profile.');
      shot = loaded;
      loadOriginal(shot);
      adjusted = previewed = false;
      const keepDraft = previous?.base === shot.base && previous?.hash === shot.hash;
      slider.value = Math.round(1000 * (keepDraft ? draft : shot.base));
      $('empty').hidden = true;
      $('title').textContent = title(shot.record);
      $('meta').textContent = [...stamp(shot.record), shot.duration.toFixed(1) + ' s', amounts(shot.record)].filter(Boolean).join(' · ');
      message = 'Checking AutoCal…';
      render();
      const model = await pending;
      if (ticket !== generation) return;
      view = model;
      // A slow AutoCal response must not overwrite an adjustment made while loading.
      if (!keepDraft && !adjusted) slider.value = Math.round(1000 * defaultValue());
      message = '';
      render();
    } catch (error) {
      if (ticket === generation) empty('Shot unavailable', error.message);
    }
  }
  function adjust(n, isPreview = false) {
    if (!shot || busy || resolvingProfile) return;
    adjusted = true;
    previewed = isPreview;
    slider.value = n;
    if (view) message = tone = '';
    render();
  }
  $('picker').onclick = () => {
    if (mobile.matches) $('picker').setAttribute('aria-expanded', String($('picker').getAttribute('aria-expanded') !== 'true'));
  };
  $('picker').tabIndex = mobile.matches ? 0 : -1;
  mobile.onchange = () => { $('picker').tabIndex = mobile.matches ? 0 : -1; showFilter(); };
  $('filter').onclick = () => {
    if (busy) return;
    if (filterName || profileId) {
      followBrew = false;
      profileId = filterName = '';
    } else {
      filterName = profileName(shot?.record);
    }
    showFilter();
    historyPage(true);
  };
  $('more').onclick = () => historyPage();
  function refresh() {
    if (followBrew || profileId) return openProfile();
    if (selected) select(selected, true);
    historyPage(true);
  }
  slider.oninput = () => adjust(slider.value);
  $('minus').onclick = () => adjust(+slider.value - 1);
  $('plus').onclick = () => adjust(+slider.value + 1);
  $('reset').onclick = () => adjust(Math.round(defaultValue() * 1000));

  let review;
  $('apply').onclick = () => {
    if (busy || closed || resolvingProfile || blockedReason(shot, view)) return;
    review = { shot, view, value: value() };
    $('review').textContent = ['Active profile · ' + view.profile.title, view.target.model, 'Serial ' + view.target.serial].join(' · ');
    $('change').textContent = format(view.value) + ' → ' + format(value());
    const mismatch = identityWarning(shot, view);
    const assumed = shot.baseSource === 'default';
    const manual = shot.baseSource === 'manual';
    $('reviewWarning').hidden = !assumed && !manual && !mismatch;
    $('baseWarning').textContent = assumed ? 'Using the default multiplier ×1.000' :
      manual ? 'Using a manually entered multiplier ' + format(shot.base) : '';
    $('baseHint').textContent = assumed ? 'The original is unknown. To change it, cancel and tap ⚠ next to Recorded.' :
      manual ? 'This value cannot be verified from the shot.' : '';
    $('identityWarning').textContent = mismatch ? mismatch + ' Applying to the active profile above.' : '';
    dialog.showModal();
  };
  $('cancel').onclick = () => dialog.close();
  $('confirm').onclick = async () => {
    if (busy || !dialog.open || !review || closed) return;
    const draft = review;
    review = null;
    dialog.close();
    busy = true;
    message = 'Checking and applying via AutoCal… Keep the machine idle.';
    tone = '';
    render();
    try {
      view = await api.apply(draft.shot, draft.value, draft.view, () => !closed && draft.shot === shot);
      message = (demo ? 'Simulated' : 'Verified') + ' · Manual ' + format(draft.value) + ' for ' + view.profile.title;
      tone = 'success';
    } catch (error) {
      view = null;
      message = error.message;
      tone = 'warn';
    } finally {
      busy = false;
      render();
    }
  };

  const rawReturn = params.get('returnTo') || params.get('return');
  let returnTo = skinUrl(location.href, rawReturn);
  $('close').hidden = demo && !embedded;
  if (!demo && !embedded) {
    api.skinStatus().then(status => { returnTo = skinUrl(location.href, rawReturn, status); })
      .catch(() => { /* Port 3000 is Decaid's stable skin entry point. */ });
  }
  $('close').onclick = () => {
    if (busy) return;
    closed = true;
    if (embedded) window.parent.postMessage({ type: 'streamline:close' }, '*');
    else location.assign(returnTo);
  };
  window.addEventListener('pagehide', () => { closed = true; });
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
  if (embedded) {
    window.addEventListener('message', e => {
      if (e.source === window.parent && e.data?.type === 'streamline:espresso-start') closed = true;
    });
    window.parent.postMessage({ type: 'streamline:ready' }, '*');
  }
  async function load() {
    // Verify the live skin before requesting shots, profiles or AutoCal.
    if (!skinVerified) {
      empty('Connecting to Streamline…', 'Checking the active skin…');
      $('refresh').disabled = true;
      const status = await api.skinStatus().catch(() => null);
      if (closed) return;
      skinVerified = isLiveSkin(location.href, document.referrer, status);
      if (!skinVerified) {
        empty('Cannot verify Streamline', 'Check the Decaid connection, then tap refresh to retry or × to close.');
        $('refresh').onclick = load;
        return;
      }
      empty('Loading shot…', 'Loading measurements…');
    }
    $('refresh').onclick = refresh;
    render();
    if (followBrew || profileId) return openProfile();
    if (params.get('shotId')) select(params.get('shotId'));
    historyPage(true);
  }
  return load();
}
