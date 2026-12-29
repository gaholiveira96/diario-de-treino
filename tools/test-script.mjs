// Testa o apps-script/Code.gs (v4) fora do Google: planilha e agenda simuladas. node tools/test-script.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); if (nr < 1 || nc < 1) throw new Error('intervalo vazio'); }
  getValues() { return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => this.sh.data[this.r - 1 + i]?.[this.c - 1 + j] ?? '')); }
  setValues(v) { assert.equal(v.length, this.nr); v.forEach((row, i) => { assert.equal(row.length, this.nc); const d = this.sh.data[this.r - 1 + i] ||= []; row.forEach((x, j) => { d[this.c - 1 + j] = x; }); }); return this; }
  setValue(x) { return this.setValues([[x]]); }
  setNumberFormat() { return this; } setFontWeight() { return this; }
}
class Sheet {
  constructor(n, d = []) { this.n = n; this.data = d; }
  getName() { return this.n; } getMaxRows() { return 1000; } getMaxColumns() { return 26; } insertRowsAfter() {} insertColumnsAfter() {} setFrozenRows() {} hideColumns() {}
  getLastRow() { let n = this.data.length; while (n && !(this.data[n - 1] || []).some(x => x !== '' && x != null)) n--; return n; }
  getLastColumn() { return Math.max(0, ...this.data.map(r => (r || []).length)); }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
}
const sheets = new Map(), store = new Map();
const ss = { getSheetByName: n => sheets.get(n) || null, insertSheet: n => { const s = new Sheet(n); sheets.set(n, s); return s; }, getSheets: () => [...sheets.values()], deleteSheet: s => sheets.delete(s.n), getSpreadsheetTimeZone: () => 'America/Sao_Paulo' };
// fusos: agenda em Brasília (-3), script em Nova York (-5), como numa conta com o projeto criado no padrão americano
const OFF = { 'America/Sao_Paulo': -3, 'America/New_York': -5 };
const fmt = (d, tz, f) => { const s = new Date(d.getTime() + OFF[tz] * 36e5).toISOString(); return f === 'yyyy-MM-dd' ? s.slice(0, 10) : f === 'HH:mm' ? s.slice(11, 16) : s.slice(0, 19); };
const parse = (s, tz) => new Date(Date.parse((s.length === 10 ? s + 'T00:00' : s.replace(' ', 'T')) + ':00Z') - OFF[tz] * 36e5);
let evs = [], nid = 1, criados = 0;
const mk = (t, a, b, todo) => { const e = { id: 'g' + nid++, t, a, b, todo, loc: '', getId: () => e.id, getTitle: () => e.t, setTitle: x => { e.t = x; }, setLocation: x => { e.loc = x; }, getLocation: () => e.loc, setDescription() {}, isAllDayEvent: () => e.todo,
  getStartTime: () => e.a, getEndTime: () => e.b, getAllDayStartDate: () => e.a, getAllDayEndDate: () => e.b, setTime: (x, y) => { e.a = x; e.b = y; e.todo = false; }, setAllDayDate: x => { e.a = x; e.b = new Date(+x + 864e5); e.todo = true; }, deleteEvent: () => { evs = evs.filter(v => v !== e); } }; evs.push(e); return e; };
const cal = { getName: () => 'Pessoal', getTimeZone: () => 'America/Sao_Paulo', getEvents: () => evs, getEventById: id => evs.find(e => e.id === id) || null, createEvent: (t, a, b) => { criados++; return mk(t, a, b, false); }, createAllDayEvent: (t, a) => { criados++; return mk(t, a, new Date(+a + 864e5), true); } };
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ss }, CalendarApp: { getDefaultCalendar: () => cal, getAllOwnedCalendars: () => [cal] },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => store.get(k) ?? null, setProperty: (k, v) => store.set(k, v) }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Session: { getScriptTimeZone: () => 'America/New_York' },
  Utilities: { getUuid: () => 'tok-en', formatDate: fmt, parseDate: parse }, Logger: { log() {} },
  ContentService: { createTextOutput: text => ({ text, setMimeType() { return this; } }), MimeType: {} }, Date, JSON, Math, console,
};
vm.createContext(ctx); vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), ctx);
const rows = t => { const [h, ...d] = sheets.get(t).data; return d.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']))); };
const post = ops => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ token: 'token', ops }) } }).text);
const get = q => JSON.parse(ctx.doGet({ parameter: { token: 'token', ...q } }).text);
const ok = m => console.log('  ✓ ' + m);

