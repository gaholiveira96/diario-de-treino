/**
 * OPCIONAL — só para quem for ligar o Strava (hoje em stand-by: exige assinatura).
 * Crie um segundo arquivo no Apps Script com este conteúdo, ao lado do Code.gs, e recarregue a planilha.
 */
/* =====================================================================
   Strava — importa as suas corridas para a aba Corridas.
   O "client secret" e a autorização ficam nas Propriedades do script
   (nunca no app, que é público). Só leitura: nada é enviado ao Strava.
   ===================================================================== */

var STRAVA_RUN_TYPES = { Run: 1, TrailRun: 1, VirtualRun: 1 };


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
    ).setTitle('Eixo — Strava');
  };
  if (!pr.getProperty('STRAVA_STATE') || p.state !== pr.getProperty('STRAVA_STATE')) return page('Link expirado', 'Abra de novo o menu Eixo → Conectar Strava na planilha.', false);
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
  if (!props().getProperty('STRAVA_REFRESH')) { ui.alert('O Strava ainda não está conectado. Use Eixo → Conectar Strava.'); return; }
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
