// Consultas sobre os dados: exercícios, histórico, recordes e volume.
import * as db from './db.js';
import { BUILTIN } from './exercises.js';
import { e1rm, isWork, todayStr, addDays, daysBetween } from './util.js';

export function exercises() {
  const map = new Map(BUILTIN.map(e => [e.id, e]));
  // uma linha com id da biblioteca ("b-…") só ajusta o exercício original (ex.: registrar por tempo)
  db.all('Exercicios').forEach(e => map.set(e.id, { ...map.get(e.id), ...e, builtin: e.id.startsWith('b-') }));
  return map;
}
export function isTimed(exId) { return !!exercise(exId)?.por_tempo; }
export function setTimed(exId, por_tempo) {
  const ex = exercise(exId); if (!ex) return;
  db.put('Exercicios', { id: ex.id, nome: ex.nome, grupo: ex.grupo, equipamento: ex.equipamento, por_tempo }, { silent: true });
}
export function exercise(id) { return exercises().get(id) || null; }

export function treinos() {
  return db.all('Treinos').sort((a, b) => (b.data + (b.inicio || '')).localeCompare(a.data + (a.inicio || '')));
}
export function seriesOf(treinoId) {
  return db.all('Series').filter(s => s.treino_id === treinoId)
    .sort((a, b) => (a.ordem_exercicio - b.ordem_exercicio) || (a.ordem_serie - b.ordem_serie));
}
export function activeTreino() { return treinos().find(t => !t.fim && t.inicio) || null; }

/** Séries válidas (sem treino excluído). */
function liveSeries() {
  const ok = new Set(db.all('Treinos').map(t => t.id));
  return db.all('Series').filter(s => ok.has(s.treino_id));
}

/** Séries agrupadas por exercício → por treino, mais recente primeiro. */
export function historyOf(exId) {
  const tmap = new Map(db.all('Treinos').map(t => [t.id, t]));
  const byT = new Map();
  for (const s of db.all('Series')) {
    if (s.exercicio_id !== exId || !tmap.has(s.treino_id)) continue;
    if (!byT.has(s.treino_id)) byT.set(s.treino_id, []);
    byT.get(s.treino_id).push(s);
  }
  return [...byT.entries()].map(([tid, sets]) => ({
    treino: tmap.get(tid),
    sets: sets.sort((a, b) => a.ordem_serie - b.ordem_serie),
  })).sort((a, b) => (b.treino.data + (b.treino.inicio || '')).localeCompare(a.treino.data + (a.treino.inicio || '')));
}

export function lastTime(exId, excludeTreinoId) {
  return historyOf(exId).find(h => h.treino.id !== excludeTreinoId) || null;
}

export function bestOf(sets) {
  let best = { e1rm: 0, peso: 0, set: null, tempo: 0, tempoSet: null };
  for (const s of sets) {
    if (!isWork(s.tipo)) continue;
    const v = e1rm(s.peso, s.reps);
    if (v && v > best.e1rm) best = { ...best, e1rm: v, set: s };
    if (s.peso && s.peso > best.peso) best.peso = s.peso;
    if (s.tempo_seg > best.tempo) { best.tempo = s.tempo_seg; best.tempoSet = s; }
  }
  return best;
}

/** Melhor 1RM estimado do exercício, desconsiderando uma série (para detectar recorde novo). */
export function bestE1rm(exId, excludeSerieId) {
  let best = 0;
  for (const h of historyOf(exId)) for (const s of h.sets) {
    if (s.id === excludeSerieId || !isWork(s.tipo)) continue;
    const v = e1rm(s.peso, s.reps); if (v && v > best) best = v;
  }
  return best;
}

/** Maior tempo do exercício, desconsiderando uma série. */
export function bestTempo(exId, excludeSerieId) {
  return maxOf(historyOf(exId).flatMap(h => h.sets).filter(s => s.id !== excludeSerieId && isWork(s.tipo)).map(s => s.tempo_seg || 0));
}
const maxOf = xs => xs.reduce((a, b) => Math.max(a, b), 0);

