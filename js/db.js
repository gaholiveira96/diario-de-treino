// Armazenamento local (IndexedDB) com cópia em memória e fila de envio para a planilha.
export const TABLES = ['Treinos', 'Series', 'Corridas', 'Rotinas', 'Exercicios', 'Medidas', 'Perfil',
  'Metas', 'MetaRegistros', 'Tarefas', 'Habitos', 'HabitosFeitos', 'Vencimentos', 'Compras', 'Eventos',
  'Contas', 'Lancamentos', 'Fixas', 'Categorias',
  'Refeicoes', 'Alimentos', 'Pratos', 'Agua', 'MetaNutri', 'Revisoes'];
const NUMERIC = new Set(['ordem_exercicio', 'ordem_serie', 'peso', 'reps', 'rpe', 'distancia_km', 'duracao_seg', 'fc_media', 'elevacao_m', 'ordem', 'gordura', 'cintura', 'altura', 'atividade', 'tempo_seg', 'alvo', 'inicial', 'valor', 'avisar_dias',
  'saldo_inicial', 'fecha', 'vence', 'limite', 'dia', 'parcela', 'parcelas',
  'gramas', 'kcal', 'prot', 'carb', 'gord', 'porcao_g', 'copos', 'fator', 'ajuste', 'prot_kg', 'agua_meta', 'kcal_fixa']);

const state = Object.fromEntries(TABLES.map(t => [t, new Map()]));
const queue = new Map();   // "Tabela:id" -> versão
const meta = new Map();
let idb;
let listeners = [];
let changeHook = () => {};

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function tx(stores, mode = 'readonly') { return idb.transaction(stores, mode); }

export async function open() {
  idb = await new Promise((res, rej) => {
    const r = indexedDB.open('diario-treino', 6);
    r.onupgradeneeded = () => {
      const db = r.result;
      TABLES.forEach(t => { if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: 'id' }); });
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    // outra aba/janela com a versão antiga do app segura o banco e impede a atualização
    r.onblocked = () => window.dispatchEvent(new CustomEvent('db-blocked'));
  });
  // se uma versão mais nova abrir em outra aba, esta fecha o banco e recarrega em vez de travá-la
  idb.onversionchange = () => { idb.close(); location.reload(); };
  const t = tx([...TABLES, 'queue', 'meta']);
  await Promise.all([
    ...TABLES.map(async name => (await req(t.objectStore(name).getAll())).forEach(row => state[name].set(row.id, row))),
    (async () => {
      const s = t.objectStore('queue');
      const [keys, vals] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
      keys.forEach((k, i) => queue.set(k, vals[i]));
    })(),
    (async () => {
      const s = t.objectStore('meta');
      const [keys, vals] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
      keys.forEach((k, i) => meta.set(k, vals[i]));
    })(),
  ]);
  try { navigator.storage?.persist?.(); } catch { /* opcional */ }
}

export function onChange(fn) { listeners.push(fn); return () => { listeners = listeners.filter(f => f !== fn); }; }
export function setChangeHook(fn) { changeHook = fn; }
export function emit(table) { listeners.forEach(fn => fn(table)); }

export function all(table) { return [...state[table].values()].filter(r => !r.excluido); }
export function get(table, id) { const r = state[table].get(id); return r && !r.excluido ? r : null; }
export function getRaw(table, id) { return state[table].get(id) || null; }

/** Grava (insere ou atualiza) localmente e coloca na fila de envio. */
export function put(table, row, { silent = false } = {}) {
  const prev = state[table].get(row.id) || {};
  const full = { ...prev, ...row, atualizado_em: new Date().toISOString() };
  state[table].set(full.id, full);
  const key = `${table}:${full.id}`;
  const ver = (queue.get(key) || 0) + 1;
  queue.set(key, ver);
  const t = tx([table, 'queue'], 'readwrite');
  t.objectStore(table).put(full);
  t.objectStore('queue').put(ver, key);
  if (!silent) emit(table);
  changeHook();
  return full;
}

export function putMany(table, rows) { rows.forEach(r => put(table, r, { silent: true })); emit(table); }
export function remove(table, id) { if (state[table].has(id)) put(table, { id, excluido: true }); }

/*
 * Séries e exercícios por tempo usam colunas que a planilha já tem, para não exigir script novo:
 *   Series.reps = "45s"  <->  tempo_seg: 45
 *   Exercicios.equipamento = "Halter · por tempo"  <->  por_tempo: true
 */
