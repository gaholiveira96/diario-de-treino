// Finanças: resumo do mês, lançamentos, contas e cartões, fixas, categorias e importação de extrato.
import * as db from './db.js';
import * as M from './money.js';
import { parseStatement } from './extrato.js';
import { hasPin, setPin } from './lock.js';
import { esc, $, $$, uid, todayStr, addDays, daysBetween, fmtDate, lsGet, lsSet, ic, MONTHS, debounce } from './util.js';
import { toast, modal, confirmBox, choose, hbars, lineChart, haptic } from './ui.js';
import { when } from './life.js';

const { brl } = M;
const money = v => (v === null || v === undefined || v === '' ? '' : Number(v).toFixed(2).replace('.', ','));
const mName = ym => `${MONTHS[Number(ym.slice(5)) - 1]}${ym.slice(0, 4) !== todayStr().slice(0, 4) ? ' ' + ym.slice(0, 4) : ''}`;
const cap = s => s[0].toUpperCase() + s.slice(1);
const field = (l, h) => `<label>${l}${h}</label>`;
const opts = (l, v, vazio) => (vazio !== undefined ? `<option value="">${vazio}</option>` : '') + l.map(x => `<option value="${x.id}" ${x.id === v ? 'selected' : ''}>${esc(x.nome)}</option>`).join('');
const btn = (act, icon, label, cls = 'primary big') => `<button class="btn ${cls} block" data-act="${act}">${ic(icon, 'sm')} ${label}</button>`;
let ym = '', filtro = {};

/* ================= folhas ================= */

/** Gasto, receita ou transferência. `t` pode ser um lançamento existente ou só valores iniciais. */
export async function txSheet(t = {}) {
  const contas = M.accounts();
  if (!contas.length) { toast('Primeiro, cadastre uma conta'); return accountSheet(); }
  const edit = !!t.id, ult = lsGet('finUlt', {});
  let tipo = t.tipo || 'despesa', cat = t.categoria || '', tocou = !!t.categoria;
  const guess = () => { if (!tocou) cat = M.guessCategory($('#t-desc', dlg).value, tipo); };
  let dlg;
  const paint = () => {
    const conta = M.account($('#t-conta', dlg).value), card = M.isCard(conta), tr = tipo === 'transf';
    $$('[data-tipo]', dlg).forEach(b => b.classList.toggle('on', b.dataset.tipo === tipo));
    const cats = tr ? [] : M.categories(tipo === 'receita' && card ? 'despesa' : tipo);
    // a escolhida sempre à vista, no começo da fila
    cats.sort((a, b) => (b.id === cat) - (a.id === cat));
    $('#t-cats', dlg).innerHTML = cats.map(c => `<button type="button" class="chip ${c.id === cat ? 'on' : ''}" data-cat="${c.id}">${esc(c.nome)}</button>`).join('');
    $('#t-dest', dlg).hidden = !tr; $('#t-cats', dlg).hidden = tr;
    $('#t-lc', dlg).textContent = tr ? 'Sai de' : tipo === 'receita' && !card ? 'Entra em' : 'Pago com';
    $('#t-pagoL', dlg).hidden = card || tr; $('#t-pagoT', dlg).textContent = tipo === 'receita' ? 'Já recebi' : 'Já paguei';
    $('#t-mais', dlg).hidden = edit || tr || (tipo === 'receita' && card);
    $('#t-rep', dlg).querySelector('option[value="p"]').disabled = tipo === 'receita';
    const rep = $('#t-rep', dlg).value, n = Number($('#t-n', dlg).value) || 2, v = M.parseMoney($('#t-valor', dlg).value) || 0;
    $('#t-nL', dlg).hidden = rep !== 'p';
    const f = card && !tr ? M.invoice(conta, t.fatura || M.invoiceOf(conta, $('#t-data', dlg).value || todayStr())) : null;
    $('#t-info', dlg).textContent = [rep === 'p' && v ? `${n}x de ${brl(M.split(v, n)[1], { force: true })}` : '', rep === 'f' ? 'Entra sozinha todo mês, no mesmo dia' : '', f ? `Cai na fatura que vence em ${fmtDate(f.vence, false)}` : ''].filter(Boolean).join('. ');
  };
  const r = await modal({
    title: edit ? (t.parcelas ? `Parcela ${t.parcela} de ${t.parcelas}` : 'Editar') : 'Novo lançamento',
    body: `<div class="seg">${[['despesa', 'Gasto'], ['receita', 'Entrada'], ['transf', 'Transferência']].map(([k, l]) => `<button type="button" data-tipo="${k}">${l}</button>`).join('')}</div>
      <label>Valor<input id="t-valor" class="big-input" inputmode="decimal" value="${money(t.valor)}" placeholder="0,00"></label>
      <label>Descrição<input id="t-desc" value="${esc(t.descricao || '')}" placeholder="Ex.: Mercado da semana" autocomplete="off"></label>
      <div class="chips scroll-x" id="t-cats"></div>
      <div class="grid2"><label><span id="t-lc"></span><select id="t-conta">${opts(contas, t.conta_id || ult[tipo] || contas[0].id)}</select></label>${field('Data', `<input type="date" id="t-data" value="${t.data || todayStr()}">`)}</div>
      <label id="t-dest" hidden>Vai para<select id="t-destino">${opts(contas.filter(c => !M.isCard(c) || c.id === t.destino_id), t.destino_id, 'Fora das minhas contas')}</select></label>
      <label class="check" id="t-pagoL"><input type="checkbox" id="t-pago" ${edit ? (t.pago_em ? 'checked' : '') : (t.data || '') > todayStr() ? '' : 'checked'}><span id="t-pagoT"></span></label>
      <div class="grid2" id="t-mais">${field('Repetição', `<select id="t-rep"><option value="">Só esta vez</option><option value="p">Parcelado</option><option value="f">Todo mês</option></select>`)}<label id="t-nL" hidden>Parcelas<input id="t-n" type="number" inputmode="numeric" min="2" max="60" value="2"></label></div>
      <p class="small muted" id="t-info" role="status"></p>
      ${edit ? `<button class="btn danger block" id="t-x">${ic('trash', 'sm')} ${t.fixa_id ? 'Não vai ter neste mês' : 'Excluir'}</button>` : ''}`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => ({ valor: M.parseMoney($('#t-valor', d).value), descricao: $('#t-desc', d).value.trim(), conta_id: $('#t-conta', d).value, destino_id: tipo === 'transf' ? $('#t-destino', d).value : '', data: $('#t-data', d).value || todayStr(), pago: $('#t-pago', d).checked, rep: $('#t-rep', d).value, n: Number($('#t-n', d).value) || 2, tipo, categoria: tipo === 'transf' ? '' : cat }) }],
    onMount: (d, close) => {
      dlg = d; paint(); if (!edit) setTimeout(() => $('#t-valor', d).focus(), 80);
      d.addEventListener('click', e => {
        const tp = e.target.closest('[data-tipo]')?.dataset.tipo, c = e.target.closest('[data-cat]')?.dataset.cat;
        if (tp) { tipo = tp; cat = ''; tocou = false; guess(); paint(); }
        if (c) { cat = c; tocou = true; $$('[data-cat]', d).forEach(x => x.classList.toggle('on', x.dataset.cat === c)); }
      });
      d.addEventListener('input', e => {
        if (e.target.id === 't-data' && !edit) $('#t-pago', d).checked = e.target.value <= todayStr(); // conta futura nasce em aberto
        if (e.target.id === 't-desc') guess();
        if (e.target.closest('#t-cats')) return; paint(); if (e.target.id === 't-desc') $('#t-cats', d).scrollLeft = 0;
      });
      $('#t-x', d)?.addEventListener('click', () => close('__del'));
    },
  });
  if (!r) return;
  if (r === '__del') return delTx(t);
  if (!r.valor || r.valor < 0) { toast('Informe o valor'); return txSheet({ ...t, ...r, valor: Math.abs(r.valor || 0) || '' }); }
  if (r.tipo === 'transf' && r.conta_id === r.destino_id) { toast('Escolha contas diferentes'); return txSheet({ ...t, ...r }); }
  const conta = M.account(r.conta_id), card = M.isCard(conta), { pago, rep, n, ...row } = r;
  row.descricao ||= row.tipo === 'transf' ? 'Transferência' : M.category(row.categoria)?.nome || (row.tipo === 'receita' ? 'Entrada' : 'Gasto');
  lsSet('finUlt', { ...ult, [row.tipo]: row.conta_id });
  if (edit) {
    const mudouFatura = card && (t.conta_id !== row.conta_id || t.data !== row.data);
    const x = { ...row, pago_em: card && row.tipo !== 'transf' ? '' : row.tipo === 'transf' || pago ? (t.pago_em && t.data === row.data ? t.pago_em : row.data > todayStr() ? todayStr() : row.data) : '', ...(mudouFatura ? { fatura: M.invoiceOf(conta, row.data) } : card ? {} : t.tipo === 'transf' ? {} : { fatura: '' }) };
    t.virtual ? M.materialize(t, x) : db.put('Lancamentos', { id: t.id, ...x });
    toast('Alterado');
  } else if (rep === 'f') {
    const f = db.put('Fixas', { id: uid(), descricao: row.descricao, valor: row.valor, tipo: row.tipo, categoria: row.categoria, conta_id: row.conta_id, dia: Number(row.data.slice(8)), inicio: row.data, fim: '', variavel: '' });
    if (pago && !card) M.payTx(M.fixedId(f, M.ymOf(row.data)), row.data);
    toast('Conta fixa criada');
  } else {
    M.addTx({ ...row, parcelas: rep === 'p' ? Math.min(60, Math.max(2, n)) : 1, pago_em: row.tipo === 'transf' || pago ? (row.data > todayStr() ? todayStr() : row.data) : '', origem: 'app' });
    toast(rep === 'p' ? `${n} parcelas lançadas` : 'Lançado'); haptic();
  }
}
async function delTx(t) {
  if (t.fixa_id) { const { virtual, estimado, ...row } = t; if (t.virtual) db.put('Lancamentos', { ...row, origem: 'fixa' }, { silent: true }); db.remove('Lancamentos', t.id); return toast('Tirada só deste mês'); }
  const resto = t.grupo_id ? db.all('Lancamentos').filter(l => l.grupo_id === t.grupo_id && l.parcela >= t.parcela) : [];
  if (resto.length > 1) {
    const p = await choose('Excluir parcelas', [{ label: 'Só esta', value: 'u' }, { label: `Esta e as próximas (${resto.length})`, value: 't', cls: 'danger' }]); if (!p) return;
    (p === 't' ? resto : [t]).forEach(l => db.remove('Lancamentos', l.id));
  } else if (await confirmBox(`Excluir "${t.descricao}"?`, 'Excluir', true)) db.remove('Lancamentos', t.id); else return;
  toast('Excluído');
}

