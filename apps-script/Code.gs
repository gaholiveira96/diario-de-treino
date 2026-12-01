/**
 * Diário de Treino — backend na planilha. Versão 3 (Medidas, Perfil e importação de corridas do Strava).
 *
 * Como usar (resumo; o passo a passo completo está no SETUP.md):
 *   1. Planilha nova > Extensões > Apps Script > cole este arquivo inteiro.
 *   2. Rode a função `setup` uma vez (autorize). Ela cria as abas e mostra a CHAVE no registro.
 *   3. Implantar > Nova implantação > App da Web
 *        Executar como: Eu  |  Quem pode acessar: Qualquer pessoa
 *   4. Cole a URL /exec e a CHAVE na tela Ajustes do app.
 */

var SCHEMA = {
  Treinos:    ['id', 'data', 'inicio', 'fim', 'rotina_id', 'rotina_nome', 'observacao'],
  Series:     ['id', 'treino_id', 'data', 'exercicio_id', 'exercicio_nome', 'grupo', 'ordem_exercicio', 'ordem_serie',
               'tipo', 'peso', 'reps', 'rpe', 'observacao'],
  Corridas:   ['id', 'data', 'distancia_km', 'duracao_seg', 'fc_media', 'elevacao_m', 'observacao'],
  Rotinas:    ['id', 'nome', 'ordem', 'itens'],
  Exercicios: ['id', 'nome', 'grupo', 'equipamento'],
  Medidas:    ['id', 'data', 'peso', 'gordura', 'cintura', 'observacao'],
  Perfil:     ['id', 'sexo', 'nascimento', 'altura', 'atividade']
};
// Colunas de controle, no fim de cada aba.
var META = ['atualizado_em', 'excluido', '_sync'];
// Colunas acrescentadas em versões novas: ficam DEPOIS das de controle para não desalinhar as linhas antigas.
var EXTRA = { Corridas: ['nome', 'origem', 'strava_id'] };
// Colunas numéricas (o resto é gravado como texto puro, para o Sheets não converter).
var NUMERIC = { ordem_exercicio: 1, ordem_serie: 1, peso: 1, reps: 1, rpe: 1, distancia_km: 1, duracao_seg: 1,
                fc_media: 1, elevacao_m: 1, ordem: 1, gordura: 1, cintura: 1, altura: 1, atividade: 1, _sync: 1 };

function headersOf(table) { return SCHEMA[table].concat(META, EXTRA[table] || []); }

/** Rode uma vez pelo editor. Pode rodar de novo sem perder dados. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SCHEMA).forEach(function (table) {
    var sh = ss.getSheetByName(table) || ss.insertSheet(table);
    var headers = headersOf(table);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    headers.forEach(function (h, i) {
      sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat(NUMERIC[h] ? '0.##' : '@');
    });
    sh.hideColumns(headers.indexOf('_sync') + 1);
  });
  var blank = ss.getSheetByName('Página1') || ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);

  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('TOKEN', token);
  }
  Logger.log('CHAVE do app: ' + token);
  return token;
}

var APP_URL = 'https://gaholiveira96.github.io/diario-de-treino/';

/** Menu "Diário de Treino" na planilha. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Diário de Treino')
    .addItem('Gerar link de conexão do celular', 'gerarLink')
    .addSeparator()
    .addItem('Conectar Strava', 'configurarStrava')
    .addItem('Importar corridas do Strava agora', 'stravaImportarAgora')
    .addItem('Desconectar Strava', 'desconectarStrava')
    .addToUi();
}

/** Limpa e valida a URL /exec; guarda para o Strava usar como endereço de retorno. */
function cleanExecUrl(u) {
  var exec = String(u || '').trim().replace(/\/macros\/u\/\d+\//, '/macros/');
  return /^https:\/\/script\.google\.com\/.+\/exec$/.test(exec) ? exec : null;
}

/** Pede a URL /exec da implantação e mostra o link que conecta o app do celular a esta planilha. */
function gerarLink() {
  var ui = SpreadsheetApp.getUi();
  var token = PropertiesService.getScriptProperties().getProperty('TOKEN') || setup();
  var r = ui.prompt('Link de conexão', 'Cole a URL do App da Web (a que termina em /exec):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  // com várias contas logadas a URL vem com /u/1/, que não abre sem login
  var exec = cleanExecUrl(r.getResponseText());
  if (!exec) { ui.alert('Essa URL não parece certa. Ela começa com https://script.google.com/ e termina em /exec.'); return; }
  PropertiesService.getScriptProperties().setProperty('EXEC_URL', exec);
  var link = APP_URL + '#/conectar?url=' + encodeURIComponent(exec) + '&token=' + encodeURIComponent(token);
  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;font-size:14px">' +
    '<p>Mande este link para você mesmo (WhatsApp, e-mail) e abra <b>no celular</b>:</p>' +
    '<textarea id="l" style="width:100%;height:110px" readonly>' + link + '</textarea>' +
    '<p><button onclick="var t=document.getElementById(\'l\');t.select();document.execCommand(\'copy\');this.textContent=\'Copiado!\'">Copiar link</button></p>' +
    '<p style="color:#666">Quem tiver esse link consegue gravar na sua planilha — não compartilhe.</p></div>'
  ).setWidth(460).setHeight(300);
  ui.showModalDialog(html, 'Conectar o celular');
}

/** Edições feitas à mão na planilha também chegam ao app. */
function onEdit(e) {
  var sh = e.range.getSheet();
  if (!SCHEMA[sh.getName()] || e.range.getRow() < 2) return;
  var col = headersOf(sh.getName()).indexOf('_sync') + 1;
  var now = Date.now();
  var n = e.range.getNumRows();
  var vals = [];
  for (var i = 0; i < n; i++) vals.push([now]);
  sh.getRange(e.range.getRow(), col, n, 1).setValues(vals);
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkToken(token) {
  var t = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!t || token !== t) throw new Error('Chave inválida');
}

function cellOut(v, header, tz) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, tz, (header === 'data' || header === 'nascimento') ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v;
}

