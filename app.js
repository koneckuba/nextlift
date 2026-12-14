import * as L from './logic.js';
import { VERSION } from './version.js';

const KEY = 'nextlift';
const view = document.getElementById('view');

function load() {
  const raw = localStorage.getItem(KEY);
  if (raw === null) return L.defaultState();
  const parsed = L.parseBackup(raw);
  if (parsed) return parsed;
  // Poškozená data nepřepisujeme bez kopie.
  localStorage.setItem(`${KEY}-broken-${Date.now()}`, raw);
  alert('Uložená data se nepodařilo načíst. Jejich kopie zůstala v telefonu, appka začíná s prázdným plánem.');
  return L.defaultState();
}

let state = load();
let tab = 'train';
let openWorkout = null; // rozbalený trénink v Plánu
let chartExercise = null;

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    alert('Data se nepodařilo uložit. Zkontroluj volné místo v telefonu a stáhni si zálohu.');
  }
}

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => (n == null ? '' : String(Math.round(n * 100) / 100).replace('.', ','));
const setText = (s) => `${num(s.w)} kg × ${s.r}`;
const day = (t) => new Date(t).toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric' });
const isoDay = (iso) => iso.split('-').reverse().slice(0, 2).map(Number).join('. ') + '.';

function chart(points) {
  if (points.length < 2) return '<p class="muted">Graf se ukáže po druhém záznamu.</p>';
  const values = points.map((p) => p.y);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const x = (i) => 40 + (i / (points.length - 1)) * 270;
  const y = (v) => 12 + (1 - (v - min) / (max - min)) * 110;
  const line = points.map((p, i) => `${x(i)},${y(p.y)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 320 150" role="img" aria-label="Graf vývoje">
    <text x="0" y="16">${num(max)}</text><text x="0" y="125">${num(min)}</text>
    <polyline points="${line}" fill="none" stroke="#b6f23a" stroke-width="2.5" stroke-linejoin="round"/>
    ${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="3" fill="#b6f23a"/>`).join('')}
    <text x="40" y="145">${esc(points[0].label)}</text>
    <text x="310" y="145" text-anchor="end">${esc(points.at(-1).label)}</text>
  </svg>`;
}

/* ---------- obrazovky ---------- */

function homeView() {
  const next = L.nextWorkout(state);
  if (!next) return '<h1>NextLift</h1><div class="card">Zatím nemáš žádný trénink. Přidej si ho v záložce Plán.</div>';
  const weekAgo = Date.now() - 7 * 864e5;
  const count = state.sessions.filter((s) => s.end > weekAgo).length;
  const last = state.sessions.at(-1);
  return `<h1>NextLift</h1>
    <div class="card">
      <p class="muted">Na řadě</p>
      <p class="hero">${esc(next.name)}</p>
      <p class="muted">${next.exercises.map((e) => esc(e.name)).join(' · ') || 'Bez cviků, přidej je v Plánu.'}</p>
      <button class="primary big" data-act="start" data-id="${next.id}" ${next.exercises.length ? '' : 'disabled'}>Začít trénink</button>
    </div>
    <div class="card">
      <h2>Jiný trénink</h2>
      <div class="row" style="flex-wrap:wrap">${state.workouts.filter((w) => w !== next && w.exercises.length)
        .map((w) => `<button data-act="start" data-id="${w.id}">${esc(w.name)}</button>`).join('')}</div>
    </div>
    <p class="muted">Posledních 7 dní: ${count}× v posilce${last ? ` · naposledy ${esc(last.workoutName)} (${day(last.end)})` : ''}</p>`;
}

const STEP = { w: 1.25, r: 1 };

function stepper(field, label, value, e, s) {
  const button = (dir, sign, word) =>
    `<button class="icon" aria-label="${word} ${label.toLowerCase()}, série ${s + 1}" data-act="step" data-field="${field}" data-e="${e}" data-s="${s}" data-dir="${dir}">${sign}</button>`;
  return `<div class="stepper ${field}">
    ${button(-1, '−', 'Ubrat')}
    <input inputmode="${field === 'w' ? 'decimal' : 'numeric'}" aria-label="${label}, série ${s + 1}" value="${value}" data-field="${field}" data-e="${e}" data-s="${s}">
    ${button(1, '+', 'Přidat')}
  </div>`;
}

function sessionView() {
  const s = state.active;
  const plan = state.workouts.find((w) => w.id === s.workoutId);
  return `<h1>${esc(s.workoutName)}</h1>
    ${s.entries.map((entry, ei) => {
      const ex = plan?.exercises.find((e) => e.id === entry.exerciseId);
      const prev = L.lastSets(state, entry.exerciseId);
      const best = L.record(state, entry.exerciseId);
      return `<div class="card">
        <h2>${esc(entry.name)}</h2>
        ${ex ? `<p class="muted">${ex.sets} × ${ex.repsMin}–${ex.repsMax} opakování</p>` : ''}
        ${prev.length ? `<p class="muted">Minule: ${prev.map(setText).join(', ')}</p>` : ''}
        ${best ? `<p class="muted">Rekord: ${setText(best)}</p>` : ''}
        ${ex && prev.length && L.shouldAddWeight(ex, prev) ? '<p class="tip">↑ Minule splněno, přidej váhu</p>' : ''}
        <div class="set head"><span>kg</span><span>opakování</span><span></span></div>
        ${entry.sets.map((set, si) => `<div class="set ${set.done ? 'done' : ''}">
          ${stepper('w', 'Váha', num(set.w), ei, si)}
          ${stepper('r', 'Opakování', set.r ?? '', ei, si)}
          <button class="check" aria-label="Hotovo, série ${si + 1}" aria-pressed="${set.done}" data-act="done" data-e="${ei}" data-s="${si}">✓</button>
        </div>`).join('')}
        <div class="row" style="margin-top:8px">
          <button data-act="set-add" data-e="${ei}">+ série</button>
          <button data-act="set-remove" data-e="${ei}">− série</button>
        </div>
      </div>`;
    }).join('')}
    <button class="primary big" data-act="finish">Dokončit trénink</button>
    <button class="danger big" data-act="discard">Zahodit trénink</button>`;
}

function planView() {
  return `<h1>Plán</h1>
    <p class="muted">Tréninky se střídají v tomhle pořadí.</p>
    ${state.workouts.map((w, wi) => `<div class="card">
      <div class="row">
        <button class="grow" style="text-align:left" data-act="toggle" data-id="${w.id}">${wi + 1}. ${esc(w.name)} <span class="muted">(${w.exercises.length})</span></button>
        <button class="icon" aria-label="Posunout trénink nahoru" data-act="w-up" data-w="${wi}">↑</button>
        <button class="icon" aria-label="Posunout trénink dolů" data-act="w-down" data-w="${wi}">↓</button>
      </div>
      ${openWorkout === w.id ? `
        <p><label>Název tréninku<input value="${esc(w.name)}" data-field="w-name" data-w="${wi}"></label></p>
        ${w.exercises.map((ex, ei) => `<div style="border-top:1px solid var(--line);padding:12px 0">
          <input aria-label="Název cviku" placeholder="Název cviku" value="${esc(ex.name)}" data-field="ex-name" data-w="${wi}" data-e="${ei}">
          <div class="fields">
            ${[['sets', 'Série'], ['repsMin', 'Opak. od'], ['repsMax', 'Opak. do'], ['rest', 'Pauza (s)']].map(([key, label]) =>
              `<label>${label}<input inputmode="numeric" value="${ex[key]}" data-field="ex-${key}" data-w="${wi}" data-e="${ei}"></label>`).join('')}
          </div>
          <div class="row">
            <button class="icon" aria-label="Posunout cvik nahoru" data-act="e-up" data-w="${wi}" data-e="${ei}">↑</button>
            <button class="icon" aria-label="Posunout cvik dolů" data-act="e-down" data-w="${wi}" data-e="${ei}">↓</button>
            <span class="grow"></span>
            <button class="danger" data-act="e-delete" data-w="${wi}" data-e="${ei}">Smazat cvik</button>
          </div>
        </div>`).join('')}
        <button class="big" data-act="e-add" data-w="${wi}">+ Přidat cvik</button>
        <button class="danger big" data-act="w-delete" data-w="${wi}">Smazat trénink</button>` : ''}
    </div>`).join('')}
    <button class="primary big" data-act="w-add">+ Nový trénink</button>`;
}

function progressView() {
  const names = new Map();
  for (const s of state.sessions) for (const e of s.entries) names.set(e.exerciseId, e.name);
  for (const w of state.workouts) for (const e of w.exercises) if (names.has(e.id)) names.set(e.id, e.name);
  if (!names.size) return '<h1>Pokrok</h1><div class="card">Po prvním tréninku tu uvidíš grafy a historii.</div>';
  if (!names.has(chartExercise)) chartExercise = names.keys().next().value;
  const points = state.sessions.flatMap((s) => {
    const entry = s.entries.find((e) => e.exerciseId === chartExercise);
    return entry ? [{ y: L.bestSet(entry.sets).w, label: day(s.end) }] : [];
  });
  return `<h1>Pokrok</h1>
    <div class="card">
      <select aria-label="Cvik" data-field="chart">${[...names].map(([id, n]) =>
        `<option value="${id}" ${id === chartExercise ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <p>Rekord: <b>${setText(L.record(state, chartExercise))}</b></p>
      <p class="muted">Nejtěžší série v každém tréninku (kg)</p>
      ${chart(points)}
    </div>
    <div class="card">
      <h2>Historie (${state.sessions.length})</h2>
      ${state.sessions.slice().reverse().map((s) => `<details class="list" style="display:block">
        <summary>${day(s.end)} · <b>${esc(s.workoutName)}</b> · ${Math.round((s.end - s.start) / 60000)} min</summary>
        ${s.entries.map((e) => `<p class="muted">${esc(e.name)}: ${e.sets.map(setText).join(', ')}</p>`).join('')}
        <button class="danger" data-act="s-delete" data-id="${s.id}">Smazat záznam</button>
      </details>`).join('')}
    </div>`;
}

function weightView() {
  const list = state.weights;
  const today = L.localDate();
  const avg = L.weekAverage(list, today);
  const latest = list.at(-1);
  const change = latest && list.length > 1 ? latest.kg - list[0].kg : null;
  return `<h1>Váha</h1>
    <div class="card">
      ${latest ? `<p class="hero">${num(latest.kg)} kg</p>
        <p class="muted">${isoDay(latest.date)}${avg ? ` · průměr za 7 dní ${num(Math.round(avg * 10) / 10)} kg` : ''}${change !== null ? ` · od začátku ${change > 0 ? '+' : ''}${num(change)} kg` : ''}</p>` : ''}
      <form class="row" data-form="weight">
        <input class="grow" name="kg" inputmode="decimal" aria-label="Dnešní váha v kg" placeholder="Dnešní váha (kg)">
        <button class="primary">Uložit</button>
      </form>
    </div>
    <div class="card">${chart(list.slice(-60).map((x) => ({ y: x.kg, label: isoDay(x.date) })))}</div>
    ${list.length ? `<div class="card">${list.slice().reverse().slice(0, 30).map((x) => `<div class="list">
      <span>${isoDay(x.date)}</span><b>${num(x.kg)} kg</b>
      <button class="danger" aria-label="Smazat záznam ${isoDay(x.date)}" data-act="kg-delete" data-id="${x.date}">✕</button>
    </div>`).join('')}</div>` : ''}`;
}

function dataView() {
  return `<h1>Data</h1>
    <div class="card">
      <h2>Záloha</h2>
      <p class="muted">Data jsou jen v tomhle telefonu. Jednou za čas si ulož zálohu do Souborů nebo na iCloud.</p>
      <button class="primary big" data-act="export">Uložit zálohu</button>
      <p><label>Obnovit ze zálohy<input type="file" accept=".json,application/json" data-field="import"></label></p>
    </div>
    <div class="card">
      <h2>Instalace na iPhone</h2>
      <p class="muted">Otevři stránku v Safari, klepni na Sdílet a zvol „Přidat na plochu“. Pak appku otevírej z ikony.</p>
    </div>
    <p class="muted">Verze ${VERSION}</p>`;
}

const views = {
  train: () => (state.active ? sessionView() : homeView()),
  plan: planView,
  progress: progressView,
  weight: weightView,
  data: dataView,
};

function render() {
  view.innerHTML = views[tab]();
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('on', b.dataset.tab === tab);
  tick();
  keepAwake();
}

/* ---------- pauza, zvuk, displej ---------- */

let audio;
function beep() {
  if (!audio) return;
  const osc = audio.createOscillator();
  osc.frequency.value = 880;
  osc.connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.35);
}