export async function accountSheet(c = {}) {
  let tipo = c.tipo || 'conta';
  const v = await modal({
    title: c.id ? 'Editar conta' : 'Nova conta',
    body: `${c.id ? '' : `<div class="choice-list compact">${Object.entries(M.ACC).map(([k, l]) => `<button type="button" class="chip ${k === tipo ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>`}
      ${field('Nome', `<input id="a-nome" value="${esc(c.nome || '')}" placeholder="Ex.: Nubank">`)}
      <div id="a-saldo" ${tipo === 'cartao' || c.id ? 'hidden' : ''}>${field('Saldo de agora', '<input id="a-valor" class="big-input" inputmode="decimal" placeholder="0,00">')}</div>
      <div id="a-card" class="stack" ${tipo === 'cartao' ? '' : 'hidden'}><div class="grid2">${field('Fecha no dia', `<input id="a-fecha" type="number" inputmode="numeric" min="1" max="31" value="${c.fecha || ''}" placeholder="25">`)}${field('Vence no dia', `<input id="a-vence" type="number" inputmode="numeric" min="1" max="31" value="${c.vence || ''}" placeholder="5">`)}</div>
        ${field('Limite', `<input id="a-limite" inputmode="decimal" value="${money(c.limite)}" placeholder="opcional">`)}</div>
      ${c.id ? `<button class="btn danger block" id="a-x">${ic('trash', 'sm')} Encerrar conta</button>` : ''}`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => ({ nome: $('#a-nome', d).value.trim(), valor: M.parseMoney($('#a-valor', d).value), fecha: +$('#a-fecha', d).value, vence: +$('#a-vence', d).value, limite: M.parseMoney($('#a-limite', d).value) }) }],
    onMount: (d, close) => {
      $$('[data-k]', d).forEach(b => { b.onclick = () => { tipo = b.dataset.k; $$('[data-k]', d).forEach(x => x.classList.toggle('on', x === b)); $('#a-card', d).hidden = tipo !== 'cartao'; $('#a-saldo', d).hidden = tipo === 'cartao'; }; });
      $('#a-x', d)?.addEventListener('click', () => close('__del'));
    },
  });
  if (!v) return;
  if (v === '__del') { if (await confirmBox(`Encerrar "${c.nome}"? Os lançamentos continuam no histórico.`, 'Encerrar', true)) { db.put('Contas', { id: c.id, arquivada: 'sim' }); return '__del'; } return; }
  const dia = n => n >= 1 && n <= 31;
  const erro = !v.nome ? 'Dê um nome à conta' : tipo === 'cartao' && (!dia(v.fecha) || !dia(v.vence)) ? 'Informe os dias de fechamento e vencimento' : tipo === 'cartao' && v.fecha === v.vence ? 'Fechamento e vencimento são dias diferentes' : '';
  if (erro) { toast(erro); return accountSheet({ ...c, tipo, nome: v.nome, fecha: v.fecha || '', vence: v.vence || '', limite: v.limite }); }
  const row = { id: c.id || uid(), nome: v.nome, tipo, ordem: c.ordem ?? Date.now(), ...(tipo === 'cartao' ? { fecha: v.fecha, vence: v.vence, limite: v.limite } : {}), ...(c.id ? {} : { saldo_inicial: 0, saldo_em: todayStr() }) };
  const nova = db.put('Contas', row); if (!c.id && tipo !== 'cartao') M.setBalance(nova, v.valor || 0);
  toast(c.id ? 'Conta alterada' : 'Conta criada'); return nova;
}
async function balanceSheet(c) {
  const v = await modal({ title: `Saldo de ${c.nome}`, body: `<p class="small muted">Olhe no aplicativo do banco e coloque o valor de agora. O Eixo se acerta a partir dele.</p>${field('Saldo no banco', `<input id="b-v" class="big-input" inputmode="decimal" value="${money(M.balance(c))}">`)}`, actions: [{ label: 'Cancelar', value: null }, { label: 'Acertar', cls: 'primary', value: d => M.parseMoney($('#b-v', d).value) }] });
  if (v !== null && v !== undefined) { M.setBalance(c, v); toast('Saldo acertado'); }
}
async function payInvoiceSheet(f) {
  const contas = M.accounts().filter(c => c.tipo === 'conta' || c.tipo === 'carteira');
  if (!contas.length) return toast('Cadastre a conta de onde sai o pagamento');
  const v = await modal({ title: `Pagar fatura ${f.card.nome}`, body: `${field('Valor', `<input id="p-v" class="big-input" inputmode="decimal" value="${money(f.aberto)}">`)}<div class="grid2">${field('Sai de', `<select id="p-c">${opts(contas, lsGet('finUlt', {}).fatura)}</select>`)}${field('Data', `<input type="date" id="p-d" value="${todayStr()}" max="${todayStr()}">`)}</div>`, actions: [{ label: 'Cancelar', value: null }, { label: 'Paguei', cls: 'primary', value: d => [M.parseMoney($('#p-v', d).value), $('#p-c', d).value, $('#p-d', d).value] }] });
  if (!v || !(v[0] > 0)) return;
  lsSet('finUlt', { ...lsGet('finUlt', {}), fatura: v[1] }); M.payInvoice(f, v[1], v[2] || todayStr(), v[0]); toast('Fatura paga'); haptic();
}
/** Botão Pagar: conta de valor variável pergunta quanto veio. */
export async function payBill(key) {
  if (key.startsWith('f:')) { const [, id, k] = key.split(':'); return payInvoiceSheet(M.invoice(M.account(id), k)); }
  const l = M.findTx(key); if (!l) return; let valor;
  if (l.estimado) {
    valor = await modal({ title: l.descricao, body: field('Quanto veio este mês?', `<input id="q-v" class="big-input" inputmode="decimal" value="${money(l.valor)}">`), actions: [{ label: 'Cancelar', value: null }, { label: l.tipo === 'receita' ? 'Recebi' : 'Paguei', cls: 'primary', value: d => M.parseMoney($('#q-v', d).value) }], onMount: d => setTimeout(() => $('#q-v', d).select(), 80) });
    if (!(valor > 0)) return;
  }
  M.payTx(key, todayStr(), valor); haptic(); toast(l.tipo === 'receita' ? 'Recebido' : 'Pago');
}
async function fixedSheet(f) {
  const v = await modal({ title: 'Conta fixa', body: `${field('Descrição', `<input id="x-d" value="${esc(f.descricao)}">`)}<div class="grid2">${field('Valor', `<input id="x-v" inputmode="decimal" value="${money(f.valor)}">`)}${field('Dia', `<input id="x-dia" type="number" inputmode="numeric" min="1" max="31" value="${f.dia}">`)}</div>
      ${field('Categoria', `<select id="x-c">${opts(M.categories(f.tipo), f.categoria, 'Sem categoria')}</select>`)}${field('Conta', `<select id="x-a">${opts(M.accounts(), f.conta_id)}</select>`)}
      <label class="check"><input type="checkbox" id="x-var" ${f.variavel === 'sim' ? 'checked' : ''}><span>O valor muda todo mês (luz, água): perguntar ao pagar</span></label>
      ${field('Termina em', `<input type="month" id="x-f" value="${f.fim ? f.fim.slice(0, 7) : ''}">`)}<p class="tiny muted">As mudanças valem daqui para frente. Os meses passados não mudam.</p>
      <button class="btn danger block" id="x-x">${ic('trash', 'sm')} Encerrar</button>`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => ({ descricao: $('#x-d', d).value.trim() || f.descricao, valor: M.parseMoney($('#x-v', d).value), dia: Math.min(31, Math.max(1, +$('#x-dia', d).value || f.dia)), categoria: $('#x-c', d).value, conta_id: $('#x-a', d).value, variavel: $('#x-var', d).checked ? 'sim' : '', fim: $('#x-f', d).value ? M.ymEnd($('#x-f', d).value) : '' }) }],
    onMount: (d, close) => { $('#x-x', d).onclick = () => close('__del'); } });
  if (!v) return;
  if (v === '__del') {
    if (!(await confirmBox(`Encerrar "${f.descricao}"? Os meses já pagos continuam no histórico.`, 'Encerrar', true))) return;
    const agora = M.ymOf(todayStr()), ult = db.getRaw('Lancamentos', M.fixedId(f, agora)) ? agora : M.ymAdd(agora, -1);
    if (ult < M.ymOf(f.inicio)) db.remove('Fixas', f.id); else db.put('Fixas', { id: f.id, fim: M.ymEnd(ult) }); return;
  }
  if (!(v.valor > 0)) return toast('Informe o valor');
  M.updateFixed(f, v); toast('Conta fixa alterada');
}
async function categorySheet(c = {}, tipo = 'despesa') {
  const v = await modal({ title: c.id ? c.nome : 'Nova categoria', body: `${field('Nome', `<input id="g-n" value="${esc(c.nome || '')}">`)}${(c.tipo || tipo) === 'despesa' ? field('Limite por mês', `<input id="g-l" inputmode="decimal" value="${c.limite ? money(c.limite) : ''}" placeholder="sem limite">`) : ''}${c.id ? `<button class="btn danger block" id="g-x">${ic('trash', 'sm')} Esconder categoria</button>` : ''}`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => ({ nome: $('#g-n', d).value.trim(), limite: M.parseMoney($('#g-l', d)?.value) || null }) }], onMount: (d, close) => $('#g-x', d)?.addEventListener('click', () => close('__del')) });
  if (!v) return;
  if (v === '__del') return db.put('Categorias', { id: c.id, nome: c.nome, tipo: c.tipo, arquivada: 'sim' });
  if (!v.nome) return toast('Dê um nome');
  db.put('Categorias', { id: c.id || uid(), tipo: c.tipo || tipo, ordem: c.ordem ?? 50, arquivada: '', ...v });
}

/* ================= linhas ================= */

const billKey = b => (b.fatura ? `f:${b.fatura.card.id}:${b.fatura.key}` : b.tx.id);
function billLi(b, rec) {
  const n = daysBetween(todayStr(), b.data);
  return `<div class="li"><button class="li-main plain" data-open="${billKey(b)}"><span class="li-title">${esc(b.nome)}</span><span class="li-sub ${n < 0 ? 'warn-ink' : ''}">${b.tx?.estimado ? 'cerca de ' : ''}${brl(b.valor)} · ${n < 0 ? 'atrasada, ' : ''}${when(b.data)}${b.tx?.parcelas ? ` · ${b.tx.parcela}/${b.tx.parcelas}` : ''}</span></button><button class="btn soft sm" data-pay="${billKey(b)}">${rec ? 'Recebi' : 'Pagar'}</button></div>`;
}
export function txLi(l, comConta = true) {
  const c = M.account(l.conta_id), tr = l.tipo === 'transf', plus = l.tipo === 'receita', cat = M.category(l.categoria);
  const sub = [fmtDate(l.data, false), tr ? 'transferência' : cat?.nome || 'Sem categoria', comConta ? c?.nome : '', l.parcelas ? `${l.parcela}/${l.parcelas}` : '', !tr && !l.pago_em && !M.isCard(c) ? (plus ? 'a receber' : 'em aberto') : ''].filter(Boolean).join(' · ');
  return `<button class="li" data-tx="${l.id}"><span class="icontile ${tr ? '' : plus ? 'soft' : 'area c-fin'}">${ic(tr ? 'swap' : plus ? 'down' : 'wallet', 'sm')}</span><span class="li-main"><span class="li-title">${esc(l.descricao)}</span><span class="li-sub">${esc(sub)}</span></span><span class="li-val ${plus ? 'ink' : ''}" style="font-size:1.1rem">${plus ? '+' : ''}${brl(l.valor).replace('R$ ', '')}</span></button>`;
}
const monthNav = () => `<div class="month-nav"><button class="icon-btn" data-m="-1" aria-label="Mês anterior">${ic('back')}</button><button class="plain center" data-m="0"><span class="h2">${cap(mName(ym))}</span></button><button class="icon-btn" data-m="1" aria-label="Próximo mês">${ic('chev')}</button></div>`;

/* ================= telas ================= */

function onboard() {
  return `<section class="hero"><span class="eyebrow">Começo</span><span class="hero-title">Quanto sobra até o fim do mês?</span><p class="muted">Cadastre onde seu dinheiro está. Depois, lance os gastos ou importe o extrato do banco.</p>${btn('acc', 'plus', 'Cadastrar conta')}</section>${pinCard()}`;
}
const pinCard = () => (hasPin() || lsGet('finPin', false) ? '' : `<section class="card tight"><div class="status-card"><span class="icontile">${ic('lock')}</span><div class="grow"><b>Proteja com um PIN</b><div class="small muted">Para ninguém ver suas finanças com seu celular na mão.</div></div></div><div class="row"><button class="btn primary sm grow" data-act="pin">Criar PIN</button><button class="btn soft sm grow" data-act="nopin">Agora não</button></div></section>`);

function resumo() {
  if (!M.accounts().length) return onboard();
  const hoje = todayStr(), atual = M.ymOf(hoje), s = M.monthSummary(ym), f = M.free();
  const bills = ym === atual ? M.payables(f.fim) : [], recs = ym === atual ? M.receivables(f.fim) : [], proj = M.projection(6);
  return `${monthNav()}
    ${ym === atual ? `<section class="hero"><div class="row between"><span class="eyebrow">Livre até ${fmtDate(f.fim, false)}</span><button class="icon-btn soft" data-act="hide" aria-label="${M.hidden() ? 'Mostrar' : 'Esconder'} valores">${ic(M.hidden() ? 'eyeoff' : 'eye', 'sm')}</button></div>
      <span class="money-big ${f.livre < 0 ? 'danger-ink' : ''}">${brl(f.livre, { cents: false })}</span>
      <p class="muted small">${f.livre > 0 ? `Dá ${brl(f.porDia, { cents: false })} por dia${f.sai ? ', já descontando o que vence' : ''}.` : f.livre < 0 ? 'O que vence passa do que você tem. Veja abaixo o que dá para adiar.' : 'Sem folga até o fim do mês.'}</p>
      <div class="kpis">${[['tem hoje', f.saldo], ['ainda entra', f.entra], ['ainda sai', f.sai]].map(([l, v]) => `<div class="kpi"><span class="v money">${brl(v, { cents: false }).replace('R$ ', '')}</span><span class="l">${l}</span></div>`).join('')}</div>
      ${btn('new', 'plus', 'Lançar')}</section>${pinCard()}`
      : `<div class="kpis">${[[ym > atual ? 'vai entrar' : 'entrou', s.entrou], [ym > atual ? 'vai sair' : 'saiu', s.saiu], ['resultado', M.r2(s.entrou - s.saiu)]].map(([l, v]) => `<div class="kpi"><span class="v money">${brl(v, { cents: false }).replace('R$ ', '')}</span><span class="l">${l}</span></div>`).join('')}</div>`}
    ${bills.length ? `<div class="sec"><h2>A pagar</h2><span class="small muted">${brl(f.sai)}</span></div><div class="list">${bills.map(b => billLi(b)).join('')}</div>` : ''}
    ${recs.length ? `<div class="sec"><h2>A receber</h2><span class="small muted">${brl(f.entra)}</span></div><div class="list">${recs.map(b => billLi(b, true)).join('')}</div>` : ''}
    <div class="sec"><h2>Para onde ${ym > atual ? 'vai' : 'foi'}</h2><button class="link" data-act="cats">Limites ${ic('chev', 'xs')}</button></div>
    ${s.cats.length ? `<div class="list">${s.cats.map(c => { const lim = c.limite, p = lim ? c.valor / lim * 100 : s.saiu ? c.valor / s.saiu * 100 : 0; return `<button class="li cat ${lim && p > 100 ? 'over' : ''}" data-cat="${c.id}"><span class="li-main"><span class="row between"><span class="li-title">${esc(c.nome)}</span><b class="num">${brl(c.valor)}</b></span><span class="bar"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></span><span class="li-sub">${lim ? (p > 100 ? `passou ${brl(c.valor - lim)} do limite` : `restam ${brl(lim - c.valor)} de ${brl(lim)}`) : `${Math.round(p)}% dos gastos`}</span></span></button>`; }).join('')}</div>` : '<p class="empty">Nenhum gasto neste mês.</p>'}
    <div class="sec"><h2>Contas</h2><button class="link" data-act="acc">${ic('plus', 'xs')} Conta</button></div>
    <div class="list">${M.accounts().map(c => { const card = M.isCard(c), f2 = card ? M.currentInvoice(c) : null; return `<a class="li" href="#/financas/conta/${c.id}"><span class="icontile">${ic(card ? 'card' : c.tipo === 'reserva' ? 'target' : 'wallet', 'sm')}</span><span class="li-main"><span class="li-title">${esc(c.nome)}</span><span class="li-sub">${card ? `fatura aberta, fecha ${when(f2.fecha)}` : M.ACC[c.tipo]}</span></span><span class="li-trail"><span class="li-val" style="font-size:1.1rem">${brl(card ? f2.total : M.balance(c)).replace('R$ ', '')}</span>${ic('chev', 'sm')}</span></a>`; }).join('')}</div>
    ${ym === atual ? `<div class="sec"><h2>Próximos meses</h2></div><section class="card">${M.hidden() ? '<p class="muted small">Valores escondidos.</p>' : lineChart(proj.map(p => ({ x: MONTHS[Number(p.ym.slice(5)) - 1].slice(0, 3), y: p.saldo })), { fmt: v => Math.round(v).toLocaleString('pt-BR'), color: 'k-fin' })}<p class="small muted">Saldo no fim de cada mês só com o que já está lançado: contas fixas, parcelas e faturas. Gastos do dia a dia não entram.</p></section>` : ''}`;
}

function lancamentos() {
  const q = M.norm(filtro.q || ''), l = M.monthTx(ym).filter(x => (!filtro.cat || (x.categoria || 'd-outros') === filtro.cat) && (!filtro.conta || x.conta_id === filtro.conta || x.destino_id === filtro.conta) && (!q || M.norm(x.descricao).includes(q)));
  const saiu = l.filter(x => x.tipo === 'despesa').reduce((a, x) => a + x.valor, 0), entrou = l.filter(x => x.tipo === 'receita').reduce((a, x) => a + x.valor, 0);
  return `${monthNav()}<div class="searchbox">${ic('search')}<input id="fq" type="search" placeholder="Buscar neste mês" value="${esc(filtro.q || '')}"></div>
    ${filtro.cat ? `<div class="chips"><button class="chip on" data-act="nocat">${esc(M.category(filtro.cat)?.nome || 'Outros')} ${ic('x', 'xs')}</button></div>` : ''}
    <div id="fl">${l.length ? `<p class="small muted" style="padding:0 2px 8px">${l.length} lançamento(s) · saiu ${brl(saiu)}${entrou ? ` · entrou ${brl(entrou)}` : ''}</p><div class="list">${l.map(x => txLi(x)).join('')}</div>` : '<p class="empty">Nada por aqui.</p>'}</div>${btn('new', 'plus', 'Lançar')}`;
}

function contaView(id, k) {
  const c = db.get('Contas', id); if (!c) return '<p class="empty">Conta não encontrada.</p>';
  if (M.isCard(c)) {
    const f = M.invoice(c, k || M.currentInvoice(c).key), usado = c.limite ? M.usedLimit(c) : 0;
    const estado = f.total <= 0 && !f.itens.length ? 'sem compras' : f.aberto === 0 ? 'paga' : f.vence < todayStr() ? (f.vence < (c.saldo_em || '') ? 'anterior ao cadastro' : 'atrasada') : f.fechada ? 'fechada' : 'aberta';
    return `<section class="hero"><div class="row between"><button class="icon-btn soft" data-inv="${M.ymAdd(f.key, -1)}" aria-label="Fatura anterior">${ic('back', 'sm')}</button><span class="eyebrow">Fatura de ${esc(mName(f.key))}</span><button class="icon-btn soft" data-inv="${M.ymAdd(f.key, 1)}" aria-label="Próxima fatura">${ic('chev', 'sm')}</button></div>
        <span class="money-big">${brl(f.total)}</span><p class="muted small">${cap(estado)}. ${f.fechada ? 'Fechou' : 'Fecha'} ${when(f.fecha)}, vence ${fmtDate(f.vence, false)}.${f.pago && f.aberto ? ` Falta ${brl(f.aberto)}.` : ''}</p>
        ${f.aberto > 0 && estado !== 'anterior ao cadastro' ? `<button class="btn primary big block" data-pay="f:${c.id}:${f.key}">Pagar fatura</button>` : ''}</section>
      ${c.limite ? `<section class="card tight"><div class="row between"><b>Limite livre</b><b class="num">${brl(c.limite - usado)}</b></div><span class="bar"><i style="width:${Math.min(100, usado / c.limite * 100)}%"></i></span></section>` : ''}
      ${f.itens.length ? `<div class="list">${f.itens.map(x => txLi(x, false)).join('')}</div>` : '<p class="empty">Nenhuma compra nesta fatura.</p>'}
      ${btn('import', 'upload', 'Importar fatura', 'soft')}${btn('editacc', 'edit', 'Editar cartão', 'soft')}`;
  }
  const l = db.all('Lancamentos').filter(x => x.conta_id === id || x.destino_id === id).sort((a, b) => (b.pago_em || b.data).localeCompare(a.pago_em || a.data)).slice(0, 60);
  return `<section class="hero"><span class="eyebrow">${M.ACC[c.tipo]}</span><span class="money-big">${brl(M.balance(c))}</span><p class="muted small">Saldo a partir do valor informado em ${fmtDate(c.saldo_em || todayStr(), false)}.</p><div class="hero-actions"><button class="btn primary grow" data-act="balance">Acertar saldo</button><button class="btn soft grow" data-act="import">Importar extrato</button></div></section>
    ${l.length ? `<div class="sec"><h2>Últimos</h2></div><div class="list">${l.map(x => txLi(x, false)).join('')}</div>` : '<p class="empty">Nenhum lançamento ainda.</p>'}${btn('editacc', 'edit', 'Editar conta', 'soft')}`;
}

function fixasView() {
  const hoje = M.ymOf(todayStr()), l = db.all('Fixas').filter(f => !f.fim || M.ymOf(f.fim) >= hoje).sort((a, b) => a.dia - b.dia), tot = t => M.r2(l.filter(f => f.tipo === t).reduce((a, f) => a + f.valor, 0));
  const parc = new Map(); db.all('Lancamentos').filter(x => x.grupo_id && M.ymOf(x.data) >= hoje).forEach(x => { const p = parc.get(x.grupo_id) || { x, n: 0, v: 0 }; if (x.parcela < p.x.parcela) p.x = x; p.n++; p.v = M.r2(p.v + x.valor); parc.set(x.grupo_id, p); });
  return `${l.length ? `<div class="kpis two"><div class="kpi"><span class="v money">${brl(tot('despesa'), { cents: false }).replace('R$ ', '')}</span><span class="l">sai todo mês</span></div><div class="kpi accent"><span class="v money">${brl(tot('receita'), { cents: false }).replace('R$ ', '')}</span><span class="l">entra todo mês</span></div></div>
      <div class="list">${l.map(f => `<button class="li" data-fix="${f.id}"><span class="datetile ${f.tipo === 'receita' ? 'accent' : ''}"><b>${f.dia}</b><small>dia</small></span><span class="li-main"><span class="li-title">${esc(f.descricao)}</span><span class="li-sub">${esc([M.category(f.categoria)?.nome, M.account(f.conta_id)?.nome, f.variavel === 'sim' ? 'valor varia' : '', f.fim ? `até ${mName(M.ymOf(f.fim))}` : ''].filter(Boolean).join(' · '))}</span></span><span class="li-val ${f.tipo === 'receita' ? 'ink' : ''}" style="font-size:1.1rem">${brl(f.valor).replace('R$ ', '')}</span></button>`).join('')}</div>`
    : `<div class="card center empty-card"><span class="icontile soft">${ic('repeat')}</span><b>O que se repete todo mês</b><p class="muted small">Aluguel, salário, academia, streaming. Cadastre uma vez e elas aparecem sozinhas.</p></div>`}
    ${btn('newfix', 'plus', 'Nova conta fixa')}
    ${parc.size ? `<div class="sec"><h2>Parcelas em andamento</h2></div><div class="list">${[...parc.values()].sort((a, b) => a.n - b.n).map(p => `<button class="li" data-tx="${p.x.id}"><span class="li-main"><span class="li-title">${esc(p.x.descricao)}</span><span class="li-sub">faltam ${p.n} de ${p.x.parcelas} · ${brl(p.x.valor)} por mês</span></span><span class="li-val" style="font-size:1.1rem">${brl(p.v).replace('R$ ', '')}</span></button>`).join('')}</div>` : ''}`;
}
function catsView() {
  const s = new Map(M.monthSummary(M.ymOf(todayStr())).cats.map(c => [c.id, c.valor]));
  return `<p class="small muted" style="padding:0 2px">Coloque limite só no que você quer controlar.</p>${['despesa', 'receita'].map(t => `<div class="sec"><h2>${t === 'despesa' ? 'Gastos' : 'Entradas'}</h2><button class="link" data-newcat="${t}">${ic('plus', 'xs')} Categoria</button></div><div class="list">${M.categories(t).map(c => `<button class="li" data-ec="${c.id}"><span class="li-main"><span class="li-title">${esc(c.nome)}</span>${t === 'despesa' ? `<span class="li-sub">${c.limite ? `limite ${brl(c.limite)}` : 'sem limite'}${s.get(c.id) ? ` · ${brl(s.get(c.id))} neste mês` : ''}</span>` : ''}</span><span class="li-trail">${ic('chev', 'sm')}</span></button>`).join('')}</div>`).join('')}`;
}

/* ================= importar ================= */

let imp = null;
const PAGOU = /pagamento.*fatura|pagto.*cartao|pag.*cartao|debito.*fatura|fatura.*cartao/, RECEBEU = /pagamento.*(recebido|efetuado|debito)|pagamento de fatura|pgto|pagamento on line|desconto antecipacao/;
/** Prepara as linhas: descobre o que já existe, o que casa com algo lançado à mão e sugere categoria. */
export function prepare(st, conta) {
  const card = M.isCard(conta), reais = db.all('Lancamentos'), chaves = new Set(db.dump().Lancamentos.filter(l => l.chave && (l.conta_id === conta.id || l.destino_id === conta.id)).map(l => l.chave)), usados = new Set();
  const cartoes = M.accounts().filter(M.isCard), meses = [...new Set(st.itens.flatMap(x => [-1, 0, 1].map(n => M.ymAdd(M.ymOf(x.data), n))))], livres = [...reais.filter(l => !l.chave), ...meses.flatMap(M.virtuals)];
  return st.itens.map(x => {
    const n = M.norm(x.descricao), valor = Math.abs(x.valor), sai = x.valor < 0, base = { ...x, valor, sai, on: true, categoria: '', tipo: sai ? 'despesa' : 'receita' };
    if (chaves.has(x.chave)) return { ...base, on: false, estado: 'ja' };
    if (card && !sai && RECEBEU.test(n)) return { ...base, on: false, estado: 'pgto' };
    // mesmo valor, mesma conta e data próxima: é o mesmo lançamento, não um novo
    const par = livres.filter(l => !usados.has(l.id) && Math.abs(l.valor - valor) < 0.005 && Math.abs(daysBetween(l.pago_em || l.data, x.data)) <= (l.virtual || !l.pago_em ? 10 : 4)
      && (l.tipo === 'transf' ? (sai ? l.conta_id === conta.id : l.destino_id === conta.id) : l.conta_id === conta.id && (l.tipo === 'despesa') === sai))
      .sort((a, b) => Math.abs(daysBetween(a.pago_em || a.data, x.data)) - Math.abs(daysBetween(b.pago_em || b.data, x.data)))[0];
    if (par) { usados.add(par.id); return { ...base, estado: 'par', par: par.id, parNome: par.descricao }; }
    if (!card && sai && PAGOU.test(n) && cartoes.length) { const c = cartoes.find(c => n.includes(M.norm(c.nome))) || cartoes[0]; return { ...base, tipo: 'fatura', destino: c.id, estado: 'novo' }; }
    return { ...base, categoria: M.guessCategory(x.descricao, card || sai ? 'despesa' : 'receita'), estado: 'novo' };
  });
}
export function commit(linhas, conta) {
  const card = M.isCard(conta); let n = 0;
  linhas.filter(l => l.on && l.estado !== 'ja').forEach(l => {
    const ref = { chave: l.chave, origem: 'extrato' }; n++;
    if (l.estado === 'par') { const x = M.findTx(l.par); if (!x) return; const y = { ...ref, ...(card ? {} : { pago_em: l.data }) }; x.virtual ? M.materialize(x, y) : db.put('Lancamentos', { id: x.id, ...y }, { silent: true }); return; }
    if (l.tipo === 'fatura') {
      const c = M.account(l.destino); let k = M.invoiceOf(c, l.data); // paga a fatura de vencimento mais próximo
      k = [-2, -1, 0, 1].map(i => M.ymAdd(k, i)).sort((a, b) => Math.abs(daysBetween(M.invoiceDue(c, a), l.data)) - Math.abs(daysBetween(M.invoiceDue(c, b), l.data)))[0];
      db.put('Lancamentos', { id: uid(), data: l.data, descricao: l.descricao, valor: l.valor, tipo: 'transf', categoria: '', conta_id: conta.id, destino_id: c.id, fatura: k, pago_em: l.data, ...ref }, { silent: true }); return;
    }
    if (l.tipo === 'transf') { db.put('Lancamentos', { id: uid(), data: l.data, descricao: l.descricao, valor: l.valor, tipo: 'transf', categoria: '', conta_id: l.sai ? conta.id : '', destino_id: l.sai ? '' : conta.id, fatura: '', pago_em: l.data, ...ref }, { silent: true }); return; }
    db.put('Lancamentos', { id: uid(), data: l.data, descricao: l.descricao, valor: l.valor, tipo: l.sai ? 'despesa' : 'receita', categoria: l.categoria, conta_id: conta.id, destino_id: '', fatura: card ? M.invoiceOf(conta, l.data) : '', pago_em: card ? '' : l.data, ...ref }, { silent: true });
  });
  db.emit('Lancamentos'); return n;
}
function importar() {
  const contas = M.accounts().filter(c => c.tipo !== 'carteira');
  if (!contas.length) return onboard();
  if (!imp) return `<section class="card"><h3>Importar extrato ou fatura</h3><p class="small muted">No aplicativo ou site do banco, exporte o extrato em <b>OFX</b> (melhor) ou <b>CSV</b>. PDF não funciona.</p>${field('De qual conta', `<select id="i-c">${opts(contas, filtro.imp)}</select>`)}<label class="btn primary big block">${ic('upload', 'sm')} Escolher arquivo<input type="file" id="i-f" hidden></label><p class="tiny muted">Pode importar o mesmo período de novo: o que já entrou não se repete. O arquivo é lido no celular e não é enviado a ninguém.</p></section>`;
  const { linhas, conta, saldo } = imp, novos = linhas.filter(l => l.on && l.estado === 'novo').length, par = linhas.filter(l => l.on && l.estado === 'par').length, ja = linhas.filter(l => l.estado === 'ja').length;
  const catSel = (l, i) => { const card = M.isCard(conta), t = card || l.sai ? 'despesa' : 'receita'; return `<select data-ic="${i}" aria-label="Categoria de ${esc(l.descricao)}">${opts(M.categories(t), l.tipo === 'fatura' || l.tipo === 'transf' ? '-' : l.categoria, 'Sem categoria')}<option value="@transf" ${l.tipo === 'transf' ? 'selected' : ''}>Entre contas minhas</option>${l.sai && !card ? M.accounts().filter(M.isCard).map(c => `<option value="@f:${c.id}" ${l.tipo === 'fatura' && l.destino === c.id ? 'selected' : ''}>Fatura ${esc(c.nome)}</option>`).join('') : ''}</select>`; };
  return `<section class="card tight"><b>${esc(conta.nome)}: ${linhas.length} linhas</b><p class="small muted">${[`${novos} para entrar`, par ? `${par} já lançada(s) à mão, só confirmar` : '', ja ? `${ja} importada(s) antes` : ''].filter(Boolean).join(' · ')}. Confira as categorias; na próxima vez o app lembra.</p>
      ${saldo ? `<label class="check"><input type="checkbox" id="i-s" ${imp.usarSaldo ? 'checked' : ''}><span>Acertar o saldo para ${brl(saldo.valor)}, o do extrato em ${fmtDate(saldo.data, false)}</span></label>` : ''}<button class="link-btn small" data-act="flip">Entradas e saídas estão trocadas?</button></section>
    <div class="list imp">${linhas.map((l, i) => `<div class="li ${l.on ? '' : 'off'}"><button class="tick ${l.on ? 'on' : ''}" ${l.estado === 'ja' ? 'disabled' : ''} data-io="${i}" aria-label="${l.on ? 'Não importar' : 'Importar'} ${esc(l.descricao)}">${ic('check')}</button><span class="li-main"><span class="li-title">${esc(l.descricao)}</span><span class="li-sub">${fmtDate(l.data, false)}${l.estado === 'ja' ? ' · já importada' : l.estado === 'pgto' ? ' · pagamento da fatura, já sai da conta' : l.estado === 'par' ? ` · é "${esc(l.parNome)}"` : ''}</span>${l.on && l.estado === 'novo' ? catSel(l, i) : ''}</span><b class="num ${l.sai ? '' : 'ink'}">${l.sai ? '' : '+'}${brl(l.valor).replace('R$ ', '')}</b></div>`).join('')}</div>
    <div class="row"><button class="btn soft big" data-act="cancelimp">Cancelar</button><button class="btn primary big grow" data-act="doimp" ${novos + par ? '' : 'disabled'}>Importar ${novos + par}</button></div>`;
}
async function readFile(file, conta) {
  try {
    const st = parseStatement(file.name, await file.arrayBuffer());
    if (!st.itens.length) return toast(/\.pdf$/i.test(file.name) ? 'PDF não funciona. Exporte em OFX ou CSV.' : 'Não achei lançamentos neste arquivo', 4000);
    imp = { conta, st, saldo: M.isCard(conta) ? null : st.saldo, usarSaldo: !!st.saldo && st.saldo.data >= (conta.saldo_em || ''), linhas: prepare(st, conta) };
  } catch (e) { toast('Não consegui ler o arquivo'); }
}

export function finance(main, nav, arg = '') {
  ym ||= M.ymOf(todayStr()); let [tela, id, key = ''] = arg.split('/');
  if (tela !== 'importar') imp = null; if (tela !== 'lancamentos') { filtro.cat = ''; filtro.q = ''; } if (!tela) ym = M.ymOf(todayStr());
  const T = { '': [resumo, 'Finanças'], lancamentos: [lancamentos, 'Lançamentos'], conta: [() => contaView(id, key), M.account(id)?.nome || 'Conta'], fixas: [fixasView, 'Contas fixas'], categorias: [catsView, 'Categorias'], importar: [importar, 'Importar'] };
  const [view, title] = T[tela] || T[''];
  const draw = () => { main.innerHTML = view(); };
  const vai = () => location.hash.replace(/^#\/financas\/?/, '') === arg;
  main.onclick = async e => {
    const g = k => e.target.closest(`[data-${k}]`)?.dataset[k], act = g('act');
    if (g('m')) { ym = g('m') === '0' ? M.ymOf(todayStr()) : M.ymAdd(ym, +g('m')); }
    else if (g('inv')) key = g('inv');
    else if (g('pay')) await payBill(g('pay'));
    else if (g('open')) { const k = g('open'); if (k.startsWith('f:')) return nav(`#/financas/conta/${k.split(':')[1]}/${k.split(':')[2]}`); await txSheet(M.findTx(k)); }
    else if (g('tx')) await txSheet(M.findTx(g('tx')));
    else if (g('cat')) { filtro.cat = g('cat'); return nav('#/financas/lancamentos'); }
    else if (g('fix')) await fixedSheet(db.get('Fixas', g('fix')));
    else if (g('ec')) await categorySheet(M.category(g('ec')));
    else if (g('newcat')) await categorySheet({}, g('newcat'));
    else if (g('io')) { const l = imp.linhas[+g('io')]; l.on = !l.on; if (l.on && l.estado === 'pgto') l.estado = 'novo'; }
    else if (act === 'new') await txSheet(ym === M.ymOf(todayStr()) ? {} : { data: M.dateIn(ym, 1) });
    else if (act === 'newfix') { await newFixed(); }
    else if (act === 'acc') await accountSheet();
    else if (act === 'editacc') { if (await accountSheet(db.get('Contas', id)) === '__del') return nav('#/financas'); }
    else if (act === 'balance') await balanceSheet(db.get('Contas', id));
    else if (act === 'import') { filtro.imp = id; return nav('#/financas/importar'); }
    else if (act === 'cats') return nav('#/financas/categorias');
    else if (act === 'nocat') filtro.cat = '';
    else if (act === 'hide') lsSet('cfg', { ...lsGet('cfg', {}), ocultar: !M.hidden() });
    else if (act === 'pin') await setPin(); else if (act === 'nopin') lsSet('finPin', true);
    else if (act === 'cancelimp') imp = null;
    else if (act === 'flip') { imp.st = { ...imp.st, itens: imp.st.itens.map(x => ({ ...x, valor: -x.valor })) }; imp.linhas = prepare(imp.st, imp.conta); }
    else if (act === 'doimp') { const { linhas, conta, saldo, usarSaldo } = imp, n = commit(linhas, conta); if (saldo && usarSaldo) M.setBalance(M.account(conta.id), saldo.valor, saldo.data); imp = null; toast(`${n} lançamento(s) importado(s)`); return nav(`#/financas/conta/${conta.id}`); }
    else return;
    if (vai()) draw();
  };
  main.onchange = async e => {
    if (e.target.id === 'i-f' && e.target.files[0]) { filtro.imp = $('#i-c', main).value; await readFile(e.target.files[0], M.account(filtro.imp)); if (vai()) draw(); }
    if (e.target.id === 'i-s') imp.usarSaldo = e.target.checked;
    const i = e.target.dataset?.ic;
    if (i !== undefined) {
      const l = imp.linhas[+i], v = e.target.value, n = M.norm(l.descricao);
      const set = x => { if (v === '@transf') Object.assign(x, { tipo: 'transf', categoria: '' }); else if (v.startsWith('@f:')) Object.assign(x, { tipo: 'fatura', destino: v.slice(3) }); else Object.assign(x, { tipo: x.sai ? 'despesa' : 'receita', categoria: v }); };
      imp.linhas.filter(x => x === l || (x.estado === 'novo' && x.sai === l.sai && M.norm(x.descricao) === n)).forEach(set); draw(); // iguais mudam juntos
    }
  };
  const busca = debounce(() => { const p = $('#fq', main); if (!p) return; filtro.q = p.value; const t = document.createElement('div'); t.innerHTML = lancamentos(); $('#fl', main).innerHTML = $('#fl', t).innerHTML; }, 150);
  main.oninput = e => { if (e.target.id === 'fq') busca(); };
  draw();
  return { title, refresh: () => { if (!imp && !main.contains(document.activeElement?.closest('input,select'))) draw(); } };
}
async function newFixed() {
  const contas = M.accounts(); if (!contas.length) { toast('Primeiro, cadastre uma conta'); return accountSheet(); }
  const tipo = await choose('Nova conta fixa', [{ icon: 'wallet', label: 'Sai todo mês', sub: 'Aluguel, academia, internet', value: 'despesa' }, { icon: 'down', label: 'Entra todo mês', sub: 'Salário, aluguel recebido', value: 'receita' }]); if (!tipo) return;
  const v = await modal({ title: tipo === 'despesa' ? 'Sai todo mês' : 'Entra todo mês', body: `${field('Descrição', `<input id="n-d" placeholder="${tipo === 'despesa' ? 'Ex.: Aluguel' : 'Ex.: Salário'}">`)}${field('Valor', '<input id="n-v" class="big-input" inputmode="decimal" placeholder="0,00">')}<div class="grid2">${field('Próxima vez em', `<input type="date" id="n-i" value="${todayStr()}">`)}${field('Conta', `<select id="n-a">${opts(tipo === 'receita' ? contas.filter(c => !M.isCard(c)) : contas)}</select>`)}</div>${field('Categoria', `<select id="n-c">${opts(M.categories(tipo), '', 'Pela descrição')}</select>`)}
      <label class="check"><input type="checkbox" id="n-var"><span>O valor muda todo mês: perguntar na hora</span></label>`, actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => ({ descricao: $('#n-d', d).value.trim(), valor: M.parseMoney($('#n-v', d).value), inicio: $('#n-i', d).value || todayStr(), conta_id: $('#n-a', d).value, categoria: $('#n-c', d).value, variavel: $('#n-var', d).checked ? 'sim' : '' }) }], onMount: d => setTimeout(() => $('#n-d', d).focus(), 80) });
  if (!v) return; if (!v.descricao || !(v.valor > 0)) return toast('Informe descrição e valor');
  db.put('Fixas', { id: uid(), tipo, dia: Number(v.inicio.slice(8)), fim: '', ...v, categoria: v.categoria || M.guessCategory(v.descricao, tipo) }); toast('Conta fixa criada');
}

/** Resumo para o cartão do Início. */
export function financeTile() {
  if (!M.accounts().length) return { v: '–', sub: 'cadastre sua conta', pct: null };
  const f = M.free(), b = M.payables(addDays(todayStr(), 3)), s = M.monthSummary(M.ymOf(todayStr()));
  const sub = b.length ? `${b[0].nome} ${brl(b[0].valor, { cents: false })}, ${b[0].data < todayStr() ? 'venceu' : 'vence'} ${when(b[0].data)}${b.length > 1 ? ` e mais ${b.length - 1}` : ''}` : f.livre > 0 ? `livres até ${fmtDate(f.fim, false)} · ${brl(f.porDia, { cents: false })} por dia` : 'sem folga até o fim do mês';
  return { v: brl(f.livre, { cents: false }), sub, pct: s.saiu && f.livre > 0 ? s.saiu / (s.saiu + f.livre) * 100 : null, alerta: f.livre < 0 || b.some(x => x.data < todayStr()) };
}