/** GET ?token=...&since=<ms>  → linhas alteradas depois de `since`. */
function doGet(e) {
  var p = e.parameter || {};
  // volta da autorização do Strava (o navegador é redirecionado para cá)
  if (p.state && (p.code || p.error)) return stravaCallback(p);
  try {
    checkToken(p.token);
    var since = Number(p.since || 0);
    // ao sincronizar, busca corridas novas no Strava (no máximo a cada 10 min)
    try { if (props().getProperty("STRAVA_FULL") !== "running") stravaPull(false, 10 * 60 * 1000, 20 * 1000); } catch (x) {}
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var tz = ss.getSpreadsheetTimeZone();
    var serverTime = Date.now();
    var out = {};
    Object.keys(SCHEMA).forEach(function (table) {
      var sh = ss.getSheetByName(table);
      out[table] = [];
      if (!sh || sh.getLastRow() < 2) return;
      var headers = headersOf(table);
      var values = sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).getValues();
      var syncIdx = headers.indexOf('_sync');
      values.forEach(function (row) {
        if (!row[0]) return;
        if (since && Number(row[syncIdx] || 0) <= since) return;
        var obj = {};
        headers.forEach(function (h, i) { if (h !== '_sync') obj[h] = cellOut(row[i], h, tz); });
        out[table].push(obj);
      });
    });
    return json({ ok: true, serverTime: serverTime, tables: Object.keys(SCHEMA), strava: stravaStatus(), data: out });
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  }
}

/**
 * Grava linhas numa aba: atualiza pelo id ou acrescenta no fim.
 * onlyNew = true só acrescenta ids que ainda não existem (usado pelo Strava, para não desfazer edições e exclusões).
 * Devolve quantas linhas foram acrescentadas.
 */
function writeRows(ss, table, rows, now, onlyNew) {
  var sh = ss.getSheetByName(table);
  var headers = headersOf(table);
  var last = sh.getLastRow();
  var ids = last >= 2 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  var index = {};
  ids.forEach(function (id, i) { index[id] = i + 2; });
  var appends = [], pending = {};
  rows.forEach(function (row) {
    var values = headers.map(function (h) {
      if (h === '_sync') return now;
      var v = row[h];
      if (v === undefined || v === null) return '';
      if (typeof v === 'boolean') return v ? 'sim' : '';
      if (typeof v === 'object') return JSON.stringify(v);
      return v;
    });
    var id = String(row.id);
    if (index[id]) { if (!onlyNew) sh.getRange(index[id], 1, 1, headers.length).setValues([values]); }
    else if (pending[id] !== undefined) appends[pending[id]] = values;
    else { pending[id] = appends.length; appends.push(values); }
  });
  if (appends.length) {
    var start = sh.getLastRow() + 1;
    // texto puro nas colunas não numéricas, para o Sheets não transformar datas/ids
    headers.forEach(function (h, i) { sh.getRange(start, i + 1, appends.length, 1).setNumberFormat(NUMERIC[h] ? '0.##' : '@'); });
    sh.getRange(start, 1, appends.length, headers.length).setValues(appends);
  }
  return appends.length;
}

