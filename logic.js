// Čistá logika bez DOM, aby šla testovat v Node.

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const newExercise = (name = '', sets = 3, repsMin = 8, repsMax = 12, rest = 120) =>
  ({ id: uid(), name, sets, repsMin, repsMax, rest });

export function defaultState() {
  const workout = (name, list) => ({ id: uid(), name, exercises: list.map((a) => newExercise(...a)) });
  return {
    version: 1,
    workouts: [
      workout('Push', [['Bench press', 4, 6, 10, 180], ['Tlaky s jednoručkami nad hlavu'], ['Šikmé tlaky s jednoručkami'], ['Upažování', 3, 12, 15, 90], ['Stahování na triceps', 3, 10, 15, 90]]),
      workout('Pull', [['Shyby', 4, 6, 10, 180], ['Veslování s velkou činkou'], ['Stahování horní kladky', 3, 10, 12], ['Face pull', 3, 12, 15, 90], ['Bicepsový zdvih', 3, 10, 12, 90]]),
      workout('Upper', [['Šikmý bench press', 3, 6, 10, 180], ['Přítahy v sedě na kladce'], ['Kliky na bradlech'], ['Upažování', 3, 12, 15, 90], ['Kladivové zdvihy', 3, 10, 12, 90]]),
      workout('Lower', [['Dřep', 4, 6, 10, 180], ['Rumunský mrtvý tah', 3, 8, 10, 180], ['Leg press', 3, 10, 12], ['Zakopávání', 3, 10, 15, 90], ['Výpony na lýtka', 4, 12, 15, 60]]),
    ],
    sessions: [],
    weights: [],
    active: null,
    restEnd: null,
  };
}

export function parseNumber(text) {
  const t = String(text ?? '').trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

// Posun na nejbližší násobek kroku ve směru dir (+1 / -1), nikdy pod nulu.
export function stepValue(value, step, dir) {
  const units = (value ?? 0) / step;
  const next = dir > 0 ? Math.floor(units + 1e-9) + 1 : Math.ceil(units - 1e-9) - 1;
  return Math.max(0, next) * step;
}

export function localDate(time = Date.now()) {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function nextWorkout(state) {
  const { workouts, sessions } = state;
  if (!workouts.length) return null;
  for (let i = sessions.length - 1; i >= 0; i--) {
    const at = workouts.findIndex((w) => w.id === sessions[i].workoutId);
    if (at >= 0) return workouts[(at + 1) % workouts.length];
  }
  return workouts[0];
}

export function lastSets(state, exerciseId) {
  for (let i = state.sessions.length - 1; i >= 0; i--) {
    const entry = state.sessions[i].entries.find((e) => e.exerciseId === exerciseId);
    if (entry) return entry.sets;
  }
  return [];
}

export function startSession(state, workoutId, now = Date.now()) {
  const workout = state.workouts.find((w) => w.id === workoutId);
  return {
    id: uid(),
    workoutId,
    workoutName: workout.name,
    start: now,
    end: null,
    entries: workout.exercises.map((ex) => {
      const prev = lastSets(state, ex.id);
      return {
        exerciseId: ex.id,
        name: ex.name,
        sets: Array.from({ length: ex.sets }, (_, i) => {
          const p = prev[i] ?? prev.at(-1);
          return { w: p?.w ?? null, r: p?.r ?? null, done: false };
        }),
      };
    }),
  };
}

// Uloží jen odškrtnuté série. Vrací false, když žádná není.
export function finishSession(state, now = Date.now()) {
  const session = state.active;
  state.active = null;
  state.restEnd = null;
  if (!session) return false;
  const entries = session.entries
    .map((e) => ({ ...e, sets: e.sets.filter((s) => s.done && s.r).map(({ w, r }) => ({ w: w ?? 0, r })) }))
    .filter((e) => e.sets.length);
  if (!entries.length) return false;
  state.sessions.push({ ...session, entries, end: now });
  return true;
}

export function bestSet(sets) {
  let best = null;
  for (const s of sets) {
    if (!best || s.w > best.w || (s.w === best.w && s.r > best.r)) best = s;
  }
  return best && { w: best.w, r: best.r };
}

export const record = (state, exerciseId) =>
  bestSet(state.sessions.flatMap((s) => s.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets)));

export const shouldAddWeight = (exercise, sets) =>
  sets.length >= exercise.sets && sets.every((s) => s.r >= exercise.repsMax);

export function logWeight(state, date, kg) {
  state.weights = state.weights.filter((x) => x.date !== date);
  state.weights.push({ date, kg });
  state.weights.sort((a, b) => a.date.localeCompare(b.date));
}

// Průměr za 7 dní končících dnem `today`.
export function weekAverage(weights, today) {
  const [y, m, d] = today.split('-').map(Number);
  const from = localDate(new Date(y, m - 1, d - 6).getTime());
  const week = weights.filter((x) => x.date >= from && x.date <= today);
  return week.length ? week.reduce((sum, x) => sum + x.kg, 0) / week.length : null;
}

export function parseBackup(text) {
  try {
    const s = JSON.parse(text);
    const list = Array.isArray;
    const ok = s?.version === 1
      && list(s.workouts) && s.workouts.every((w) => typeof w.id === 'string' && typeof w.name === 'string' && list(w.exercises))
      && list(s.sessions) && s.sessions.every((x) => list(x.entries) && x.entries.every((e) => list(e.sets)))
      && list(s.weights) && s.weights.every((x) => typeof x.date === 'string' && Number.isFinite(x.kg));
    return ok ? s : null;
  } catch {
    return null;
  }
}
