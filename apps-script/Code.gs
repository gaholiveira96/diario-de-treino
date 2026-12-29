/**
 * Eixo — backend na planilha. Versão 4.
 *
 * O app cria sozinho as abas e colunas de que precisar: áreas novas não exigem trocar este código.
 * Também lê o seu Google Agenda e cria nele os eventos feitos no app.
 *
 * Como usar (resumo; o passo a passo completo está no SETUP.md):
 *   1. Extensões > Apps Script > apague tudo e cole este arquivo inteiro. Salve.
 *   2. Rode a função `setup` uma vez e autorize (planilha e agenda).
 *   3. Primeira vez: Implantar > Nova implantação > App da Web (Executar como: Eu | Quem pode acessar: Qualquer pessoa)
 *      Atualização:  Implantar > Gerenciar implantações > lápis > Versão: Nova versão > Implantar
 */
var VERSAO = 4;

// Ordem das colunas quando a aba é criada. Abas e colunas fora desta lista são criadas conforme o app enviar.
var BASE = {
  Treinos:    ['id', 'data', 'inicio', 'fim', 'rotina_id', 'rotina_nome', 'observacao'],
  Series:     ['id', 'treino_id', 'data', 'exercicio_id', 'exercicio_nome', 'grupo', 'ordem_exercicio', 'ordem_serie',
               'tipo', 'peso', 'reps', 'rpe', 'observacao'],
  Corridas:   ['id', 'data', 'distancia_km', 'duracao_seg', 'fc_media', 'elevacao_m', 'observacao', 'nome', 'origem', 'strava_id'],
  Rotinas:    ['id', 'nome', 'ordem', 'itens'],
  Exercicios: ['id', 'nome', 'grupo', 'equipamento'],
  Medidas:    ['id', 'data', 'peso', 'gordura', 'cintura', 'observacao'],
  Perfil:     ['id', 'sexo', 'nascimento', 'altura', 'atividade'],
  Metas:      ['id', 'nome', 'tipo', 'alvo', 'inicial', 'unidade', 'inicio', 'fim', 'ref', 'ordem'],
  MetaRegistros: ['id', 'meta_id', 'data', 'valor', 'observacao'],
  Tarefas:    ['id', 'titulo', 'data', 'hora', 'repete', 'feito_em', 'proxima_id', 'observacao'],
  Habitos:    ['id', 'nome', 'dias', 'ordem'],
  HabitosFeitos: ['id', 'habito_id', 'data'],
  Vencimentos: ['id', 'nome', 'data', 'repete', 'avisar_dias', 'observacao'],
  Compras:    ['id', 'nome', 'qtd', 'comprado_em', 'arquivado'],
  Eventos:    ['id', 'titulo', 'data', 'hora', 'hora_fim', 'local', 'observacao', 'gcal_id']
};
// Colunas de controle. As linhas são lidas pelo nome da coluna, então a posição não importa.
var CONTROLE = ['atualizado_em', 'excluido', '_sync'];
var APP_URL = 'https://gaholiveira96.github.io/diario-de-treino/';

function props() { return PropertiesService.getScriptProperties(); }

/* ---------- abas ---------- */

function cabecalho(sh) {
  var n = sh.getLastColumn();
  return n ? sh.getRange(1, 1, 1, n).getValues()[0].map(String) : [];
}
/** Só as abas do app: as que têm as colunas id e _sync. As suas outras abas nunca são lidas nem alteradas. */
function abasDoApp(ss) {
  return ss.getSheets().filter(function (sh) { var h = cabecalho(sh); return h.indexOf('id') === 0 && h.indexOf('_sync') > 0; });
}
/** Garante a aba com estas colunas. Colunas que faltarem entram no fim, sem mover as que existem. */
function garantirAba(ss, nome, colunas) {
  var sh = ss.getSheetByName(nome);
  var novas = !sh;
  if (novas) sh = ss.insertSheet(nome);
  var h = cabecalho(sh);
  if (h.length && h[0] !== 'id') throw new Error('A aba "' + nome + '" já existe com outro conteúdo. Renomeie-a na planilha.');
  var faltam = (BASE[nome] || ['id']).concat(colunas || [], CONTROLE)
    .filter(function (c, i, a) { return a.indexOf(c) === i && h.indexOf(c) < 0 && /^[a-z_][a-z0-9_]{0,40}$/i.test(c); });
  if (faltam.length) {
    var sobra = h.length + faltam.length - sh.getMaxColumns();
    if (sobra > 0) sh.insertColumnsAfter(sh.getMaxColumns(), sobra);
    sh.getRange(1, h.length + 1, 1, faltam.length).setValues([faltam]).setFontWeight('bold');
    h = h.concat(faltam);
  }
  if (novas) { sh.setFrozenRows(1); sh.hideColumns(h.indexOf('_sync') + 1); }
  return { sh: sh, h: h };
}