export function summary(fromDate, toDate = todayStr()) {
  const ex = exercises();
  const ts = db.all('Treinos').filter(t => t.data >= fromDate && t.data <= toDate);
  const ids = new Set(ts.map(t => t.id));
  const groups = {};
  let sets = 0, volume = 0;
  for (const s of db.all('Series')) {
    if (!ids.has(s.treino_id) || !isWork(s.tipo)) continue;
    const g = s.grupo || ex.get(s.exercicio_id)?.grupo || 'Outro';
    groups[g] = groups[g] || { sets: 0, volume: 0 };
    groups[g].sets++; sets++;
    const v = (s.peso || 0) * (s.reps || 0);
    groups[g].volume += v; volume += v;
  }
  const runs = db.all('Corridas').filter(c => c.data >= fromDate && c.data <= toDate);
  return {
    treinos: ts.length, dias: new Set(ts.map(t => t.data)).size, sets, volume, groups,
    km: runs.reduce((a, c) => a + (c.distancia_km || 0), 0), corridas: runs.length,
  };
}

export const MAIN_GROUPS = ['Peito', 'Costas', 'Ombros', 'Bíceps', 'Tríceps', 'Quadríceps', 'Posterior', 'Glúteos', 'Panturrilha', 'Abdômen'];

/** Dias desde o último treino de cada grupo principal. */
export function groupRecency() {
  const tmap = new Map(db.all('Treinos').map(t => [t.id, t.data]));
  const ex = exercises();
  const last = {};
  for (const s of db.all('Series')) {
    const d = tmap.get(s.treino_id); if (!d || !isWork(s.tipo)) continue;
    const g = s.grupo || ex.get(s.exercicio_id)?.grupo;
    if (g && (!last[g] || d > last[g])) last[g] = d;
  }
  const today = todayStr();
  return MAIN_GROUPS.map(g => ({ grupo: g, last: last[g] || null, dias: last[g] ? daysBetween(last[g], today) : null }));
}

/** Recordes (1RM estimado, ou maior tempo nos isométricos) batidos no período. */
export function recentPRs(fromDate) {
  const tmap = new Map(db.all('Treinos').map(t => [t.id, t]));
  const ex = exercises();
  const byEx = new Map();
  for (const s of liveSeries()) {
    if (!isWork(s.tipo)) continue;
    const v = s.tempo_seg || e1rm(s.peso, s.reps); if (!v) continue;
    if (!byEx.has(s.exercicio_id)) byEx.set(s.exercicio_id, []);
    byEx.get(s.exercicio_id).push({ s, v, data: tmap.get(s.treino_id).data, ord: tmap.get(s.treino_id).data + (tmap.get(s.treino_id).inicio || '') + String(s.ordem_serie).padStart(3, '0') });
  }
  const out = [];
  for (const [exId, all] of byEx) {
    // não compara segundos com quilos se o exercício mudou de modo no meio do caminho
    const tempo = !!all.reduce((a, b) => (b.ord > a.ord ? b : a)).s.tempo_seg;
    const list = all.filter(x => !!x.s.tempo_seg === tempo);
    list.sort((a, b) => a.ord.localeCompare(b.ord));
    let best = 0, rec = null;
    for (const it of list) { if (it.v > best + 1e-9) { if (it.data >= fromDate && best > 0) rec = { ...it, prev: best }; best = it.v; } }
    if (rec) out.push({ exId, nome: ex.get(exId)?.nome || rec.s.exercicio_nome, tempo, ...rec });
  }
  return out.sort((a, b) => b.data.localeCompare(a.data));
}

/** Treinos por semana (últimas n semanas, segunda a domingo). */
export function weeklyCounts(n = 8, weekStartFn) {
  const out = [];
  let ws = weekStartFn(todayStr());
  const ts = db.all('Treinos'); const rs = db.all('Corridas');
  for (let i = 0; i < n; i++) {
    const we = addDays(ws, 6);
    out.unshift({
      ws, treinos: ts.filter(t => t.data >= ws && t.data <= we).length,
      km: rs.filter(c => c.data >= ws && c.data <= we).reduce((a, c) => a + (c.distancia_km || 0), 0),
    });
    ws = addDays(ws, -7);
  }
  return out;
}

