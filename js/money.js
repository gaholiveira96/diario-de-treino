// Finanças, só as contas (sem tela): saldos, faturas, parcelas, fixas, projeção e categorias.
// Valores em reais, sempre positivos; o tipo diz se entra ou sai. Somas são arredondadas em centavos.
import * as db from './db.js';
import { uid, todayStr, addDays, daysBetween, lsGet } from './util.js';

export const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
const sum = (l, f = x => x.valor) => r2(l.reduce((a, x) => a + (f(x) || 0), 0));
/** "1.234,56", "1234.56", "38,5", "R$ 40" → número positivo ou negativo; null se não der. */
export function parseMoney(s) {
  s = String(s ?? '').replace(/\u2212/g, '-');
  let t = s.replace(/[^\d.,-]/g, ''); if (!/\d/.test(t)) return null;
  const neg = t.startsWith('-') || /^\s*\(.*\)\s*$/.test(String(s)); t = t.replace(/-/g, '');
  const c = t.lastIndexOf(','), p = t.lastIndexOf('.');
  if (c > p) t = t.replace(/\./g, '').replace(',', '.');                       // 1.234,56
  else if (p > c && c >= 0) t = t.replace(/,/g, '');                            // 1,234.56
  else if (p >= 0 && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');   // 1.234 = mil duzentos e trinta e quatro
  const n = Number(t); return Number.isFinite(n) ? r2(neg ? -n : n) : null;
}
export const hidden = () => !!lsGet('cfg', {}).ocultar;
export function brl(v, { cents = true, force = false } = {}) {
  if (hidden() && !force) return 'R$ •••';
  return `${v < 0 ? '−' : ''}R$ ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`;
}

/* ---------- meses ---------- */
export const ymOf = d => d.slice(0, 7);
export function ymAdd(ym, n) { const [y, m] = ym.split('-').map(Number), t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; }
const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
/** Dia do mês, limitado ao último: dia 31 em fevereiro vira 28. */
export const dateIn = (ym, dia) => `${ym}-${String(Math.min(Math.max(1, dia || 1), lastDay(ym))).padStart(2, '0')}`;
export const ymEnd = ym => dateIn(ym, 31);

/* ---------- categorias ---------- */
const CATS = { despesa: ['Moradia', 'Mercado', 'Restaurantes', 'Transporte', 'Saúde', 'Lazer', 'Assinaturas', 'Compras', 'Educação', 'Cuidados pessoais', 'Presentes', 'Impostos e taxas', 'Outros'], receita: ['Salário', 'Extra', 'Rendimentos', 'Reembolso', 'Outras receitas'] };
export const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const slug = s => norm(s).replace(/ /g, '-');
export function categories(tipo) {
  const map = new Map(Object.entries(CATS).flatMap(([t, l]) => l.map((nome, i) => { const id = `${t[0]}-${slug(nome)}`; return [id, { id, nome, tipo: t, ordem: i, padrao: true }]; })));
  db.all('Categorias').forEach(c => map.set(c.id, { ...map.get(c.id), ...c }));
  return [...map.values()].filter(c => (!tipo || c.tipo === tipo) && c.arquivada !== 'sim').sort((a, b) => (a.ordem ?? 99) - (b.ordem ?? 99) || a.nome.localeCompare(b.nome));
}
export function category(id) { return categories().find(c => c.id === id) || (db.getRaw('Categorias', id)?.nome ? db.getRaw('Categorias', id) : null); }
const WORDS = {
  'd-mercado': 'mercado supermerc carrefour assai atacad pao de acucar hortifruti sacolao acougue padaria extra hiper zaffari',
  'd-restaurantes': 'ifood restaurante lanchonete burger pizza mcdonald cafe bar rappi sushi churrasc delivery outback subway',
  'd-transporte': 'uber 99app 99 pop posto combustivel shell ipiranga estaciona pedagio sem parar metro onibus cabify gasolina',
  'd-saude': 'farmacia drogaria droga raia drogasil pague menos hospital clinica laboratorio unimed medico dentista academia smart fit',
  'd-assinaturas': 'netflix spotify disney amazon prime hbo youtube icloud google one apple com assinatura globoplay chatgpt',
  'd-moradia': 'aluguel condominio enel sabesp energia luz agua gas comgas internet vivo claro tim copel cemig iptu',
  'd-lazer': 'cinema ingresso steam playstation teatro show ticket viagem hotel airbnb decolar latam gol azul',
  'd-compras': 'amazon mercado livre mercadolivre shopee magalu magazine shein americanas renner zara riachuelo casas bahia',
  'd-educacao': 'curso faculdade escola udemy alura livraria', 'd-impostos-e-taxas': 'iof tarifa juros anuidade imposto darf multa taxa',
  'r-salario': 'salario folha provento pagamento salario', 'r-rendimentos': 'rendimento juros sobre capital dividendo resgate', 'r-reembolso': 'reembolso estorno',
};
/** Categoria provável: primeiro como você classificou da última vez, depois por palavras conhecidas. */
export function guessCategory(desc, tipo) {
  const n = norm(desc); if (n.length < 2) return '';
  const passadas = db.all('Lancamentos').filter(l => l.tipo === tipo && l.categoria).sort((a, b) => b.data.localeCompare(a.data));
  const limpa = s => norm(s).replace(/\b\d+\b/g, '').replace(/\s+/g, ' ').trim(), alvo = limpa(desc);
  const igual = passadas.find(l => norm(l.descricao) === n) || (alvo.length > 3 && passadas.find(l => limpa(l.descricao) === alvo));
  if (igual) return igual.categoria;
  const pref = tipo === 'receita' ? 'r-' : 'd-';
  let melhor = '', tam = 0;
  // entre várias palavras que batem, vale a mais específica ("mercado livre" vence "mercado")
  for (const [id, w] of Object.entries(WORDS)) {
    if (!id.startsWith(pref)) continue;
    const ws = w.split(' '); const cand = [...ws, ...ws.slice(1).map((x, i) => `${ws[i]} ${x}`)];
    for (const k of cand) if (k.length > 2 && k.length > tam && new RegExp(`(^| )${k}`).test(n)) { melhor = id; tam = k.length; }
  }
  return melhor;
}

/* ---------- contas ---------- */
export const ACC = { conta: 'Conta corrente', carteira: 'Dinheiro', reserva: 'Reserva ou investimento', cartao: 'Cartão de crédito' };
export const accounts = () => db.all('Contas').filter(c => c.arquivada !== 'sim').sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
export const account = id => db.getRaw('Contas', id);
export const isCard = c => c?.tipo === 'cartao';
const cardIds = () => new Set(db.all('Contas').filter(isCard).map(c => c.id));

/** Efeito de um lançamento no saldo da conta (0 para cartão e para o que ainda não foi pago). */
function effect(l, id) {
  if (!l.pago_em) return 0;
  if (l.tipo === 'transf') return (l.destino_id === id ? l.valor : 0) - (l.conta_id === id ? l.valor : 0);
  return l.conta_id !== id ? 0 : l.tipo === 'receita' ? l.valor : -l.valor;
}
/** O saldo informado vale para uma data: só conta o que veio depois. No próprio dia, o que veio do extrato já está nele. */
const counts = (l, c) => l.pago_em > (c.saldo_em || '') || (l.pago_em === c.saldo_em && l.origem !== 'extrato');
export function balance(c) { return r2((c.saldo_inicial || 0) + db.all('Lancamentos').reduce((a, l) => a + (counts(l, c) ? effect(l, c.id) : 0), 0)); }
/** Acerta o saldo para o valor real de hoje, sem contar duas vezes o que já foi lançado hoje. */
export function setBalance(c, valor, data = todayStr()) {
  const novo = { ...c, saldo_em: data }, hoje = db.all('Lancamentos').reduce((a, l) => a + (counts(l, novo) ? effect(l, c.id) : 0), 0);
  return db.put('Contas', { id: c.id, saldo_em: data, saldo_inicial: r2(valor - hoje) });
}
export const available = () => r2(accounts().filter(c => c.tipo === 'conta' || c.tipo === 'carteira').reduce((a, c) => a + balance(c), 0));
export const reserve = () => r2(accounts().filter(c => c.tipo === 'reserva').reduce((a, c) => a + balance(c), 0));

/* ---------- fixas: contas que se repetem todo mês, calculadas na hora ---------- */
export const fixedId = (f, ym) => `${f.id}_${ym}`;
/** Ocorrências do mês que ainda não viraram lançamento de verdade. */
export function virtuals(ym) {
  return db.all('Fixas').filter(f => ymOf(f.inicio) <= ym && (!f.fim || ymOf(f.fim) >= ym) && !db.getRaw('Lancamentos', fixedId(f, ym)))
    .map(f => ({ id: fixedId(f, ym), virtual: true, fixa_id: f.id, data: dateIn(ym, f.dia), descricao: f.descricao, valor: f.valor, tipo: f.tipo, categoria: f.categoria, conta_id: f.conta_id, pago_em: '', estimado: f.variavel === 'sim' }));
}
const virtualsUntil = date => { const l = db.all('Fixas'); if (!l.length) return []; const out = []; let ym = l.map(f => ymOf(f.inicio)).sort()[0]; for (let i = 0; ym <= ymOf(date) && i < 240; i++, ym = ymAdd(ym, 1)) out.push(...virtuals(ym)); return out; };
/** Transforma a ocorrência em lançamento, para pagar, editar ou pular. */
export function materialize(v, extra = {}) { const { virtual, estimado, ...row } = v; return db.put('Lancamentos', { ...row, origem: 'fixa', ...extra }); }
export const findTx = id => { const l = db.get('Lancamentos', id); if (l) return l; const i = id.lastIndexOf('_'); return i > 0 ? virtuals(id.slice(i + 1)).find(v => v.id === id) || null : null; };

/** Tudo do mês, pela data da compra ou do vencimento. */
export function monthTx(ym) { return [...db.all('Lancamentos').filter(l => ymOf(l.data) === ym), ...virtuals(ym)].sort((a, b) => b.data.localeCompare(a.data) || (b.atualizado_em || '').localeCompare(a.atualizado_em || '')); }

/* ---------- cartão ---------- */
/** Mês de vencimento da fatura em que uma compra cai. No dia do fechamento já vai para a próxima. */
export function invoiceOf(card, data) {
  const ym = ymOf(data), fecha = Number(dateIn(ym, card.fecha).slice(8)), fechaYm = Number(data.slice(8)) >= fecha ? ymAdd(ym, 1) : ym;
  return card.vence > card.fecha ? fechaYm : ymAdd(fechaYm, 1);
}
export const invoiceDue = (card, key) => dateIn(key, card.vence);
export const invoiceClose = (card, key) => dateIn(card.vence > card.fecha ? key : ymAdd(key, -1), card.fecha);
const keyOf = (l, card) => l.fatura || invoiceOf(card, l.data);
export function invoice(card, key) {
  const itens = [...db.all('Lancamentos').filter(l => l.conta_id === card.id && l.tipo !== 'transf' && keyOf(l, card) === key),
    ...[-2, -1, 0].flatMap(n => virtuals(ymAdd(key, n))).filter(v => v.conta_id === card.id && keyOf(v, card) === key)].sort((a, b) => b.data.localeCompare(a.data));
  const total = sum(itens, l => (l.tipo === 'receita' ? -l.valor : l.valor)), pago = sum(db.all('Lancamentos').filter(l => l.tipo === 'transf' && l.destino_id === card.id && l.fatura === key));
  const vence = invoiceDue(card, key), fecha = invoiceClose(card, key);
  return { card, key, itens, total, pago, aberto: r2(Math.max(0, total - pago)), vence, fecha, fechada: todayStr() >= fecha };
}
/** Fatura que está recebendo compras agora. */
export const currentInvoice = card => invoice(card, invoiceOf(card, todayStr()));
/** Quanto do limite está ocupado: o que já foi comprado, com as parcelas futuras, mas sem assinaturas que ainda vão ser cobradas. */
export function usedLimit(card) {
  const k = invoiceOf(card, todayStr()), hoje = todayStr(); let t = 0;
  for (let n = -1; n <= 60; n++) {
    const f = invoice(card, ymAdd(k, n)); if (f.vence < (card.saldo_em || '')) continue;
    t += Math.max(0, sum(f.itens.filter(l => !l.virtual || l.data <= hoje), l => (l.tipo === 'receita' ? -l.valor : l.valor)) - f.pago);
  }
  return r2(t);
}
/** Faturas em aberto até a data. As que venceram antes de o cartão ser cadastrado contam como pagas. */
function openInvoices(date) {
  return accounts().filter(isCard).flatMap(c => {
    const out = []; let k = ymOf(c.saldo_em || todayStr());
    for (let i = 0; k <= ymOf(date) && i < 240; i++, k = ymAdd(k, 1)) { const f = invoice(c, k); if (f.aberto > 0 && f.vence <= date && f.vence >= (c.saldo_em || '')) out.push(f); }
    return out;
  });
}

/* ---------- a pagar, a receber e o que sobra ---------- */
const pending = (tipo, date) => { const cards = cardIds(); return [...db.all('Lancamentos').filter(l => l.tipo === tipo && !l.pago_em && l.data <= date), ...virtualsUntil(date).filter(v => v.tipo === tipo && v.data <= date)].filter(l => !cards.has(l.conta_id)); };
export function payables(date) {
  return [...pending('despesa', date).map(l => ({ data: l.data, nome: l.descricao, valor: l.valor, tx: l })),
    ...openInvoices(date).map(f => ({ data: f.vence, nome: `Fatura ${f.card.nome}`, valor: f.aberto, fatura: f }))].sort((a, b) => a.data.localeCompare(b.data));
}
export const receivables = date => pending('receita', date).map(l => ({ data: l.data, nome: l.descricao, valor: l.valor, tx: l })).sort((a, b) => a.data.localeCompare(b.data));
export function free() {
  const hoje = todayStr(), fim = ymEnd(ymOf(hoje)), saldo = available(), entra = sum(receivables(fim)), sai = sum(payables(fim)), livre = r2(saldo + entra - sai), dias = daysBetween(hoje, fim) + 1;
  return { saldo, entra, sai, livre, dias, porDia: Math.max(0, Math.floor(livre / dias)), fim };
}
/** Saldo no fim de cada mês com o que já está lançado: fixas, parcelas, faturas e contas em aberto. */
export function projection(n = 6) {
  const s = available(), ini = ymOf(todayStr());
  return Array.from({ length: n }, (_, i) => { const ym = ymAdd(ini, i), d = ymEnd(ym); return { ym, saldo: r2(s + sum(receivables(d)) - sum(payables(d))) }; });
}
/** Entrou, saiu e para onde foi. Estorno no cartão desconta do gasto. */
export function monthSummary(ym) {
  const cards = cardIds(), tx = monthTx(ym).filter(l => l.tipo !== 'transf'), cat = new Map(); let entrou = 0, saiu = 0;
  tx.forEach(l => {
    const estorno = l.tipo === 'receita' && cards.has(l.conta_id);
    if (l.tipo === 'receita' && !estorno) { entrou += l.valor; return; }
    const v = estorno ? -l.valor : l.valor, k = l.categoria && l.categoria.startsWith('r-') ? 'd-outros' : l.categoria || 'd-outros'; saiu += v; cat.set(k, (cat.get(k) || 0) + v);
  });
  return { entrou: r2(entrou), saiu: r2(saiu), cats: [...cat].map(([id, v]) => ({ id, nome: category(id)?.nome || 'Outros', limite: category(id)?.limite || 0, valor: r2(v) })).filter(c => c.valor).sort((a, b) => b.valor - a.valor) };
}

/* ---------- gravar ---------- */
/** Divide em parcelas sem perder centavo: a diferença vai na primeira. */
export function split(total, n) { const p = Math.floor(total * 100 / n) / 100; return Array.from({ length: n }, (_, i) => (i ? p : r2(total - p * (n - 1)))); }
export function addTx({ valor, parcelas = 1, ...t }) {
  const card = account(t.conta_id), cartao = isCard(card), n = Math.max(1, parcelas), grupo = n > 1 ? uid() : '', k0 = cartao ? invoiceOf(card, t.data) : '';
  return split(valor, n).map((v, i) => db.put('Lancamentos', {
    id: uid(), ...t, valor: v, data: i ? dateIn(ymAdd(ymOf(t.data), i), Number(t.data.slice(8))) : t.data,
    parcela: n > 1 ? i + 1 : null, parcelas: n > 1 ? n : null, grupo_id: grupo, fatura: cartao ? ymAdd(k0, i) : '',
    pago_em: cartao || i ? '' : t.pago_em || '',
  }, { silent: i < n - 1 }));
}
export function payTx(id, data = todayStr(), valor) {
  const l = findTx(id); if (!l) return;
  const x = { pago_em: data, ...(valor ? { valor } : {}) };
  return l.virtual ? materialize(l, x) : db.put('Lancamentos', { id, ...x });
}
export function payInvoice(f, conta_id, data = todayStr(), valor = f.aberto) {
  return db.put('Lancamentos', { id: uid(), data, descricao: `Fatura ${f.card.nome}`, valor, tipo: 'transf', categoria: '', conta_id, destino_id: f.card.id, fatura: f.key, pago_em: data });
}
/** Muda uma fixa daqui para frente, sem reescrever os meses passados. */
export function updateFixed(f, novo) {
  const agora = ymOf(todayStr()), de = db.getRaw('Lancamentos', fixedId(f, agora)) ? ymAdd(agora, 1) : agora;
  if (ymOf(f.inicio) >= de) return db.put('Fixas', { ...f, ...novo });
  db.put('Fixas', { id: f.id, fim: ymEnd(ymAdd(de, -1)) }, { silent: true });
  return db.put('Fixas', { ...f, ...novo, id: uid(), inicio: dateIn(de, novo.dia ?? f.dia), fim: novo.fim || f.fim || '' });
}