/** POST body (text/plain): {"token": "...", "ops": [{"table": "Series", "row": {...}}]} → upsert por id. */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse(e.postData.contents);
    checkToken(body.token);
    lock.waitLock(20000);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var now = Date.now();
    var byTable = {};
    (body.ops || []).forEach(function (op) {
      if (!SCHEMA[op.table] || !op.row || !op.row.id) return;
      (byTable[op.table] = byTable[op.table] || []).push(op.row);
    });
    Object.keys(byTable).forEach(function (table) { writeRows(ss, table, byTable[table], now, false); });
    return json({ ok: true, serverTime: now, tables: Object.keys(SCHEMA) });
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

/* =====================================================================
   Strava — importa as suas corridas para a aba Corridas.
   O "client secret" e a autorização ficam nas Propriedades do script
   (nunca no app, que é público). Só leitura: nada é enviado ao Strava.
   ===================================================================== */

var STRAVA_RUN_TYPES = { Run: 1, TrailRun: 1, VirtualRun: 1 };

function props() { return PropertiesService.getScriptProperties(); }

/** Menu: guarda Client ID/Secret e mostra o botão de autorização. */
function configurarStrava() {
  var ui = SpreadsheetApp.getUi();
  var pr = props();
  if (!pr.getProperty('TOKEN')) setup();
  var exec = pr.getProperty('EXEC_URL');
  if (!exec) {
    var r0 = ui.prompt('Conectar Strava (1/3)', 'Cole a URL do App da Web desta planilha (a que termina em /exec):', ui.ButtonSet.OK_CANCEL);
    if (r0.getSelectedButton() !== ui.Button.OK) return;
    exec = cleanExecUrl(r0.getResponseText());
    if (!exec) { ui.alert('Essa URL não parece certa. Ela começa com https://script.google.com/ e termina em /exec.'); return; }
    pr.setProperty('EXEC_URL', exec);
  }
  var r1 = ui.prompt('Conectar Strava (2/3)', 'Client ID do seu aplicativo de API do Strava (strava.com/settings/api):', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  var id = r1.getResponseText().trim();
  var r2 = ui.prompt('Conectar Strava (3/3)', 'Client Secret (fica guardado só neste script):', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  var secret = r2.getResponseText().trim();
  if (!/^\d+$/.test(id) || secret.length < 20) { ui.alert('Confira os dados: o Client ID é só números e o Client Secret é um código longo.'); return; }
  var state = Utilities.getUuid().replace(/-/g, '');
  pr.setProperties({ STRAVA_CLIENT_ID: id, STRAVA_CLIENT_SECRET: secret, STRAVA_STATE: state });
  // busca de hora em hora (cria só uma vez)
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'stravaHourly') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('stravaHourly').timeBased().everyHours(1).create();
  var url = 'https://www.strava.com/oauth/authorize?client_id=' + encodeURIComponent(id) + '&response_type=code&approval_prompt=auto'
    + '&scope=activity:read_all&redirect_uri=' + encodeURIComponent(exec) + '&state=' + state;
  ui.showModalDialog(HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;font-size:14px;line-height:1.5">' +
    '<p>Último passo: autorize o acesso às suas atividades. Abre o site do Strava numa aba nova.</p>' +
    '<p><a href="' + url + '" target="_blank" style="display:inline-block;background:#fc4c02;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Autorizar no Strava</a></p>' +
    '<p style="color:#666">Depois de autorizar, todo o seu histórico de corridas é importado em alguns minutos. Pode fechar esta janela.</p></div>'
  ).setWidth(440).setHeight(230), 'Conectar Strava');
}

