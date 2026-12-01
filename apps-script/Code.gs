/**
 * Diário de Treino — backend na planilha. Versão 2 (abas Medidas e Perfil).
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
// Colunas numéricas (o resto é gravado como texto puro, para o Sheets não converter).
var NUMERIC = { ordem_exercicio: 1, ordem_serie: 1, peso: 1, reps: 1, rpe: 1, distancia_km: 1, duracao_seg: 1,
                fc_media: 1, elevacao_m: 1, ordem: 1, gordura: 1, cintura: 1, altura: 1, atividade: 1, _sync: 1 };

function headersOf(table) { return SCHEMA[table].concat(META); }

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
    .addToUi();
}

/** Pede a URL /exec da implantação e mostra o link que conecta o app do celular a esta planilha. */
function gerarLink() {
  var ui = SpreadsheetApp.getUi();
  var token = PropertiesService.getScriptProperties().getProperty('TOKEN') || setup();
  var r = ui.prompt('Link de conexão', 'Cole a URL do App da Web (a que termina em /exec):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  // com várias contas logadas a URL vem com /u/1/, que não abre sem login
  var exec = r.getResponseText().trim().replace(/\/macros\/u\/\d+\//, '/macros/');
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(exec)) { ui.alert('Essa URL não parece certa. Ela começa com https://script.google.com/ e termina em /exec.'); return; }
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
  try {
    var p = e.parameter || {};
    checkToken(p.token);
    var since = Number(p.since || 0);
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
    return json({ ok: true, serverTime: serverTime, tables: Object.keys(SCHEMA), data: out });
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  }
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
    Object.keys(byTable).forEach(function (table) {
      var sh = ss.getSheetByName(table);
      var headers = headersOf(table);
      var last = sh.getLastRow();
      var ids = last >= 2 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
      var index = {};
      ids.forEach(function (id, i) { index[id] = i + 2; });
      var appends = [], pending = {};
      byTable[table].forEach(function (row) {
        var values = headers.map(function (h) {
          if (h === '_sync') return now;
          var v = row[h];
          if (v === undefined || v === null) return '';
          if (typeof v === 'boolean') return v ? 'sim' : '';
          if (typeof v === 'object') return JSON.stringify(v);
          return v;
        });
        var id = String(row.id);
        if (index[id]) sh.getRange(index[id], 1, 1, headers.length).setValues([values]);
        else if (pending[id] !== undefined) appends[pending[id]] = values;
        else { pending[id] = appends.length; appends.push(values); }
      });
      if (appends.length) {
        var start = sh.getLastRow() + 1;
        // texto puro nas colunas não numéricas, para o Sheets não transformar datas/ids
        headers.forEach(function (h, i) { sh.getRange(start, i + 1, appends.length, 1).setNumberFormat(NUMERIC[h] ? '0.##' : '@'); });
        sh.getRange(start, 1, appends.length, headers.length).setValues(appends);
      }
    });
    return json({ ok: true, serverTime: now, tables: Object.keys(SCHEMA) });
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}
