// Lê extratos OFX e CSV. Sem banco de dados e sem tela, para poder ser testado sozinho.
import { parseMoney, r2, norm } from './money.js';

/** Bancos brasileiros ainda exportam em Windows-1252. */
export function decode(buf) {
  const b = new Uint8Array(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\uFEFF/, ''); } catch { return new TextDecoder('windows-1252').decode(b); }
}
const ent = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/\s+/g, ' ').trim();
const iso = s => /^\d{8}/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : '';
function parseDate(s) {
  s = String(s).trim(); let m;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(s))) { const d = +m[1], mo = +m[2]; return d <= 31 && mo <= 12 && d && mo ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : ''; }
  return '';
}

export function parseOFX(text) {
  const tag = (b, t) => ent((new RegExp(`<${t}>([^<\\r\\n]*)`, 'i').exec(b) || [])[1] || '');
  const itens = text.split(/<STMTTRN>/i).slice(1).map(p => p.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0]).map(b => {
    const nome = tag(b, 'NAME'), memo = tag(b, 'MEMO');
    return { data: iso(tag(b, 'DTPOSTED')), valor: parseMoney(tag(b, 'TRNAMT')), descricao: nome && memo && !norm(memo).includes(norm(nome)) ? `${nome} ${memo}` : memo || nome || 'Sem descrição', ref: tag(b, 'FITID') };
  }).filter(x => x.data && x.valor);
  const l = (/<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>)/i.exec(text) || [])[1] || '';
  const saldo = l ? { valor: parseMoney(tag(l, 'BALAMT')), data: iso(tag(l, 'DTASOF')) } : null;
  return { itens, saldo: saldo?.data && saldo.valor !== null ? saldo : null, cartao: /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(text) };
}

function splitCSV(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (c === sep && !q) { out.push(cur); cur = ''; } else cur += c; }
  out.push(cur); return out.map(s => s.trim());
}
export function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const sep = [';', '\t', ','].map(s => [s, lines.slice(0, 15).reduce((a, l) => a + splitCSV(l, s).length - 1, 0)]).sort((a, b) => b[1] - a[1])[0]?.[0] || ',';
  const rows = lines.map(l => splitCSV(l, sep)), find = (h, re) => h.findIndex(x => re.test(norm(x)));
  let hi = rows.findIndex(r => find(r, /^(data|date|dt)\b/) >= 0 && find(r, /valor|amount|quantia|debito|credito|entrada|saida/) >= 0), cD, cV, cT, cId = -1, cE = -1, cS = -1, ingles = false;
  if (hi >= 0) {
    const h = rows[hi]; cD = find(h, /^(data|date|dt)\b/); cId = find(h, /identificador|^id$|fitid|codigo/);
    cE = find(h, /^(credito|entrada)/); cS = find(h, /^(debito|saida)/); cV = find(h, /^(valor|amount|quantia)/);
    cT = find(h, /descri|title|historico|lancamento|estabelecimento|detalhe|memo/); ingles = norm(h[cV]) === 'amount';
  } else { // sem cabeçalho: descobre pelas colunas da primeira linha que tem data
    const r = rows.find(x => x.some(parseDate)); if (!r) return { itens: [], saldo: null, cartao: false };
    cD = r.findIndex(parseDate); cV = r.findLastIndex((x, i) => i !== cD && /\d[.,]\d{2}$/.test(x) && parseMoney(x) !== null); cT = r.findIndex((x, i) => i !== cD && i !== cV && /[a-z]{3}/i.test(x));
  }
  const itens = rows.slice(hi + 1).map(r => {
    const v = cV >= 0 ? parseMoney(r[cV]) : r2(Math.abs(parseMoney(r[cE]) || 0) - Math.abs(parseMoney(r[cS]) || 0));
    return { data: parseDate(r[cD] || ''), valor: v, descricao: (r[cT] || 'Sem descrição').replace(/\s+/g, ' '), ref: cId >= 0 ? r[cId] || '' : '' };
  }).filter(x => x.data && x.valor && !/^saldo\b/.test(norm(x.descricao)));
  // fatura de cartão em CSV ("date,title,amount") traz compra como número positivo
  return { itens: ingles ? itens.map(x => ({ ...x, valor: -x.valor })) : itens, saldo: null, cartao: ingles };
}

/** Dá a cada linha uma identidade estável, para importar o mesmo período duas vezes sem duplicar. */
export function withKeys(itens) {
  const n = new Map();
  return itens.map(x => { const base = x.ref || `${x.data}|${x.valor}|${norm(x.descricao)}`, k = n.get(base) || 0; n.set(base, k + 1); return { ...x, chave: k ? `${base}#${k}` : base }; });
}
export function parseStatement(name, buf) {
  const text = decode(buf), r = /<OFX>|OFXHEADER/i.test(text) ? parseOFX(text) : parseCSV(text);
  return { ...r, itens: withKeys(r.itens) };
}