function stravaCallback(p) {
  var pr = props();
  var page = function (title, msg, ok) {
    return HtmlService.createHtmlOutput(
      '<meta name="viewport" content="width=device-width,initial-scale=1"><div style="font-family:sans-serif;max-width:420px;margin:48px auto;padding:0 20px;text-align:center">' +
      '<div style="font-size:48px">' + (ok ? '✅' : '⚠️') + '</div><h2>' + title + '</h2><p style="color:#555;line-height:1.5">' + msg + '</p></div>'
    ).setTitle('Diário de Treino — Strava');
  };
  if (!pr.getProperty('STRAVA_STATE') || p.state !== pr.getProperty('STRAVA_STATE')) return page('Link expirado', 'Abra de novo o menu Diário de Treino → Conectar Strava na planilha.', false);
  if (p.error) return page('Autorização cancelada', 'Nada foi conectado. Se quiser tentar de novo, use o menu Conectar Strava na planilha.', false);
  if (String(p.scope || '').indexOf('activity:read') < 0) return page('Falta uma permissão', 'Na tela do Strava, deixe marcada a opção de ver suas atividades e tente de novo pelo menu da planilha.', false);
  try {
    var tok = stravaTokenRequest({ grant_type: 'authorization_code', code: p.code });
    var name = tok.athlete ? [tok.athlete.firstname, tok.athlete.lastname].filter(String).join(' ') : '';
    pr.setProperties({ STRAVA_ATHLETE: name, STRAVA_AFTER: '0', STRAVA_PAGE: '1', STRAVA_FULL: 'running', STRAVA_LAST_PULL: '0' });
    pr.deleteProperty('STRAVA_STATE'); pr.deleteProperty('STRAVA_ERROR');
    scheduleStravaContinue(5);
    return page('Strava conectado', 'Olá' + (name ? ', ' + name : '') + '! Estamos importando todo o seu histórico de corridas. Em alguns minutos elas aparecem no app — basta abrir ou tocar em Sincronizar.', true);
  } catch (err) {
    return page('Não deu certo', String(err.message || err), false);
  }
}

/** Troca código/refresh por tokens e guarda. */
function stravaTokenRequest(extra) {
  var pr = props();
  var payload = { client_id: pr.getProperty('STRAVA_CLIENT_ID'), client_secret: pr.getProperty('STRAVA_CLIENT_SECRET') };
  Object.keys(extra).forEach(function (k) { payload[k] = extra[k]; });
  var res = UrlFetchApp.fetch('https://www.strava.com/oauth/token', { method: 'post', payload: payload, muteHttpExceptions: true });
  var body = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() !== 200 || !body.access_token) throw new Error('O Strava recusou a autorização (' + res.getResponseCode() + '): ' + (body.message || 'confira Client ID e Secret'));
  pr.setProperties({ STRAVA_ACCESS: body.access_token, STRAVA_REFRESH: body.refresh_token, STRAVA_EXPIRES: String(body.expires_at) });
  return body;
}

function stravaAccessToken() {
  var pr = props();
  if (!pr.getProperty('STRAVA_REFRESH')) return null;
  if (Number(pr.getProperty('STRAVA_EXPIRES') || 0) - 120 < Date.now() / 1000) stravaTokenRequest({ grant_type: 'refresh_token', refresh_token: pr.getProperty('STRAVA_REFRESH') });
  return pr.getProperty('STRAVA_ACCESS');
}

/**
 * Busca atividades depois de STRAVA_AFTER e grava as corridas novas.
 * full/continuação: pagina até acabar, parando antes do limite de tempo do Google e agendando a continuação.
 * minGapMs: não busca de novo se a última busca foi há menos que isso.
 */
