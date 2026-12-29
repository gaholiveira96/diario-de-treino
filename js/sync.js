// Sincronização com a planilha via Apps Script (envia a fila, depois baixa o que mudou).
import * as db from './db.js';
import { lsGet } from './util.js';

let running = null;
let status = { state: 'idle', msg: '' };
let statusListeners = [];
let timer;

// Com várias contas Google logadas, a URL copiada vem com /u/1/ — e essa versão não abre sem login.
export function cleanUrl(url) { return String(url || '').trim().replace(/\/macros\/u\/\d+\//, '/macros/'); }
export function config() { const c = lsGet('cfg', {}); return c.url ? { ...c, url: cleanUrl(c.url) } : c; }
/** Tabelas que o script da planilha conhece. Scripts antigos não informam; neles só existiam estas. */
export const LEGACY_TABLES = ['Treinos', 'Series', 'Corridas', 'Rotinas', 'Exercicios'];
export function serverTables() { return db.getMeta('serverTables', null) || LEGACY_TABLES; }
/** Desde a versão 4 o script cria sozinho as abas de que o app precisar. */
const known = res => (res.versao >= 4 ? db.TABLES : res.tables || LEGACY_TABLES);
/** A planilha conectada ainda usa um script anterior ao 4 (sem agenda e sem as áreas novas)? */
export function scriptOutdated() { return isConfigured() && !!db.getMeta('lastSyncAt') && (db.getMeta('scriptV', 0) || 0) < 4; }

let agendaAt = 0, agendaWanted = false;
/** Pede os eventos do Google Agenda, no máximo a cada 5 minutos. */
export function wantAgenda(force = false) {
  if (!isConfigured() || (!force && Date.now() - agendaAt < 300000)) return;
  agendaWanted = true; if (!force) agendaAt = Date.now(); scheduleSoon(400);
}

/** Há dados esperando uma versão nova do script da planilha? */
export function needsScriptUpdate() {
  if (!isConfigured()) return false;
  const server = serverTables();
  return [...db.pendingTables()].some(t => !server.includes(t));
}
export function isConfigured() { const c = config(); return !!(c.url && c.token); }
export function getStatus() { return { ...status, pending: db.pendingCount(), last: db.getMeta('lastSyncAt') }; }
export function onStatus(fn) { statusListeners.push(fn); }
function setStatus(state, msg = '') { status = { state, msg }; statusListeners.forEach(fn => fn(getStatus())); }

async function call(method, params, body) {
  const { url, token } = config();
  const u = new URL(url);
  if (method === 'GET') { u.searchParams.set('token', token); Object.entries(params || {}).forEach(([k, v]) => u.searchParams.set(k, v)); }
  const res = await fetch(u, method === 'GET'
    ? { method: 'GET', redirect: 'follow' }
    // text/plain evita a pré-checagem CORS, que o Apps Script não responde
    : { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token, ...body }) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Resposta inesperada — confira a URL (precisa terminar em /exec) e o acesso "Qualquer pessoa".'); }
  if (!data.ok) throw new Error(data.error || 'Erro na planilha');
  return data;
}

export function sync() {
  if (running) return running;
  running = (async () => {
    if (!isConfigured()) { setStatus('off'); return; }
    if (!navigator.onLine) { setStatus('offline'); return; }
    setStatus('syncing');
    try {
      // só envia (e só dá baixa) nas tabelas que o script da planilha conhece —
      // um script antigo ignoraria as novas e a alteração se perderia.
      const push = async () => {
        const allowed = serverTables();
        for (let guard = 0; guard < 50; guard++) {
          const ops = db.pendingOps(400, allowed);
          if (!ops.length) break;
          const r = await call('POST', null, { ops: ops.map(o => ({ table: o.table, row: db.toWire(o.table, o.row) })) });
          if (r.versao || r.tables) db.setMeta('serverTables', known(r));
          if (ops.some(o => o.table === 'Eventos')) agendaWanted = true; // relê a agenda já com a mudança
          db.ackOps(ops);
        }
      };
      await push();
      const since = db.getMeta('serverSince', 0);
      const pediu = agendaWanted; agendaWanted = false;
      const res = await call('GET', { since, ...(pediu ? { agenda: '1' } : {}) });
      const before = serverTables().join();
      db.setMeta('serverTables', known(res));
      const avisava = scriptOutdated();
      db.setMeta('scriptV', res.versao || 0);
      if (pediu && res.agenda) {
        // se a leitura falhar, mantém os últimos eventos conhecidos na tela
        db.setMeta('agenda', { ok: res.agenda.ok, erro: res.agenda.erro || '', eventos: res.agenda.eventos || db.getMeta('agenda')?.eventos || [], em: new Date().toISOString() });
        db.emit('Eventos');
      }
      db.setMeta('strava', res.strava || null);  // null = script anterior à v3
      if (serverTables().join() !== before) await push();
      await db.applyRemote(res.data);
      // margem de 2 min contra diferença de relógio entre execuções
      db.setMeta('serverSince', Math.max(0, res.serverTime - 120000));
      db.setMeta('lastSyncAt', new Date().toISOString());
      if (avisava !== scriptOutdated()) db.emit('script'); // mostra ou tira o aviso na tela aberta
      setStatus('ok');
    } catch (err) {
      setStatus('error', err.message || String(err));
    }
  })().finally(() => { running = null; });
  return running;
}

export function resetSince() { db.setMeta('serverSince', 0); }

export async function testConnection(url, token) {
  const u = new URL(cleanUrl(url)); u.searchParams.set('token', token); u.searchParams.set('since', String(Date.now() + 864e5));
  const res = await fetch(u, { redirect: 'follow' });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { throw new Error('A URL não respondeu como o script. Ela precisa terminar em /exec e o acesso deve ser "Qualquer pessoa".'); }
  if (!data.ok) throw new Error(data.error);
  return true;
}

export function scheduleSoon(ms = 2500) { clearTimeout(timer); timer = setTimeout(sync, ms); }

export function start() {
  db.setChangeHook(() => { scheduleSoon(); statusListeners.forEach(fn => fn(getStatus())); });
  window.addEventListener('online', () => sync());
  window.addEventListener('offline', () => setStatus('offline'));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wantAgenda(); sync(); } });
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 90000);
  sync();
}