/** Rode uma vez pelo editor. Pode rodar de novo sem perder dados. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(BASE).forEach(function (t) { garantirAba(ss, t); });
  var vazia = ss.getSheetByName('Página1') || ss.getSheetByName('Sheet1');
  if (vazia && vazia.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(vazia);
  var token = props().getProperty('TOKEN');
  if (!token) { token = Utilities.getUuid().replace(/-/g, ''); props().setProperty('TOKEN', token); }
  Logger.log('Pronto. Agenda conectada: ' + CalendarApp.getDefaultCalendar().getName());
  return token;
}

/**
 * Grava linhas: atualiza pelo id ou acrescenta no fim. Coluna que não veio na linha mantém o valor que já estava.
 * onlyNew = true só acrescenta ids inexistentes. Devolve quantas linhas foram acrescentadas.
 */
function writeRows(ss, nome, rows, now, onlyNew) {
  var cols = {};
  rows.forEach(function (r) { Object.keys(r).forEach(function (k) { cols[k] = 1; }); });
  delete cols._sync;
  var aba = garantirAba(ss, nome, Object.keys(cols)), sh = aba.sh, h = aba.h;
  var ultima = sh.getLastRow();
  var dados = ultima >= 2 ? sh.getRange(2, 1, ultima - 1, h.length).getValues() : [];
  var iId = h.indexOf('id'), indice = {};
  dados.forEach(function (r, i) { indice[String(r[iId])] = i; });
  var novos = [], pendente = {};
  rows.forEach(function (row) {
    var id = String(row.id), i = indice[id], antigo = i !== undefined ? dados[i] : pendente[id] !== undefined ? novos[pendente[id]] : null;
    if (i !== undefined && onlyNew) return;
    var v = h.map(function (c, j) {
      if (c === '_sync') return now;
      var x = row[c];
      if (x === undefined) return antigo ? antigo[j] : '';
      if (x === null) return '';
      if (typeof x === 'boolean') return x ? 'sim' : '';
      return typeof x === 'object' ? JSON.stringify(x) : x;
    });
    if (i !== undefined) { dados[i] = v; sh.getRange(i + 2, 1, 1, h.length).setValues([v]); }
    else if (antigo) novos[pendente[id]] = v;
    else { pendente[id] = novos.length; novos.push(v); }
  });
  if (novos.length) {
    var ini = sh.getLastRow() + 1, falta = ini + novos.length - 1 - sh.getMaxRows();
    if (falta > 0) sh.insertRowsAfter(sh.getMaxRows(), falta);
    // texto puro nas colunas não numéricas, para o Sheets não transformar datas, horas e ids
    h.forEach(function (c, j) {
      var cheios = novos.map(function (r) { return r[j]; }).filter(function (x) { return x !== ''; });
      var numero = cheios.length && cheios.every(function (x) { return typeof x === 'number'; });
      sh.getRange(ini, j + 1, novos.length, 1).setNumberFormat(numero ? '0.##' : '@');
    });
    sh.getRange(ini, 1, novos.length, h.length).setValues(novos);
  }
  return novos.length;
}

/* ---------- menu ---------- */

function onOpen() {
  var m = SpreadsheetApp.getUi().createMenu('Eixo').addItem('Gerar link de conexão do celular', 'gerarLink');
  if (typeof configurarStrava === 'function') {
    m.addSeparator().addItem('Conectar Strava', 'configurarStrava').addItem('Importar corridas do Strava agora', 'stravaImportarAgora')
      .addItem('Desconectar Strava', 'desconectarStrava');
  }
  m.addToUi();
}