// planilha como está hoje: script v2, com dados, e uma aba particular do usuário
sheets.set('Treinos', new Sheet('Treinos', [['id', 'data', 'inicio', 'fim', 'rotina_id', 'rotina_nome', 'observacao', 'atualizado_em', 'excluido', '_sync'], ['t1', '2026-12-20', 'a', 'b', '', 'Costas', '', 'x', '', 5]]));
sheets.set('Corridas', new Sheet('Corridas', [['id', 'data', 'distancia_km', 'duracao_seg', 'fc_media', 'elevacao_m', 'observacao', 'atualizado_em', 'excluido', '_sync'], ['c1', '2026-12-21', 5, 1600, 150, 20, 'ok', 'x', '', 7]]));
sheets.set('Minhas contas', new Sheet('Minhas contas', [['Mês', 'Valor'], ['jan', 10]]));
store.set('TOKEN', 'token');
ctx.setup(); ctx.setup();
assert.equal(rows('Treinos')[0].rotina_nome, 'Costas'); assert.equal(rows('Corridas')[0].atualizado_em, 'x'); assert.equal(rows('Corridas')[0].nome, '');
assert.equal(sheets.get('Treinos').data[0].length, 10); ok('atualizar da v2 mantém os dados alinhados; rodar setup duas vezes não duplica nada');
let r = get({ since: '0' });
assert.equal(r.versao, 4); assert.equal(r.data.Treinos[0].id, 't1'); assert.ok(!('Minhas contas' in r.data)); assert.equal(r.agenda, undefined); ok('lê pelo nome da coluna e ignora as abas particulares');
r = post([{ table: 'Lancamentos', row: { id: 'l1', data: '2026-12-29', valor: 38.5, pago: true, itens: [1] } }]);
assert.equal(r.ok, true); assert.deepEqual({ ...rows('Lancamentos')[0], _sync: 0 }, { id: 'l1', data: '2026-12-29', valor: 38.5, pago: 'sim', itens: '[1]', atualizado_em: '', excluido: '', _sync: 0 }); ok('aba que o script nunca viu é criada sozinha');
post([{ table: 'Lancamentos', row: { id: 'l1', valor: 40, conta: 'Nubank' } }]);
assert.equal(rows('Lancamentos')[0].data, '2026-12-29'); assert.equal(rows('Lancamentos')[0].conta, 'Nubank'); assert.equal(rows('Lancamentos').length, 1); ok('coluna nova entra no fim; campo não enviado mantém o valor');
assert.equal(post([{ table: 'Minhas contas', row: { id: 'x' } }]).ok, true); assert.equal(sheets.get('Minhas contas').data.length, 2); ok('não grava em aba particular');
assert.match(JSON.parse(ctx.doGet({ parameter: { token: 'errado' } }).text).error, /Chave/); ok('chave errada é recusada');

mk('Dentista', parse('2027-01-05 15:00', 'America/Sao_Paulo'), parse('2027-01-05 16:00', 'America/Sao_Paulo'), false);
mk('Viagem', parse('2027-01-10', 'America/New_York'), parse('2027-01-13', 'America/New_York'), true);
let a = get({ since: '0', agenda: '1' }).agenda.eventos;
assert.deepEqual([a[0].data, a[0].hora, a[0].hora_fim], ['2027-01-05', '15:00', '16:00']); assert.deepEqual([a[1].data, a[1].data_fim, a[1].hora], ['2027-01-10', '2027-01-12', '']); ok('horários e dias inteiros certos, mesmo com o script em outro fuso');
const ev = { id: 'e1', titulo: 'Reunião', data: '2027-01-06', hora: '23:30', hora_fim: '00:15', local: 'Casa' };
post([{ table: 'Eventos', row: ev }]); post([{ table: 'Eventos', row: { ...ev, gcal_id: '' } }]);
assert.equal(criados, 1); const g = rows('Eventos')[0].gcal_id; assert.ok(g); a = get({ agenda: '1' }).agenda.eventos.find(x => x.gcal_id === g);
assert.deepEqual([a.data, a.hora, a.data_fim, a.hora_fim, a.local], ['2027-01-06', '23:30', '2027-01-07', '00:15', 'Casa']); ok('evento do app vai para a agenda uma vez só, mesmo reenviado');
post([{ table: 'Eventos', row: { id: 'e1', titulo: 'Reunião 2', hora: '', hora_fim: '' } }]); a = get({ agenda: '1' }).agenda.eventos.find(x => x.gcal_id === g);
assert.deepEqual([criados, a.titulo, a.hora, a.data], [1, 'Reunião 2', '', '2027-01-06']); ok('editar muda o mesmo evento');
post([{ table: 'Eventos', row: { id: 'e1', excluido: true } }]); assert.ok(!evs.some(e => e.id === g)); ok('excluir no app apaga da agenda; os outros eventos ficam');
assert.equal(evs.length, 2);
ctx.CalendarApp.getAllOwnedCalendars = () => { throw new Error('sem permissão'); };
r = get({ agenda: '1' }); assert.equal(r.ok, true); assert.equal(r.agenda.ok, false); ok('sem permissão da agenda, o resto continua sincronizando');
console.log('Tudo certo.');
