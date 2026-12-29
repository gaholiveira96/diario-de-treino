// Testa o apps-script/Code.gs fora do Google: simula planilha, propriedades, gatilhos e a API do Strava.
// node tools/test-strava.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = ['Code', 'Strava'].map(f => readFileSync(new URL(`../apps-script/${f}.gs`, import.meta.url), 'utf8')).join('\n');

/* ---------- Google falso ---------- */
class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = this.sh.data[this.r - 1 + i] || []; out.push(Array.from({ length: this.nc }, (_, j) => row[this.c - 1 + j] ?? '')); } return out; }
  setValues(v) { v.forEach((row, i) => { const ri = this.r - 1 + i; this.sh.data[ri] = this.sh.data[ri] || []; row.forEach((x, j) => { this.sh.data[ri][this.c - 1 + j] = x; }); }); return this; }
  setNumberFormat() { return this; } setFontWeight() { return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.data = []; }
  getName() { return this.name; }
  getLastRow() { let n = this.data.length; while (n && !(this.data[n - 1] || []).some(x => x !== '' && x != null)) n--; return n; }
  getMaxRows() { return 1000; } getMaxColumns() { return 26; } getLastColumn() { return Math.max(0, ...this.data.map(r => (r || []).length)); }
  insertColumnsAfter() {} insertRowsAfter() {}
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  setFrozenRows() {} hideColumns() {}
}
const sheets = new Map();
const ss = {
  getSheetByName: n => sheets.get(n) || null,
  insertSheet: n => { const s = new Sheet(n); sheets.set(n, s); return s; },
  getSheets: () => [...sheets.values()], deleteSheet: s => sheets.delete(s.name),
  getSpreadsheetTimeZone: () => 'America/Sao_Paulo',
};
const store = new Map();
const propsSvc = {
  getProperty: k => (store.has(k) ? store.get(k) : null),
  setProperty: (k, v) => store.set(k, String(v)),
  setProperties: o => Object.entries(o).forEach(([k, v]) => store.set(k, String(v))),
  deleteProperty: k => store.delete(k),
};
let triggers = [];
const trig = fn => { const t = { fn, getHandlerFunction: () => fn }; return { timeBased: () => ({ after: () => ({ create: () => triggers.push(t) }), everyHours: () => ({ create: () => triggers.push({ ...t, hourly: true }) }) }) }; };

/* ---------- Strava falso ---------- */
const DAY = 86400;
let acts = [];
let nextId = 1000;
function addActivity(type, daysAgo, km) {
  const start = Math.floor(Date.UTC(2026, 11, 1) / 1000) - daysAgo * DAY + 7 * 3600;
  acts.push({ id: nextId++, type, sport_type: type, name: `${type} ${daysAgo}`, distance: km * 1000, moving_time: Math.round(km * 330), elapsed_time: Math.round(km * 360),
    average_heartrate: type.includes('Run') ? 150.4 : undefined, total_elevation_gain: 33.6,
    start_date: new Date(start * 1000).toISOString(), start_date_local: new Date((start - 3 * 3600) * 1000).toISOString().replace('.000', '') });
}
// ~3 anos de histórico misturando tipos
for (let d = 1100; d > 0; d -= 3) addActivity(['Run', 'Run', 'Ride', 'WeightTraining', 'VirtualRun', 'TrailRun', 'Walk'][d % 7], d, 3 + (d % 9));
const runsExpected = () => acts.filter(a => ['Run', 'TrailRun', 'VirtualRun'].includes(a.sport_type)).length;
let tokenCalls = 0, apiCalls = 0, expiredOnce = false;
const UrlFetchApp = {
  fetch(url, opts = {}) {
    const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
    if (url.startsWith('https://www.strava.com/oauth/token')) {
      tokenCalls++;
      const p = opts.payload;
      assert.equal(p.client_id, '12345'); assert.ok(p.client_secret.length >= 20);
      if (p.grant_type === 'authorization_code') assert.equal(p.code, 'CODE-OK');
      return resp(200, { access_token: 'acc' + tokenCalls, refresh_token: 'ref' + tokenCalls, expires_at: Math.floor(Date.now() / 1000) + (expiredOnce ? 21600 : -10), athlete: { firstname: 'Gabriel', lastname: 'O.' } });
    }
    if (url.startsWith('https://www.strava.com/api/v3/athlete/activities')) {
      apiCalls++;
      const q = new URL(url).searchParams;
      const after = Number(q.get('after')), page = Number(q.get('page')), per = Number(q.get('per_page'));
      const list = acts.filter(a => Date.parse(a.start_date) / 1000 > after).sort((a, b) => Date.parse(a.start_date) - Date.parse(b.start_date));
      return resp(200, list.slice((page - 1) * per, page * per));
    }
    if (url.startsWith('https://www.strava.com/oauth/deauthorize')) return resp(200, {});
    throw new Error('URL inesperada ' + url);
  },
};