function tick() {
  const left = state.restEnd ? Math.ceil((state.restEnd - Date.now()) / 1000) : 0;
  if (state.restEnd && left <= 0) {
    // Po dlouhé nečinnosti už nepípáme.
    if (left > -3) beep();
    state.restEnd = null;
    save();
  }
  const bar = document.getElementById('rest');
  bar.hidden = !(left > 0 && state.active && tab === 'train');
  if (left > 0) document.getElementById('rest-time').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}
setInterval(tick, 500);

let wakeLock;
async function keepAwake() {
  if (!state.active) { wakeLock?.release(); wakeLock = null; return; }
  if (wakeLock && !wakeLock.released) return;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* nepodporováno */ }
}
// Po návratu do appky i po spuštění zkontroluje novou verzi. Rozdělaný trénink je uložený, obnovení nic neztratí.
async function checkVersion() {
  try {
    const text = await (await fetch('version.js', { cache: 'no-store' })).text();
    const latest = text.match(/VERSION = '([^']+)'/)?.[1];
    // Pro každou verzi jen jeden pokus, ať se stránka nezacyklí.
    if (latest && latest !== VERSION && sessionStorage.getItem('reloadedFor') !== latest) {
      sessionStorage.setItem('reloadedFor', latest);
      location.reload();
    }
  } catch { /* bez signálu */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); checkVersion(); } });