/** Próxima rotina sugerida: a que está há mais tempo sem ser feita, respeitando a ordem. */
export function nextRoutine() {
  const rots = db.all('Rotinas').sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  if (!rots.length) return null;
  const last = {};
  for (const t of db.all('Treinos')) if (t.rotina_id) { const k = t.data + (t.inicio || ''); if (!last[t.rotina_id] || k > last[t.rotina_id]) last[t.rotina_id] = k; }
  const done = rots.filter(r => last[r.id]);
  if (!done.length) return rots[0];
  const mostRecent = done.reduce((a, b) => (last[a.id] > last[b.id] ? a : b));
  const idx = rots.indexOf(mostRecent);
  return rots[(idx + 1) % rots.length];
}

export function bestRuns() {
  const rs = db.all('Corridas').filter(c => c.distancia_km && c.duracao_seg);
  const best = km => {
    const cand = rs.filter(c => c.distancia_km >= km - 0.05);
    if (!cand.length) return null;
    const b = cand.reduce((a, c) => (c.duracao_seg / c.distancia_km < a.duracao_seg / a.distancia_km ? c : a));
    const pace = b.duracao_seg / b.distancia_km;
    return { run: b, pace, tempo: pace * km };
  };
  return { k5: best(5), k10: best(10), k21: best(21.1) };
}

/* ---------------- Corpo: perfil, medidas e metabolismo ---------------- */

export const ACTIVITY = [
  { f: 1.2, label: 'Sedentário', sub: 'Pouco ou nenhum exercício' },
  { f: 1.375, label: 'Leve', sub: '1 a 3 treinos por semana' },
  { f: 1.55, label: 'Moderado', sub: '3 a 5 treinos por semana' },
  { f: 1.725, label: 'Alto', sub: '6 a 7 treinos por semana' },
  { f: 1.9, label: 'Muito alto', sub: 'Treino 2x ao dia ou trabalho físico' },
];

export function profile() { return db.get('Perfil', 'perfil') || null; }
export function medidas() { return db.all('Medidas').filter(m => m.data && m.peso).sort((a, b) => a.data.localeCompare(b.data)); }

/** Idade em anos completos numa data. */
export function ageAt(nascimento, date = todayStr()) {
  if (!nascimento) return null;
  const [y, m, d] = nascimento.split('-').map(Number), [Y, M, D] = date.split('-').map(Number);
  return Y - y - ((M < m || (M === m && D < d)) ? 1 : 0);
}

/** Metabolismo basal — Mifflin-St Jeor (kcal/dia). */
export function bmrMifflin({ sexo, peso, altura, idade }) {
  if (!peso || !altura || idade === null || idade === undefined || !sexo) return null;
  return 10 * peso + 6.25 * altura - 5 * idade + (sexo === 'F' ? -161 : 5);
}
/** Metabolismo basal pela massa magra — Katch-McArdle (precisa do % de gordura). */
export function bmrKatch(peso, gordura) {
  if (!peso || !gordura) return null;
  return 370 + 21.6 * peso * (1 - gordura / 100);
}
export function imc(peso, alturaCm) { return peso && alturaCm ? peso / (alturaCm / 100) ** 2 : null; }
export function imcLabel(v) {
  if (!v) return '';
  return v < 18.5 ? 'abaixo do peso' : v < 25 ? 'faixa saudável' : v < 30 ? 'sobrepeso' : 'obesidade';
}

/** Sessões por semana (musculação + corrida) nas últimas 4 semanas → nível de atividade sugerido. */
export function suggestedActivity() {
  const from = addDays(todayStr(), -27);
  const n = db.all('Treinos').filter(t => t.data >= from).length + db.all('Corridas').filter(c => c.data >= from).length;
  const perWeek = n / 4;
  const idx = perWeek < 1 ? 0 : perWeek < 3 ? 1 : perWeek < 5.5 ? 2 : perWeek < 8 ? 3 : 4;
  return { perWeek, idx, level: ACTIVITY[idx] };
}

/** Valor da medida mais próxima (anterior ou igual) de uma data. */
export function weightOn(date) {
  let v = null;
  for (const m of medidas()) { if (m.data <= date) v = m; else break; }
  return v;
}