function cleanExecUrl(u) {
  var exec = String(u || '').trim().replace(/\/macros\/u\/\d+\//, '/macros/');
  return /^https:\/\/script\.google\.com\/.+\/exec$/.test(exec) ? exec : null;
}

/** Pede a URL /exec da implantação e mostra o link que conecta o app do celular a esta planilha. */
function gerarLink() {
  var ui = SpreadsheetApp.getUi();
  var token = props().getProperty('TOKEN') || setup();
  var r = ui.prompt('Link de conexão', 'Cole a URL do App da Web (a que termina em /exec):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var exec = cleanExecUrl(r.getResponseText());
  if (!exec) { ui.alert('Essa URL não parece certa. Ela começa com https://script.google.com/ e termina em /exec.'); return; }
  props().setProperty('EXEC_URL', exec);
  var link = APP_URL + '#/conectar?url=' + encodeURIComponent(exec) + '&token=' + encodeURIComponent(token);
  ui.showModalDialog(HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;font-size:14px">' +
    '<p>Mande este link para você mesmo e abra <b>no celular</b>:</p>' +
    '<textarea id="l" style="width:100%;height:110px" readonly>' + link + '</textarea>' +
    '<p><button onclick="var t=document.getElementById(\'l\');t.select();document.execCommand(\'copy\');this.textContent=\'Copiado!\'">Copiar link</button></p>' +
    '<p style="color:#666">Este link é a chave dos seus dados. Não compartilhe.</p></div>'
  ).setWidth(460).setHeight(300), 'Conectar o celular');
}

/** Edições feitas à mão na planilha também chegam ao app. */
function onEdit(e) {
  var sh = e.range.getSheet(), h = cabecalho(sh), col = h.indexOf('_sync') + 1;
  if (h[0] !== 'id' || !col || e.range.getLastRow() < 2) return;
  var ini = Math.max(2, e.range.getRow()), n = e.range.getLastRow() - ini + 1, now = Date.now(), v = [];
  for (var i = 0; i < n; i++) v.push([now]);
  sh.getRange(ini, col, n, 1).setValues(v);
}

/* ---------- comunicação com o app ---------- */

function json(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

function checkToken(token) {
  var t = props().getProperty('TOKEN');
  if (!t || token !== t) throw new Error('Chave inválida');
}

function cellOut(v, coluna, tz) {
  if (!(v instanceof Date)) return v;
  if (/^hora/.test(coluna)) return Utilities.formatDate(v, tz, 'HH:mm');
  return Utilities.formatDate(v, tz, /^(data|nascimento|inicio|fim|feito_em|comprado_em)$/.test(coluna) && v.getHours() + v.getMinutes() === 0 ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ss");
}

/** GET ?token=...&since=<ms>&agenda=1  → linhas alteradas depois de `since` e, se pedido, os eventos da agenda. */
function doGet(e) {
  var p = e.parameter || {}, temStrava = typeof stravaPull === 'function';
  if (temStrava && p.state && (p.code || p.error)) return stravaCallback(p);
  try {
    checkToken(p.token);
    if (temStrava) { try { if (props().getProperty('STRAVA_FULL') !== 'running') stravaPull(false, 10 * 60 * 1000, 20 * 1000); } catch (x) {} }
    var since = Number(p.since || 0), ss = SpreadsheetApp.getActiveSpreadsheet(), tz = ss.getSpreadsheetTimeZone();
    var serverTime = Date.now(), out = {}, tabelas = [];
    abasDoApp(ss).forEach(function (sh) {
      var h = cabecalho(sh), iS = h.indexOf('_sync'), iId = h.indexOf('id'), lista = out[sh.getName()] = [];
      tabelas.push(sh.getName());
      if (sh.getLastRow() < 2) return;
      sh.getRange(2, 1, sh.getLastRow() - 1, h.length).getValues().forEach(function (row) {
        if (!row[iId] || (since && Number(row[iS] || 0) <= since)) return;
        var o = {};
        h.forEach(function (c, i) { if (c && c !== '_sync') o[c] = cellOut(row[i], c, tz); });
        lista.push(o);
      });
    });
    var res = { ok: true, versao: VERSAO, serverTime: serverTime, tables: tabelas, data: out };
    if (temStrava) res.strava = stravaStatus();
    if (p.agenda === '1') res.agenda = lerAgenda();
    return json(res);
  } catch (err) { return json({ ok: false, error: String(err.message || err) }); }
}

/** POST (text/plain): {"token": "...", "ops": [{"table": "Series", "row": {...}}]} → grava por id. */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse(e.postData.contents);
    checkToken(body.token);
    lock.waitLock(20000);
    var ss = SpreadsheetApp.getActiveSpreadsheet(), now = Date.now(), porAba = {}, eventos = {};
    (body.ops || []).forEach(function (op) {
      if (!/^[A-Z][A-Za-z]{1,30}$/.test(op.table) || !op.row || !op.row.id) return;
      if (op.table === 'Eventos') { delete op.row.gcal_id; eventos[op.row.id] = 1; }  // quem manda no gcal_id é a planilha
      (porAba[op.table] = porAba[op.table] || []).push(op.row);
    });
    Object.keys(porAba).forEach(function (t) { writeRows(ss, t, porAba[t], now, false); });
    if (porAba.Eventos) gravarNaAgenda(ss, eventos);
    return json({ ok: true, versao: VERSAO, serverTime: now });
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  } finally { try { lock.releaseLock(); } catch (x) {} }
}

/* ---------- Google Agenda ---------- */

/** Eventos das agendas de que você é dono: de 31 dias atrás a 120 dias à frente. */
function lerAgenda() {
  try {
    var dia = 86400000, ini = new Date(Date.now() - 31 * dia), fim = new Date(Date.now() + 120 * dia);
    var tzScript = Session.getScriptTimeZone(), out = [];
    CalendarApp.getAllOwnedCalendars().forEach(function (cal) {
      var tz = CalendarApp.getDefaultCalendar().getTimeZone();
      cal.getEvents(ini, fim).forEach(function (ev) {
        var todo = ev.isAllDayEvent();
        // no dia inteiro o Google devolve a data no fuso do script, e o fim é o dia seguinte
        var a = todo ? ev.getAllDayStartDate() : ev.getStartTime(), b = todo ? new Date(ev.getAllDayEndDate().getTime() - dia / 2) : ev.getEndTime(), z = todo ? tzScript : tz;
        out.push({ gcal_id: ev.getId(), titulo: ev.getTitle() || '(sem título)', data: Utilities.formatDate(a, z, 'yyyy-MM-dd'), data_fim: Utilities.formatDate(b, z, 'yyyy-MM-dd'),
          hora: todo ? '' : Utilities.formatDate(a, z, 'HH:mm'), hora_fim: todo ? '' : Utilities.formatDate(b, z, 'HH:mm'), local: ev.getLocation() || '' });
      });
    });
    return { ok: true, eventos: out };
  } catch (err) { return { ok: false, erro: String(err.message || err) }; }
}

/** Cria, atualiza ou apaga no Google Agenda os eventos feitos no app. O gcal_id fica na aba Eventos para nunca duplicar. */
function gravarNaAgenda(ss, ids) {
  var sh = ss.getSheetByName('Eventos'), h = cabecalho(sh), c = function (n) { return h.indexOf(n); };
  var tzPlan = ss.getSpreadsheetTimeZone();
  var cal = CalendarApp.getDefaultCalendar(), tz = cal.getTimeZone();
  sh.getRange(2, 1, sh.getLastRow() - 1, h.length).getValues().forEach(function (r, i) {
    if (!ids[r[c('id')]]) return;
    var g = r[c('gcal_id')], ev = g ? cal.getEventById(g) : null;
    if (r[c('excluido')]) { if (ev) ev.deleteEvent(); return; }
    var data = String(cellOut(r[c('data')], 'data', tzPlan)).slice(0, 10), hora = cellOut(r[c('hora')], 'hora', tzPlan), hf = cellOut(r[c('hora_fim')], 'hora_fim', tzPlan);
    var titulo = String(r[c('titulo')]), a, b;
    if (hora) {
      a = Utilities.parseDate(data + ' ' + hora, tz, 'yyyy-MM-dd HH:mm');
      b = hf ? Utilities.parseDate(data + ' ' + hf, tz, 'yyyy-MM-dd HH:mm') : new Date(a.getTime() + 3600000);
      if (b <= a) b = new Date(b.getTime() + 86400000);  // termina depois da meia-noite
      if (ev) ev.setTime(a, b); else ev = cal.createEvent(titulo, a, b);
    } else {
      a = Utilities.parseDate(data, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      if (ev) ev.setAllDayDate(a); else ev = cal.createAllDayEvent(titulo, a);
    }
    if (ev.getId() !== g) sh.getRange(i + 2, c('gcal_id') + 1).setNumberFormat('@').setValue(ev.getId());
    ev.setTitle(titulo); ev.setLocation(String(r[c('local')] || '')); ev.setDescription(String(r[c('observacao')] || ''));
  });
}