const TEMPO_RE = /^\s*(\d+)\s*s\s*$/i;
const MODO_RE = /\s*· por (tempo|repetições)$/;
export function toWire(table, row) {
  if (table === 'Series' && row.tempo_seg) { const { tempo_seg, ...r } = row; return { ...r, reps: `${tempo_seg}s` }; }
  if (table === 'Exercicios' && typeof row.por_tempo === 'boolean') {
    const { por_tempo, ...r } = row;
    return { ...r, equipamento: `${r.equipamento || 'Outro'} · por ${por_tempo ? 'tempo' : 'repetições'}` };
  }
  return row;
}
function fromWire(table, row) {
  if (table === 'Series') { const m = TEMPO_RE.exec(row.reps ?? ''); if (m) return { ...row, reps: null, tempo_seg: Number(m[1]) }; }
  if (table === 'Exercicios') { const m = MODO_RE.exec(row.equipamento ?? ''); if (m) return { ...row, equipamento: row.equipamento.replace(MODO_RE, ''), por_tempo: m[1] === 'tempo' }; }
  return row;
}

function normalize(table, raw) {
  const row = fromWire(table, raw);
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === 'por_tempo') out[k] = v === true || v === 'true';
    else if (k === 'excluido') out[k] = v === true || v === 'sim' || v === 'TRUE' || v === 1;
    else if (NUMERIC.has(k)) out[k] = v === '' || v === null ? null : Number(v);
    else if (k === 'itens') { try { out[k] = typeof v === 'string' ? (v ? JSON.parse(v) : []) : v; } catch { out[k] = []; } }
    else out[k] = v === null ? '' : String(v);
  }
  return out;
}

/** Aplica linhas vindas da planilha (não sobrescreve o que ainda está pendente de envio). */
export async function applyRemote(data) {
  const changed = new Set();
  const t = tx(TABLES, 'readwrite');
  for (const table of TABLES) {
    for (const raw of data[table] || []) {
      if (!raw.id || queue.has(`${table}:${raw.id}`)) continue;
      const row = normalize(table, raw);
      state[table].set(row.id, row);
      t.objectStore(table).put(row);
      changed.add(table);
    }
  }
  await new Promise(res => { t.oncomplete = res; t.onerror = res; });
  changed.forEach(emit);
  return changed.size;
}

export function pendingOps(limit = 400, allowed = null) {
  const ops = [];
  for (const [key, ver] of queue) {
    const i = key.indexOf(':');
    const table = key.slice(0, i), id = key.slice(i + 1);
    if (allowed && !allowed.includes(table)) continue;
    const row = state[table]?.get(id);
    if (row) ops.push({ key, ver, table, row });
    if (ops.length >= limit) break;
  }
  return ops;
}
export function pendingCount() { return queue.size; }
/** Tabelas com alterações esperando envio. */
export function pendingTables() { return new Set([...queue.keys()].map(k => k.slice(0, k.indexOf(':')))); }
export function ackOps(ops) {
  const t = tx(['queue'], 'readwrite');
  ops.forEach(op => { if (queue.get(op.key) === op.ver) { queue.delete(op.key); t.objectStore('queue').delete(op.key); } });
}

export function getMeta(key, def = null) { return meta.has(key) ? meta.get(key) : def; }
export function setMeta(key, value) {
  if (value === undefined) { meta.delete(key); tx(['meta'], 'readwrite').objectStore('meta').delete(key); return; }
  meta.set(key, value);
  tx(['meta'], 'readwrite').objectStore('meta').put(value, key);
}

export async function wipe() {
  const t = tx([...TABLES, 'queue', 'meta'], 'readwrite');
  [...TABLES, 'queue', 'meta'].forEach(s => t.objectStore(s).clear());
  await new Promise(res => { t.oncomplete = res; });
  TABLES.forEach(tb => state[tb].clear()); queue.clear(); meta.clear();
  TABLES.forEach(emit);
}

export function dump() { return Object.fromEntries(TABLES.map(t => [t, [...state[t].values()]])); }

/** Importa um backup JSON: tudo entra na fila para subir à planilha. */
export function importDump(data) {
  for (const table of TABLES) (data[table] || []).forEach(r => r.id && put(table, normalize(table, r), { silent: true }));
  TABLES.forEach(emit);
}
