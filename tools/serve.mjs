// Servidor local para testes: arquivos estáticos + uma imitação do Apps Script em /mock/exec.
// node tools/serve.mjs [porta]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.argv[2] || 5190);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const TOKEN = 'teste';
const sheet = { Treinos: new Map(), Series: new Map(), Corridas: new Map(), Rotinas: new Map(), Exercicios: new Map(), Medidas: new Map(), Perfil: new Map() };
const LEGACY = ['Treinos', 'Series', 'Corridas', 'Rotinas', 'Exercicios'];
// /mock/legacy?on=1 imita o script antigo: não conhece Medidas/Perfil, ignora essas linhas e não informa `tables`.
let legacy = false;
// Script v4: aceita qualquer aba e tem agenda. /mock/v4?on=1 liga; /mock/agenda (POST com um evento) simula algo criado no Google.
let v4 = false, gcal = [], gid = 1;
// /mock/strava?state=off|on|importing|error  e  /mock/strava-add?data=AAAA-MM-DD&km=5.1 (corrida "importada")
let strava = { connected: false };

function mock(req, res, url) {
  const send0 = obj => { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(obj)); };
  const send = obj => send0(obj.ok && !legacy ? { ...obj, tables: Object.keys(sheet), ...(v4 ? { versao: 4 } : {}) } : obj);
  if (req.method === 'GET') {
    if (url.searchParams.get('token') !== TOKEN) return send({ ok: false, error: 'Chave inválida' });
    const since = Number(url.searchParams.get('since') || 0);
    const data = {};
    for (const [t, m] of Object.entries(sheet)) if (!legacy || LEGACY.includes(t)) data[t] = [...m.values()].filter(r => r._sync > since).map(({ _sync, ...r }) => r);
    return send({ ok: true, serverTime: Date.now(), ...(legacy || v4 ? {} : { strava }), ...(v4 && url.searchParams.get('agenda') ? { agenda: { ok: true, eventos: gcal } } : {}), data });
  }
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    const b = JSON.parse(body);
    if (b.token !== TOKEN) return send({ ok: false, error: 'Chave inválida' });
    const now = Date.now();
    for (const op of b.ops) {
      if (legacy && !LEGACY.includes(op.table)) continue;
      if (!sheet[op.table]) { if (!v4) continue; sheet[op.table] = new Map(); }
      const row = { ...op.row, _sync: now };
      if (op.table === 'Eventos') {
        row.gcal_id = sheet.Eventos.get(row.id)?.gcal_id || 'g' + gid++;
        gcal = gcal.filter(e => e.gcal_id !== row.gcal_id);
        if (!row.excluido) gcal.push({ gcal_id: row.gcal_id, titulo: row.titulo, data: row.data, data_fim: row.data, hora: row.hora, hora_fim: row.hora_fim, local: row.local });
      }
      if (row.excluido === true) row.excluido = 'sim';
      if (row.itens && typeof row.itens === 'object') row.itens = JSON.stringify(row.itens);
      sheet[op.table].set(row.id, row);
    }
    console.log(`[mock] ${b.ops.length} op(s):`, Object.fromEntries(Object.entries(sheet).map(([k, m]) => [k, m.size])));
    send({ ok: true, serverTime: now });
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname === '/mock/exec') return mock(req, res, url);
  if (url.pathname === '/mock/v4') { v4 = url.searchParams.get('on') === '1'; res.writeHead(200); return res.end('v4=' + v4); }
  if (url.pathname === '/mock/agenda') { let b = ''; for await (const c of req) b += c; if (b) gcal.push({ gcal_id: 'g' + gid++, local: '', ...JSON.parse(b) }); res.writeHead(200); return res.end(JSON.stringify(gcal)); }
  if (url.pathname === '/mock/legacy') { legacy = url.searchParams.get('on') === '1'; res.writeHead(200); return res.end('legacy=' + legacy); }
  if (url.pathname === "/mock/strava") {
    const st = url.searchParams.get("state");
    strava = st === "off" ? { connected: false } : { connected: true, athlete: "Atleta Teste", importing: st === "importing", lastPull: Date.now(), error: st === "error" ? "O Strava não aceitou mais a autorização. Use o menu Conectar Strava de novo." : "" };
    res.writeHead(200); return res.end(JSON.stringify(strava));
  }
  if (url.pathname === "/mock/strava-add") {
    const sid = String(Math.floor(Math.random() * 1e10));
    const km = Number(url.searchParams.get("km") || 5);
    sheet.Corridas.set("strava-" + sid, { id: "strava-" + sid, data: url.searchParams.get("data"), distancia_km: km, duracao_seg: Math.round(km * 330), fc_media: 152, elevacao_m: 35, observacao: "", nome: url.searchParams.get("nome") || "Corrida matinal", origem: "strava", strava_id: sid, excluido: "", _sync: Date.now() });
    res.writeHead(200); return res.end("ok " + sid);
  }
  if (url.pathname === '/mock/sheet') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(Object.fromEntries(Object.entries(sheet).map(([k, m]) => [k, [...m.values()]])))); }
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, '');
  if (!p || p.endsWith('/') || p.endsWith('\\')) p += 'index.html';
  try {
    const data = await readFile(join(root, p));
    res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(port, () => console.log(`http://localhost:${port}`));