function stravaPull(force, minGapMs, budgetMs) {
  budgetMs = budgetMs || 4 * 60 * 1000;
  var pr = props();
  if (!pr.getProperty('STRAVA_REFRESH')) return 0;
  if (!force && minGapMs && Date.now() - Number(pr.getProperty('STRAVA_LAST_PULL') || 0) < minGapMs) return 0;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(force ? 25000 : 2000)) return 0;
  var t0 = Date.now(), added = 0;
  try {
    pr.setProperty('STRAVA_LAST_PULL', String(Date.now()));
    var token = stravaAccessToken();
    var after = Number(pr.getProperty('STRAVA_AFTER') || 0);
    var page = Number(pr.getProperty('STRAVA_PAGE') || 1);
    var maxStart = Math.max(after, Number(pr.getProperty("STRAVA_MAXSTART") || 0));
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    while (true) {
      var res = UrlFetchApp.fetch('https://www.strava.com/api/v3/athlete/activities?per_page=200&after=' + after + '&page=' + page,
        { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
      var code = res.getResponseCode();
      if (code === 429) throw new Error('Limite de consultas do Strava atingido; a importação continua na próxima hora.');
      if (code === 401) throw new Error('O Strava não aceitou mais a autorização. Use o menu Conectar Strava de novo.');
      if (code !== 200) throw new Error('Strava respondeu ' + code);
      var list = JSON.parse(res.getContentText() || '[]');
      if (!list.length) break;
      var rows = [], now = Date.now();
      list.forEach(function (a) {
        var start = Math.floor(new Date(a.start_date).getTime() / 1000);
        if (start > maxStart) maxStart = start;
        if (!STRAVA_RUN_TYPES[a.sport_type] && !STRAVA_RUN_TYPES[a.type]) return;
        if (!a.distance) return;
        rows.push({
          id: 'strava-' + a.id, data: String(a.start_date_local || a.start_date).slice(0, 10),
          distancia_km: Math.round(a.distance / 10) / 100, duracao_seg: a.moving_time || a.elapsed_time,
          fc_media: a.average_heartrate ? Math.round(a.average_heartrate) : '', elevacao_m: a.total_elevation_gain != null ? Math.round(a.total_elevation_gain) : '',
          observacao: '', nome: a.name || '', origem: 'strava', strava_id: String(a.id), atualizado_em: new Date().toISOString(), excluido: '',
        });
      });
      if (rows.length) added += writeRows(ss, 'Corridas', rows, now, true);
      page++;
      pr.setProperties({ STRAVA_PAGE: String(page), STRAVA_MAXSTART: String(maxStart) });
      if (list.length < 200) break;
      if (Date.now() - t0 > budgetMs) { scheduleStravaContinue(60); return added; }  // continua daqui a 1 min
    }
    // terminou: a próxima busca começa depois da atividade mais recente
    pr.setProperties({ STRAVA_AFTER: String(maxStart), STRAVA_PAGE: "1", STRAVA_FULL: "done" });
    pr.deleteProperty("STRAVA_MAXSTART");
    pr.deleteProperty('STRAVA_ERROR');
    pr.setProperty('STRAVA_IMPORTED', String(Number(pr.getProperty('STRAVA_IMPORTED') || 0) + added));
    return added;
  } catch (err) {
    pr.setProperty('STRAVA_ERROR', String(err.message || err));
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function scheduleStravaContinue(seconds) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'stravaContinue') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('stravaContinue').timeBased().after(seconds * 1000).create();
}
function stravaContinue() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'stravaContinue') ScriptApp.deleteTrigger(t); });
  stravaPull(true);
}
function stravaHourly() { try { stravaPull(true); } catch (x) {} }

/** Menu: busca agora e mostra quantas entraram. */
function stravaImportarAgora() {
  var ui = SpreadsheetApp.getUi();
  if (!props().getProperty('STRAVA_REFRESH')) { ui.alert('O Strava ainda não está conectado. Use Diário de Treino → Conectar Strava.'); return; }
  try { var n = stravaPull(true); ui.alert(n ? n + ' corrida(s) nova(s) importada(s).' : 'Nenhuma corrida nova no Strava.'); }
  catch (err) { ui.alert('Não deu certo: ' + (err.message || err)); }
}

function desconectarStrava() {
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('Desconectar o Strava?', 'As corridas já importadas continuam na planilha e no app.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  var pr = props();
  try { var tk = pr.getProperty('STRAVA_ACCESS'); if (tk) UrlFetchApp.fetch('https://www.strava.com/oauth/deauthorize', { method: 'post', payload: { access_token: tk }, muteHttpExceptions: true }); } catch (x) {}
  ['STRAVA_CLIENT_ID', 'STRAVA_CLIENT_SECRET', 'STRAVA_ACCESS', 'STRAVA_REFRESH', 'STRAVA_EXPIRES', 'STRAVA_STATE', 'STRAVA_ATHLETE',
   'STRAVA_AFTER', 'STRAVA_PAGE', 'STRAVA_FULL', 'STRAVA_LAST_PULL', 'STRAVA_ERROR', 'STRAVA_IMPORTED', "STRAVA_MAXSTART"].forEach(function (k) { pr.deleteProperty(k); });
  ScriptApp.getProjectTriggers().forEach(function (t) { if (/^strava/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ui.alert('Strava desconectado.');
}

/** Resumo para o app (sem nenhum segredo). */
function stravaStatus() {
  var pr = props();
  if (!pr.getProperty('STRAVA_REFRESH')) return { connected: false };
  return {
    connected: true, athlete: pr.getProperty('STRAVA_ATHLETE') || '', importing: pr.getProperty('STRAVA_FULL') === 'running',
    lastPull: Number(pr.getProperty('STRAVA_LAST_PULL') || 0), error: pr.getProperty('STRAVA_ERROR') || '',
  };
}