/* ---------- akce ---------- */

const move = (list, i, step) => {
  const j = i + step;
  if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
};

async function exportBackup() {
  const file = new File([JSON.stringify(state)], `nextlift-zaloha-${L.localDate()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch { /* uživatel zavřel sdílení */ }
    return;
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  a.click();
  URL.revokeObjectURL(a.href);
}

const actions = {
  start({ id }) { state.active = L.startSession(state, id); scrollTo(0, 0); },
  done({ e, s }) {
    const entry = state.active.entries[e];
    const set = entry.sets[s];
    if (set.done) { set.done = false; return; }
    if (!set.r) { alert('Nejdřív vyplň počet opakování.'); return; }
    set.w ??= 0;
    set.done = true;
    const ex = state.workouts.flatMap((w) => w.exercises).find((x) => x.id === entry.exerciseId);
    state.restEnd = Date.now() + (ex?.rest ?? 120) * 1000;
    audio ??= new AudioContext();
    audio.resume();
  },
  step({ field, e, s, dir }) {
    const set = state.active.entries[e].sets[s];
    set[field] = L.stepValue(set[field], STEP[field], Number(dir));
  },
  'set-add'({ e }) {
    const { sets } = state.active.entries[e];
    sets.push({ w: sets.at(-1)?.w ?? null, r: sets.at(-1)?.r ?? null, done: false });
  },
  'set-remove'({ e }) { state.active.entries[e].sets.pop(); },
  'rest-add'() { state.restEnd += 30000; },
  'rest-stop'() { state.restEnd = null; },
  finish() {
    const { entries } = state.active;
    const done = entries.flatMap((e) => e.sets).filter((s) => s.done).length;
    const total = entries.flatMap((e) => e.sets).length;
    if (!done && !confirm('Nemáš odškrtnutou žádnou sérii. Zavřít trénink bez uložení?')) return;
    if (done && done < total && !confirm(`Odškrtnuto ${done} z ${total} sérií. Uložit jen ty?`)) return;
    const before = new Map(entries.map((e) => [e.exerciseId, L.record(state, e.exerciseId)]));
    if (!L.finishSession(state)) return;
    const records = state.sessions.at(-1).entries.filter((e) => {
      const old = before.get(e.exerciseId);
      return old && L.bestSet([old, ...e.sets]).w + ':' + L.bestSet([old, ...e.sets]).r !== `${old.w}:${old.r}`;
    });
    save();
    scrollTo(0, 0);
    if (records.length) alert(`🏆 Nový rekord: ${records.map((e) => `${e.name} ${setText(L.bestSet(e.sets))}`).join(', ')}`);
  },
  discard() {
    if (!confirm('Zahodit rozdělaný trénink?')) return;
    state.active = null;
    state.restEnd = null;
  },
  toggle({ id }) { openWorkout = openWorkout === id ? null : id; },
  'w-up'({ w }) { move(state.workouts, +w, -1); },
  'w-down'({ w }) { move(state.workouts, +w, 1); },
  'w-add'() {
    const workout = { id: L.uid(), name: 'Nový trénink', exercises: [] };
    state.workouts.push(workout);
    openWorkout = workout.id;
  },
  'w-delete'({ w }) {
    if (confirm(`Smazat trénink ${state.workouts[w].name}? Historie zůstane.`)) state.workouts.splice(w, 1);
  },
  'e-add'({ w }) { state.workouts[w].exercises.push(L.newExercise()); },
  'e-up'({ w, e }) { move(state.workouts[w].exercises, +e, -1); },
  'e-down'({ w, e }) { move(state.workouts[w].exercises, +e, 1); },
  'e-delete'({ w, e }) {
    if (confirm('Smazat cvik z plánu? Historie zůstane.')) state.workouts[w].exercises.splice(e, 1);
  },
  's-delete'({ id }) {
    if (confirm('Smazat tenhle záznam z historie?')) state.sessions = state.sessions.filter((s) => s.id !== id);
  },
  'kg-delete'({ id }) {
    if (confirm('Smazat záznam váhy?')) state.weights = state.weights.filter((x) => x.date !== id);
  },
};

document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { tab: nextTab, act, ...data } = button.dataset;
  if (nextTab) { tab = nextTab; scrollTo(0, 0); render(); return; }
  if (act === 'export') { exportBackup(); return; }
  if (!actions[act]) return;
  actions[act](data);
  save();
  render();
});

// Psaní jen ukládá, nepřekresluje, aby nezmizela klávesnice.
document.addEventListener('input', ({ target }) => {
  const { field, w, e, s } = target.dataset;
  if (!field || field === 'chart' || field === 'import') return;
  if (field === 'w' || field === 'r') {
    const value = L.parseNumber(target.value);
    state.active.entries[e].sets[s][field] = field === 'r' && value !== null ? Math.round(value) : value;
  } else if (field === 'w-name') {
    state.workouts[w].name = target.value;
  } else if (field === 'ex-name') {
    state.workouts[w].exercises[e].name = target.value;
  } else {
    const value = L.parseNumber(target.value);
    if (value === null) return;
    const key = field.slice(3);
    state.workouts[w].exercises[e][key] = key === 'sets' ? Math.min(20, Math.max(1, Math.round(value))) : Math.round(value);
  }
  save();
});

// Klepnutí do čísla ho vymaže, ať se dá rovnou psát. Bez psaní se po odchodu vrátí.
const isNumberField = (el) => el.matches('input[data-field][inputmode]');
document.addEventListener('focusin', ({ target }) => {
  if (!isNumberField(target) || !target.value) return;
  target.dataset.prev = target.placeholder = target.value;
  target.value = '';
});
document.addEventListener('input', ({ target }) => { delete target.dataset.prev; });
document.addEventListener('focusout', ({ target }) => {
  if (!isNumberField(target)) return;
  if (target.dataset.prev !== undefined) target.value = target.dataset.prev;
  delete target.dataset.prev;
  target.placeholder = '';
});

document.addEventListener('change', async ({ target }) => {
  if (target.dataset.field === 'chart') { chartExercise = target.value; render(); }
  if (target.dataset.field === 'import' && target.files[0]) {
    const restored = L.parseBackup(await target.files[0].text());
    if (!restored) alert('Tenhle soubor není záloha z NextLift.');
    else if (confirm('Nahradit všechna data v telefonu zálohou?')) {
      state = restored;
      save();
      tab = 'train';
    }
    render();
  }
});

document.addEventListener('submit', (event) => {
  event.preventDefault();
  const kg = L.parseNumber(new FormData(event.target).get('kg'));
  if (kg === null || kg < 20 || kg > 400) { alert('Zadej váhu v kg, třeba 82,5.'); return; }
  L.logWeight(state, L.localDate(), kg);
  save();
  render();
});

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
render();
checkVersion();