const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ss, getUi: () => { throw new Error('sem UI no teste'); } },
  PropertiesService: { getScriptProperties: () => propsSvc },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
  ScriptApp: { getProjectTriggers: () => triggers, newTrigger: trig, deleteTrigger: t => { triggers = triggers.filter(x => x !== t); } },
  UrlFetchApp, CalendarApp: { getDefaultCalendar: () => ({ getName: () => 'x' }) },
  Utilities: { getUuid: () => 'aaaaaaaa-bbbb-cccc-dddd-' + Math.random().toString(16).slice(2, 14), formatDate: (d) => d.toISOString().slice(0, 10) },
  Logger: { log: () => {} },
  HtmlService: { createHtmlOutput: html => ({ html, setTitle() { return this; }, setWidth() { return this; }, setHeight() { return this; } }) },
  ContentService: { createTextOutput: t => ({ text: t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  console, Date, JSON, Math, String, Number, Object, Array,
};
vm.createContext(ctx);
vm.runInContext(code, ctx);
const G = ctx;
const corridas = () => { const sh = sheets.get('Corridas'); const h = sh.data[0]; return sh.data.slice(1).filter(r => r[0]).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
const ok = msg => console.log('  ✓ ' + msg);

/* ---------- 1. planilha v2 existente + setup v3 ---------- */
console.log('1. atualização da planilha');
sheets.set('Corridas', Object.assign(new Sheet('Corridas'), {
  data: [['id', 'data', 'distancia_km', 'duracao_seg', 'fc_media', 'elevacao_m', 'observacao', 'atualizado_em', 'excluido', '_sync'],
         ['manual-1', '2026-11-20', 5, 1600, 150, 20, 'antiga', '2026-11-20T10:00:00Z', '', 111]],
}));
G.setup();
const h = sheets.get('Corridas').data[0];
assert.deepEqual(h.slice(7), ['atualizado_em', 'excluido', '_sync', 'nome', 'origem', 'strava_id']);
assert.equal(corridas()[0].atualizado_em, '2026-11-20T10:00:00Z'); assert.equal(corridas()[0].nome, '');
ok('colunas novas no fim; linha antiga continua alinhada');

/* ---------- 2. autorização ---------- */
console.log('2. autorização');
store.set('STRAVA_CLIENT_ID', '12345'); store.set('STRAVA_CLIENT_SECRET', 'x'.repeat(40)); store.set('STRAVA_STATE', 'st1'); store.set('EXEC_URL', 'https://script.google.com/macros/s/X/exec');
let page = G.doGet({ parameter: { state: 'errado', code: 'CODE-OK', scope: 'read,activity:read_all' } });
assert.match(page.html, /Link expirado/); ok('state errado é recusado');
page = G.doGet({ parameter: { state: 'st1', code: 'CODE-OK', scope: 'read' } });
assert.match(page.html, /Falta uma permissão/); ok('sem permissão de atividades avisa');
page = G.doGet({ parameter: { state: 'st1', code: 'CODE-OK', scope: 'read,activity:read_all' } });
assert.match(page.html, /Strava conectado/); assert.match(page.html, /Gabriel/);
assert.equal(store.get('STRAVA_FULL'), 'running'); assert.ok(triggers.some(t => t.fn === 'stravaContinue'));
assert.equal(store.has('STRAVA_CLIENT_SECRET'), true); assert.equal(store.has('STRAVA_STATE'), false);
ok('código trocado por tokens, importação agendada');

/* ---------- 3. importação completa, interrompida e retomada ---------- */
console.log('3. importação do histórico');
G.stravaPull(true, 0, 1);                 // orçamento de 1 ms: faz 1 página e agenda continuação
assert.equal(corridas().filter(r => r.origem === 'strava').length > 0, true);
assert.equal(store.get('STRAVA_FULL'), 'running'); assert.equal(store.get('STRAVA_PAGE'), '2');
ok(`pausou após 1 página (${corridas().length - 1} corridas) e agendou continuação`);
const st = JSON.parse(G.doGet({ parameter: { token: store.get('TOKEN'), since: '0' } }).text);
assert.equal(st.strava.importing, true); ok('sincronizar durante a importação não trava (não busca no Strava)');
G.stravaContinue();
const imported = corridas().filter(r => r.origem === 'strava');
assert.equal(imported.length, runsExpected());
assert.equal(new Set(imported.map(r => r.id)).size, imported.length);
assert.equal(store.get('STRAVA_FULL'), 'done');
assert.equal(Number(store.get('STRAVA_AFTER')), Math.max(...acts.map(a => Date.parse(a.start_date) / 1000)));
assert.ok(!triggers.some(t => t.fn === 'stravaContinue'));
ok(`${imported.length} corridas de ${acts.length} atividades (pedal, caminhada e musculação ignorados), sem duplicatas`);
const one = imported.find(r => r.strava_id === String(acts.find(a => a.sport_type === 'Run').id));
assert.equal(one.data.length, 10); assert.equal(one.fc_media, 150); assert.equal(one.elevacao_m, 34); assert.ok(one.distancia_km > 0 && one.duracao_seg > 0);
assert.equal(corridas().find(r => r.id === 'manual-1').observacao, 'antiga');
ok('campos mapeados (data local, km, tempo, FC, elevação); corrida manual intacta');
assert.ok(tokenCalls >= 2); ok('token expirado é renovado sozinho');

/* ---------- 4. incremental: exclusões e edições não voltam ---------- */
console.log('4. busca incremental');
const sh = sheets.get('Corridas');
const head = sh.data[0];
const victim = sh.data.findIndex(r => r[0] === imported[5].id);
sh.data[victim][head.indexOf('excluido')] = 'sim';
const edited = sh.data.findIndex(r => r[0] === imported[6].id);
sh.data[edited][head.indexOf('observacao')] = 'editada no app';
const before = apiCalls;
let n = G.stravaPull(true);
assert.equal(n, 0); ok('nada novo → nada gravado');
addActivity('Run', 0, 10); addActivity('Ride', 0, 30); addActivity('TrailRun', 0, 12);
n = G.stravaPull(true);
assert.equal(n, 2);
assert.equal(sh.data[victim][head.indexOf('excluido')], 'sim');
assert.equal(sh.data[edited][head.indexOf('observacao')], 'editada no app');
assert.ok(apiCalls - before <= 3);
ok('2 corridas novas; excluída continua excluída; edição preservada; poucas chamadas à API');

/* ---------- 5. sincronização do app ---------- */
console.log('5. app');
const r = JSON.parse(G.doGet({ parameter: { token: store.get('TOKEN'), since: '0' } }).text);
assert.equal(r.ok, true); assert.equal(r.strava.connected, true); assert.equal(r.strava.athlete, 'Gabriel O.');
assert.ok(!JSON.stringify(r.strava).includes('x'.repeat(10)) && !('client_secret' in r.strava));
assert.equal(r.data.Corridas.find(x => x.origem === 'strava').nome.length > 0, true);
ok('app recebe corridas com nome/origem e o status, sem nenhum segredo');
const post = JSON.parse(G.doPost({ postData: { contents: JSON.stringify({ token: store.get('TOKEN'), ops: [{ table: 'Corridas', row: { ...r.data.Corridas.find(x => x.origem === 'strava'), observacao: 'do celular' } }] }) } }).text);
assert.equal(post.ok, true); ok('editar uma corrida do Strava no app grava normalmente');

console.log('\nTodos os testes passaram.');
