import { blockedReason, seconds, validMultiplier, verified } from './calibration.js';
import { client } from './api.js';
import { chart } from './chart.js';

export function start(send, demo = false) {
  const api = client(send);
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const embedded = window.parent !== window;
  if (params.get('theme') === 'light') document.documentElement.classList.add('light');
  $('demo').hidden = !demo;
  if (demo) $('warning').textContent = 'This demo simulates AutoCal locally. It cannot change a machine.';
  const plot = chart($('canvas'), $('tooltip'));
  const mobile = matchMedia('(max-width:760px)');
  const slider = $('slider');
  const dialog = $('confirmDialog');
  let shot = null, view = null, selected = '', generation = 0, busy = false, closed = false;
  let records = new Map(), offset = 0, listing = 0, lastDay = '', message = '', tone = '';
  const value = () => Number(slider.value) / 1000;
  const format = n => validMultiplier(n) ? '×' + n.toFixed(3) : '—';
  const title = r => r.workflow?.profile?.title || r.workflow?.name || 'Untitled shot';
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
  async function historyPage(first = false) {
    const ticket = ++listing;
    if (first) {
      offset = 0;
      lastDay = '';
      records.clear();
      $('list').replaceChildren();
    }
    $('more').hidden = true;
    $('listStatus').textContent = 'Loading history…';
    try {
      const page = await api.list(offset);
      if (ticket !== listing) return;
      page.items.forEach(append);
      offset += page.items.length;
      $('listStatus').textContent = records.size ? '' : 'No shots in history.';
      $('more').hidden = !page.items.length || offset >= page.total;
      if (!selected && records.size) select(records.keys().next().value);
      if (!records.size && !selected) empty('No saved shots', 'Record a shot with a scale, then refresh.');
    } catch {
      if (ticket !== listing) return;
      $('listStatus').textContent = 'History unavailable. Tap refresh to retry.';
      if (!selected) empty('History unavailable', 'Check the Decaid connection and refresh.');
    }
  }

  function render() {
    const v = value();
    const reason = blockedReason(shot, view);
    const applied = !reason && verified(shot, v, view);
    const ready = view?.canSetMode && validMultiplier(view.value) && !view.outsideUpdater;
    $('connection').classList.toggle('online', !!ready);
    $('connectionText').textContent = ready ? 'AutoCal · ' + (view.profile?.mode === 'manual' ? 'Manual' : 'Auto') : 'AutoCal';
    $('current').textContent = format(view?.value);
    $('recorded').textContent = format(shot?.base);
    $('multiplier').textContent = shot ? format(v) : '—';
    const percent = shot ? (v / shot.base - 1) * 100 : 0;
    $('delta').textContent = percent ? (percent > 0 ? '+' : '') + percent.toFixed(1) + '%' : '';
    slider.style.setProperty('--pct', ((v - 0.35) / 1.65 * 100) + '%');
    slider.setAttribute('aria-valuetext', v.toFixed(3));
    slider.disabled = !shot || busy;
    $('reset').disabled = slider.disabled || v === shot?.base;
    $('minus').disabled = slider.disabled || v <= 0.35;
    $('plus').disabled = slider.disabled || v >= 2;
    $('apply').disabled = busy || !!reason || applied || !validMultiplier(v);
    $('refresh').disabled = busy;
    $('close').disabled = busy;
    $('history').inert = busy;
    $('status').className = tone || (shot && reason ? 'warn' : '');
    $('status').textContent = message || (shot ? reason || (applied ? 'Manual already matches this value.' :
      'Adjust the multiplier to align the flow curves.') : '');
    plot(shot, v);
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
    const previous = preserve ? shot : null, draft = value();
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
      shot = loaded;
      slider.value = Math.round(1000 * (previous?.base === shot.base && previous?.hash === shot.hash ? draft : shot.base));
      $('empty').hidden = true;
      $('title').textContent = title(shot.record);
      $('meta').textContent = [...stamp(shot.record), shot.duration.toFixed(1) + ' s', amounts(shot.record)].filter(Boolean).join(' · ');
      message = 'Checking AutoCal…';
      render();
      const model = await pending;
      if (ticket !== generation) return;
      view = model;
      message = '';
      render();
    } catch (error) {
      if (ticket === generation) empty('Shot unavailable', error.message);
    }
  }
  function adjust(n) {
    if (!shot || busy) return;
    slider.value = n;
    if (view) message = tone = '';
    render();
  }
  $('picker').onclick = () => {
    if (mobile.matches) $('picker').setAttribute('aria-expanded', String($('picker').getAttribute('aria-expanded') !== 'true'));
  };
  $('picker').tabIndex = mobile.matches ? 0 : -1;
  mobile.onchange = () => { $('picker').tabIndex = mobile.matches ? 0 : -1; };
  $('more').onclick = () => historyPage();
  $('refresh').onclick = () => {
    if (selected) select(selected, true);
    historyPage(true);
  };
  slider.oninput = () => adjust(slider.value);
  $('minus').onclick = () => adjust(+slider.value - 1);
  $('plus').onclick = () => adjust(+slider.value + 1);
  $('reset').onclick = () => adjust(Math.round(shot.base * 1000));

  let review;
  $('apply').onclick = () => {
    if (busy || blockedReason(shot, view)) return;
    review = { shot, view, value: value() };
    $('review').textContent = [view.profile.title, view.target.model, 'Serial ' + view.target.serial].join(' · ');
    $('change').textContent = format(view.value) + ' → ' + format(value());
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

  let returnTo = null;
  if (!demo && params.has('returnTo')) {
    try {
      const url = new URL(params.get('returnTo'), location.href);
      if (url.origin === location.origin && /^https?:$/.test(url.protocol)) returnTo = url.href;
    } catch { /* Ignore malformed navigation parameters. */ }
  }
  $('close').hidden = !embedded && !returnTo;
  $('close').onclick = () => {
    if (busy) return;
    closed = true;
    if (embedded) window.parent.postMessage({ type: 'streamline:close' }, '*');
    else if (returnTo) location.assign(returnTo);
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
  render();
  if (params.get('shotId')) select(params.get('shotId'));
  historyPage(true);
}
