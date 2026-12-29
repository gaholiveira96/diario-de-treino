// Metas do ano, tarefas, hábitos, vencimentos e lista de compras.
import * as db from './db.js';
import { esc, $, $$, uid, num, todayStr, addDays, daysBetween, parseDate, weekStart, fmtDate, fmtLong, fmtNum, relDay, ic, MONTHS } from './util.js';
import { reserve, brl, accounts } from './money.js';
import { toast, modal, confirmBox, choose, haptic, vbars } from './ui.js';

/* ---------- comuns ---------- */

export function addMonths(date, n) {
  const d = parseDate(date), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); // 31/01 + 1 mês = 28/02
  return todayStr(d);
}
const STEP = { diaria: d => addDays(d, 1), uteis: d => { do d = addDays(d, 1); while ([0, 6].includes(parseDate(d).getDay())); return d; }, semanal: d => addDays(d, 7), mensal: d => addMonths(d, 1), semestral: d => addMonths(d, 6), anual: d => addMonths(d, 12) };
/** Próxima data da repetição, sempre no futuro (não acumula atrasos). */
export function nextDate(date, repete) {
  const today = todayStr(); let d = STEP[repete](date), i = 0;
  while (d <= today && i++ < 5000) d = STEP[repete](d);
  return d;
}
/** Distância em palavras: "hoje", "amanhã", "em 3 dias", "atrasada 2 dias". */
export function when(date) {
  const n = daysBetween(todayStr(), date);
  return n === 0 ? 'hoje' : n === 1 ? 'amanhã' : n === -1 ? 'ontem' : n < 0 ? `há ${-n} dias` : n <= 30 ? `em ${n} dias` : fmtDate(date, false) + (date.slice(0, 4) !== todayStr().slice(0, 4) ? '/' + date.slice(2, 4) : '');
}
const field = (label, html) => `<label>${label}${html}</label>`;
const select = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${k === (v ?? '') ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
/** Formulário em folha: devolve os valores, '__del' ou null. */
async function form(title, body, ids, { del = false, onMount } = {}) {
  return modal({
    title, body: body + (del ? `<button class="btn danger block" data-del>${ic('trash', 'sm')} Excluir</button>` : ''),
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => Object.fromEntries(ids.map(i => [i, $('#f-' + i, d).value.trim()])) }],
    onMount: (d, close) => {
      $('[data-del]', d)?.addEventListener('click', () => close('__del'));
      const first = $('input', d); if (first && !first.value) setTimeout(() => first.focus(), 80);
      onMount?.(d, close);
    },
  });
}
const empty = (icon, title, text, act, label) => `<div class="card center empty-card"><span class="icontile soft">${ic(icon)}</span><b>${title}</b><p class="muted small">${text}</p><button class="btn primary" data-act="${act}">${ic('plus', 'sm')} ${label}</button></div>`;
const addBtn = (act, label) => `<button class="btn primary big block" data-act="${act}">${ic('plus', 'sm')} ${label}</button>`;

/* ================= METAS ================= */

export const GOAL_TYPES = {
  treinos: { label: 'Treinos', sub: 'Conta sozinha cada dia treinado', icon: 'dumbbell', un: 'treinos', nome: 'Treinar 200 vezes', alvo: 200 },
  km: { label: 'Corrida', sub: 'Soma os quilômetros corridos', icon: 'run', un: 'km', nome: 'Correr 500 km', alvo: 500 },
  peso: { label: 'Peso', sub: 'Acompanha os registros do Corpo', icon: 'scale', un: 'kg', nome: 'Chegar ao meu peso ideal' },
  reserva: { label: 'Guardar dinheiro', sub: 'Acompanha suas contas de reserva', icon: 'wallet', un: 'R$', nome: 'Guardar R$ 10.000', alvo: 10000 },
  habito: { label: 'Hábito', sub: 'Conta os dias em que você marcou feito', icon: 'check', un: 'dias', nome: '', alvo: 200 },
  manual: { label: 'Outra meta', sub: 'Livros, dinheiro guardado, cursos: você registra', icon: 'flag', un: '', nome: '' },
};
export function goalYears() {
  const y = Number(todayStr().slice(0, 4));
  return [...new Set([...db.all('Metas').map(m => Number(m.inicio.slice(0, 4))), y, ...(Number(todayStr().slice(5, 7)) >= 11 ? [y + 1] : [])])].sort();
}
/** Em novembro e dezembro o foco já é o ano que vem, se houver metas dele ou nenhuma deste ano. */
export function mainYear() {
  const y = Number(todayStr().slice(0, 4)), has = a => db.all('Metas').some(m => m.inicio.startsWith(String(a)));
  return Number(todayStr().slice(5, 7)) >= 11 && !has(y) ? y + 1 : y;
}
export const goalsOf = year => db.all('Metas').filter(m => m.inicio.startsWith(String(year))).sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));

/** Dias com valor, para somar e montar o gráfico por mês. */
function goalPoints(m) {
  const inR = d => d >= m.inicio && d <= m.fim;
  if (m.tipo === 'treinos') return [...new Set(db.all('Treinos').map(t => t.data))].filter(inR).map(data => ({ data, valor: 1 }));
  if (m.tipo === 'km') return db.all('Corridas').filter(c => inR(c.data)).map(c => ({ data: c.data, valor: c.distancia_km || 0 }));
  if (m.tipo === 'habito') return db.all('HabitosFeitos').filter(h => h.habito_id === m.ref && inR(h.data)).map(h => ({ data: h.data, valor: 1 }));
  if (m.tipo === 'reserva') return [];
  if (m.tipo === 'peso') return db.all('Medidas').filter(x => x.peso && x.data <= m.fim).map(x => ({ data: x.data, valor: x.peso })).sort((a, b) => a.data.localeCompare(b.data));
  return db.all('MetaRegistros').filter(r => r.meta_id === m.id).map(r => ({ id: r.id, data: r.data, valor: r.valor || 0, obs: r.observacao }));
}
export function goalState(m) {
  const pts = goalPoints(m), today = todayStr(), ini = m.inicial || 0;
  const val = (v, d = 1) => (m.unidade === 'R$' ? brl(v, { cents: false }) : fmtNum(v, d) + (m.unidade ? ' ' + m.unidade : ''));
  const atual = m.tipo === 'reserva' ? reserve() : m.tipo === 'peso' ? (pts.length ? pts[pts.length - 1].valor : ini) : ini + pts.reduce((a, p) => a + p.valor, 0);
  const total = daysBetween(m.inicio, m.fim) + 1, passou = Math.max(0, Math.min(total, daysBetween(m.inicio, today) + 1));
  const span = m.alvo - ini, frac = span ? (atual - ini) / span : 0, esperado = passou / total;
  const pct = Math.max(0, Math.min(100, frac * 100)), feita = span !== 0 && frac >= 1;
  const falta = Math.abs(m.alvo - atual), semanas = Math.max(1, (total - passou) / 7);
  const naoComecou = today < m.inicio, acabou = today > m.fim, un = m.unidade ? ' ' + m.unidade : '';
  // folga de um dia de cada semana: ninguém fica "atrasado" por causa da segunda-feira
  const ok = feita || frac >= esperado - 3 / total;
  const texto = feita ? 'Meta batida' : naoComecou ? `começa ${when(m.inicio)}` : acabou ? 'ano encerrado'
    : ok ? 'no ritmo' : `faltam ${val(falta / semanas, m.tipo === 'treinos' || m.tipo === 'habito' ? 1 : 2)} por semana`;
  return { pts, atual, pct, esperado: esperado * 100, ok, feita, naoComecou, acabou, texto, falta, un, val };
}
const goalIcon = m => GOAL_TYPES[m.tipo]?.icon || 'flag';
export function goalCard(m) {
  const s = goalState(m);
  return `<a class="card tight link goal ${s.feita ? 'done' : s.ok || s.naoComecou ? '' : 'late'}" href="#/meta/${m.id}">
    <span class="row between"><span class="row grow" style="gap:10px"><span class="icontile">${ic(goalIcon(m), 'sm')}</span><b class="li-title">${esc(m.nome)}</b></span><b class="display" style="font-size:1.5rem">${Math.floor(s.pct)}%</b></span>
    <span class="bar pace"><i style="width:${s.pct}%"></i>${!s.naoComecou && !s.feita && !s.acabou ? `<u style="left:${s.esperado}%"></u>` : ''}</span>
    <span class="row between small muted"><span>${m.unidade === 'R$' ? s.val(s.atual) : fmtNum(s.atual, 1)} de ${esc(s.val(m.alvo))}</span><span class="pace-t">${s.feita ? ic('trophy', 'xs') : ''} ${s.texto}</span></span></a>`;
}

async function goalSheet(m, year) {
  if (!m) {
    const t = await choose('Nova meta', Object.entries(GOAL_TYPES).filter(([k]) => (k !== 'habito' || db.all('Habitos').length) && (k !== 'reserva' || accounts().some(c => c.tipo === 'reserva'))).map(([k, g]) => ({ icon: g.icon, label: g.label, sub: g.sub, value: k })));
    if (!t) return;
    const g = GOAL_TYPES[t], w = t === 'peso' ? db.all('Medidas').filter(x => x.peso).sort((a, b) => b.data.localeCompare(a.data))[0]?.peso : null;
    m = { novo: true, tipo: t, nome: g.nome, alvo: g.alvo ?? null, inicial: t === 'reserva' ? reserve() : w ?? null, unidade: g.un, inicio: `${year}-01-01`, fim: `${year}-12-31`, ref: db.all('Habitos')[0]?.id || '' };
  }
  const dec = v => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));
  const temInicial = m.tipo === 'peso' || m.tipo === 'manual' || m.tipo === 'reserva', ids = ['nome', 'alvo', 'inicio', 'fim', ...(temInicial ? ['inicial'] : []), ...(m.tipo === 'manual' ? ['unidade'] : []), ...(m.tipo === 'habito' ? ['ref'] : [])];
  const v = await form(m.novo ? 'Nova meta' : 'Editar meta', `
    ${m.tipo === 'habito' ? field('Hábito', select('f-ref', db.all('Habitos').map(h => [h.id, esc(h.nome)]), m.ref)) : ''}
    ${field('Nome', `<input id="f-nome" value="${esc(m.nome)}" placeholder="${m.tipo === 'manual' ? 'Ex.: Ler 12 livros' : 'Ex.: Meditar 200 dias'}">`)}
    <div class="grid2">${temInicial ? field(m.tipo === 'peso' ? 'Peso de partida (kg)' : 'Já tenho', `<input id="f-inicial" inputmode="decimal" value="${dec(m.inicial)}" placeholder="0">`) : ''}
      ${field(m.tipo === 'peso' ? 'Peso desejado (kg)' : `Alvo${m.tipo !== 'manual' ? ` (${GOAL_TYPES[m.tipo].un})` : ''}`, `<input id="f-alvo" inputmode="decimal" value="${dec(m.alvo)}" placeholder="12">`)}
      ${m.tipo === 'manual' ? field('Unidade', `<input id="f-unidade" value="${esc(m.unidade)}" placeholder="livros, R$, horas">`) : ''}</div>
    <div class="grid2">${field('Começa em', `<input type="date" id="f-inicio" value="${m.inicio}">`)}${field('Prazo', `<input type="date" id="f-fim" value="${m.fim}">`)}</div>`, ids, { del: !m.novo });
  if (!v) return;
  if (v === '__del') {
    if (!(await confirmBox(`Excluir a meta "${m.nome}"? Treinos, corridas e hábitos não são apagados.`, 'Excluir', true))) return;
    db.all('MetaRegistros').filter(r => r.meta_id === m.id).forEach(r => db.remove('MetaRegistros', r.id));
    db.remove('Metas', m.id); return '__del';
  }
  const alvo = num(v.alvo), inicial = num(v.inicial), row = { ...m, ...v, alvo, inicial, unidade: v.unidade ?? m.unidade }; const novo = row.novo; delete row.novo;
  if (!v.nome && m.tipo === 'habito') row.nome = v.nome = db.get('Habitos', v.ref)?.nome || '';
  const erro = !v.nome ? 'Dê um nome à meta' : alvo === null || alvo === (inicial || 0) ? 'O alvo precisa ser diferente do ponto de partida' : m.tipo === 'peso' && !inicial ? 'Informe o peso de partida' : !v.inicio || !v.fim || v.fim <= v.inicio ? 'Confira as datas' : '';
  if (erro) { toast(erro); return goalSheet({ ...row, novo }, year); }
  const saved = db.put('Metas', { id: m.id || uid(), ordem: m.ordem ?? Date.now(), ...row });
  toast(novo ? 'Meta criada' : 'Meta atualizada');
  return saved;
}

export function goals(main, nav) {
  let year = mainYear();
  const draw = () => {
    const list = goalsOf(year), years = goalYears(), st = list.map(goalState);
    main.innerHTML = `
      ${years.length > 1 ? `<div class="seg">${years.slice(-3).map(y => `<button class="${y === year ? 'on' : ''}" data-y="${y}">${y}</button>`).join('')}</div>` : ''}
      ${list.length ? `<div class="row between small muted" style="padding:0 2px"><span>${st.filter(s => s.feita).length ? `${st.filter(s => s.feita).length} batida(s) · ` : ''}${st.every(s => s.naoComecou) ? 'Tudo pronto para começar' : `${st.filter(s => s.ok).length} de ${list.length} no ritmo`}</span>${st.some(s => !s.naoComecou && !s.acabou) ? '<span>o risco é onde você deveria estar</span>' : ''}</div>${list.map(goalCard).join('')}${addBtn('new', 'Nova meta')}`
        : empty('flag', `O que você quer de ${year}?`, 'Escolha poucas metas com número. Treinos, corridas, peso e hábitos contam sozinhos.', 'new', 'Criar meta')}`;
  };
  main.onclick = async e => {
    const y = e.target.closest('[data-y]')?.dataset.y; if (y) { year = +y; return draw(); }
    if (e.target.closest('[data-act="new"]')) { await goalSheet(null, year); draw(); }
  };
  draw();
  return { title: 'Metas', refresh: draw };
}

async function goalLog(m, r = {}) {
  const v = await form(r.id ? 'Editar registro' : `Registrar em "${m.nome}"`, `
    ${field(`Quanto${m.unidade ? ` (${esc(m.unidade)})` : ''}`, `<input id="f-valor" class="big-input" inputmode="decimal" value="${r.valor != null ? String(r.valor).replace('.', ',') : ''}" placeholder="1">`)}
    <div class="grid2">${field('Data', `<input type="date" id="f-data" value="${r.data || todayStr()}" max="${todayStr()}">`)}${field('Observação', `<input id="f-obs" value="${esc(r.obs || '')}" placeholder="opcional">`)}</div>`, ['valor', 'data', 'obs'], { del: !!r.id });
  if (!v) return;
  if (v === '__del') return db.remove('MetaRegistros', r.id);
  const valor = v.valor === '' && !r.id ? 1 : num(v.valor);
  if (!valor) return toast('Informe um número');
  db.put('MetaRegistros', { id: r.id || uid(), meta_id: m.id, data: v.data || todayStr(), valor, observacao: v.obs });
}

export function goalDetail(main, nav, id) {
  const draw = () => {
    const m = db.get('Metas', id); if (!m) { main.innerHTML = '<p class="empty">Meta não encontrada.</p>'; return; }
    const s = goalState(m), y = m.inicio.slice(0, 4), porMes = MONTHS.map((n, i) => ({ label: n.slice(0, 1).toUpperCase(), value: s.pts.filter(p => p.data.startsWith(`${y}-${String(i + 1).padStart(2, '0')}`)).reduce((a, p) => a + p.valor, 0) }));
    const mesAtual = todayStr().startsWith(y) ? Number(todayStr().slice(5, 7)) : 12;
    main.innerHTML = `
      <section class="hero goal ${s.feita ? 'done' : s.ok || s.naoComecou ? '' : 'late'}">
        <div class="row between"><span class="eyebrow">${esc(fmtDate(m.inicio, false))} a ${esc(fmtDate(m.fim, false))}/${m.fim.slice(0, 4)}</span><button class="btn soft sm" data-act="edit">${ic('edit', 'xs')} Editar</button></div>
        <div class="hero-title">${esc(m.nome)}</div>
        <div class="row" style="align-items:baseline;gap:8px"><span class="display" style="font-size:3.6rem;font-weight:800">${m.unidade === 'R$' ? s.val(s.atual) : fmtNum(s.atual, 1)}</span><span class="muted">de ${esc(s.val(m.alvo))}</span></div>
        <span class="bar pace"><i style="width:${s.pct}%"></i>${!s.naoComecou && !s.feita && !s.acabou ? `<u style="left:${s.esperado}%"></u>` : ''}</span>
        <span class="pace-t small">${Math.floor(s.pct)}% · ${s.texto}${s.feita || s.naoComecou || s.acabou || s.ok ? '' : ' para chegar no prazo'}</span>
        ${m.tipo === 'manual' ? `<button class="btn primary big block" data-act="log">${ic('plus', 'sm')} Registrar</button>` : ''}
      </section>
      ${m.tipo !== 'peso' && s.pts.length ? `<section class="card"><div class="card-head"><h3>Mês a mês</h3><span class="tiny muted">${esc(m.unidade || '')}</span></div>${vbars(porMes.slice(0, mesAtual).map(x => ({ ...x, text: fmtNum(x.value, 0) })))}</section>` : ''}
      ${m.tipo === 'manual' && s.pts.length ? `<div class="sec"><h2>Registros</h2></div><div class="list">${s.pts.sort((a, b) => b.data.localeCompare(a.data)).map(p => `<button class="li" data-log="${p.id}"><span class="li-main"><span class="li-title">+${esc(s.val(p.valor, 2))}</span><span class="li-sub">${esc(relDay(p.data))}${p.obs ? ' · ' + esc(p.obs) : ''}</span></span><span class="li-trail">${ic('chev', 'sm')}</span></button>`).join('')}</div>` : ''}
      ${m.tipo !== 'manual' ? `<p class="small muted center">Esta meta anda sozinha com o que você registra em ${{ treinos: 'Treino', km: 'Corridas', peso: 'Corpo', habito: 'Hábitos', reserva: 'Finanças, nas contas de reserva' }[m.tipo]}.</p>` : ''}`;
  };
  main.onclick = async e => {
    const m = db.get('Metas', id), l = e.target.closest('[data-log]')?.dataset.log, act = e.target.closest('[data-act]')?.dataset.act;
    if (l) await goalLog(m, goalPoints(m).find(p => p.id === l));
    if (act === 'log') await goalLog(m);
    if (act === 'edit' && await goalSheet({ ...m }) === '__del') return nav('#/metas');
    if (l || act) draw();
  };
  draw();
  return { title: 'Meta', refresh: draw };
}

/* ================= TAREFAS ================= */

const REPETE = [['', 'Não repete'], ['diaria', 'Todo dia'], ['uteis', 'Dias úteis'], ['semanal', 'Toda semana'], ['mensal', 'Todo mês'], ['anual', 'Todo ano']];
const byWhen = (a, b) => (a.data || '9').localeCompare(b.data || '9') || (a.hora || '99').localeCompare(b.hora || '99') || a.titulo.localeCompare(b.titulo);
export const openTasks = () => db.all('Tarefas').filter(t => !t.feito_em).sort(byWhen);
/** Para hoje: vencidas e as de hoje. */
export const tasksToday = () => openTasks().filter(t => t.data && t.data <= todayStr());

export function toggleTask(id) {
  const t = db.get('Tarefas', id); if (!t) return;
  haptic();
  if (t.feito_em) {
    const p = t.proxima_id && db.get('Tarefas', t.proxima_id);
    if (p && !p.feito_em) db.remove('Tarefas', p.id); // desfez: a próxima repetição sai também
    db.put('Tarefas', { id, feito_em: '', proxima_id: '' }); return;
  }
  let proxima_id = '';
  if (t.repete && t.data) {
    proxima_id = uid();
    db.put('Tarefas', { id: proxima_id, titulo: t.titulo, data: nextDate(t.data, t.repete), hora: t.hora || '', repete: t.repete, feito_em: '', proxima_id: '', observacao: t.observacao || '' }, { silent: true });
  }
  db.put('Tarefas', { id, feito_em: todayStr(), proxima_id });
}
export async function taskSheet(t = {}) {
  const v = await form(t.id ? 'Editar tarefa' : 'Nova tarefa', `
    ${field('O que precisa ser feito', `<input id="f-titulo" value="${esc(t.titulo || '')}" placeholder="Ex.: Ligar para o contador">`)}
    <div class="chips">${[['Hoje', todayStr()], ['Amanhã', addDays(todayStr(), 1)], ['Próxima segunda', addDays(weekStart(), 7)], ['Sem data', '']].map(([l, d]) => `<button class="chip" type="button" data-d="${d}">${l}</button>`).join('')}</div>
    <div class="grid2">${field('Data', `<input type="date" id="f-data" value="${t.data ?? todayStr()}">`)}${field('Hora', `<input type="time" id="f-hora" value="${t.hora || ''}">`)}</div>
    ${field('Repetir', select('f-repete', REPETE, t.repete))}
    ${field('Observação', `<input id="f-obs" value="${esc(t.observacao || '')}" placeholder="opcional">`)}`, ['titulo', 'data', 'hora', 'repete', 'obs'], {
    del: !!t.id, onMount: d => $$('[data-d]', d).forEach(b => { b.onclick = () => { $('#f-data', d).value = b.dataset.d; $$('[data-d]', d).forEach(x => x.classList.toggle('on', x === b)); }; }),
  });
  if (!v) return;
  if (v === '__del') { db.remove('Tarefas', t.id); toast('Tarefa excluída'); return; }
  if (!v.titulo) { toast('Escreva a tarefa'); return taskSheet({ ...t, data: v.data, hora: v.hora, repete: v.repete, observacao: v.obs }); }
  if (v.repete && !v.data) v.data = todayStr();
  db.put('Tarefas', { id: t.id || uid(), titulo: v.titulo, data: v.data, hora: v.hora, repete: v.repete, observacao: v.obs, feito_em: t.feito_em || '', proxima_id: t.proxima_id || '' });
  toast(t.id ? 'Tarefa atualizada' : 'Tarefa criada');
}
export function taskLi(t) {
  const late = t.data && t.data < todayStr() && !t.feito_em;
  return `<div class="li task ${t.feito_em ? 'off' : ''}"><button class="tick ${t.feito_em ? 'on' : ''}" data-tick="${t.id}" aria-label="${t.feito_em ? 'Reabrir' : 'Concluir'} ${esc(t.titulo)}">${ic('check')}</button>
    <button class="li-main" data-task="${t.id}"><span class="li-title">${esc(t.titulo)}</span>${t.data || t.repete || t.observacao ? `<span class="li-sub ${late ? 'warn-ink' : ''}">${[t.feito_em ? 'feita ' + relDay(t.feito_em) : t.data ? when(t.data) : '', t.hora, REPETE.find(r => r[0] === t.repete && r[0])?.[1].toLowerCase(), t.observacao].filter(Boolean).map(esc).join(' · ')}</span>` : ''}</button></div>`;
}
export function tasks(main) {
  let showDone = false;
  const draw = () => {
    const all = openTasks(), today = todayStr(), week = addDays(today, 7);
    const feitas = db.all('Tarefas').filter(t => t.feito_em && t.feito_em >= addDays(today, -14)).sort((a, b) => b.feito_em.localeCompare(a.feito_em));
    const sec = (title, l) => l.length ? `<div class="sec"><h2>${title}</h2><span class="tiny muted">${l.length}</span></div><div class="list">${l.map(taskLi).join('')}</div>` : '';
    main.innerHTML = `
      ${all.length || feitas.length ? addBtn('new', 'Nova tarefa') : empty('check', 'Nada na lista', 'Anote o que não pode esquecer. As que têm data aparecem no Início no dia certo.', 'new', 'Nova tarefa')}
      ${sec('Atrasadas', all.filter(t => t.data && t.data < today))}${sec('Hoje', all.filter(t => t.data === today))}${sec('Próximos 7 dias', all.filter(t => t.data > today && t.data <= week))}${sec('Mais para frente', all.filter(t => t.data > week))}${sec('Sem data', all.filter(t => !t.data))}
      ${feitas.length ? `<button class="btn ghost block" data-act="done">${showDone ? 'Esconder' : 'Ver'} feitas nas últimas 2 semanas (${feitas.length})</button>${showDone ? `<div class="list">${feitas.map(taskLi).join('')}</div>` : ''}` : ''}`;
  };
  main.onclick = async e => {
    const tk = e.target.closest('[data-tick]')?.dataset.tick, ed = e.target.closest('[data-task]')?.dataset.task, act = e.target.closest('[data-act]')?.dataset.act;
    if (tk) toggleTask(tk); else if (ed) await taskSheet(db.get('Tarefas', ed)); else if (act === 'new') await taskSheet(); else if (act === 'done') showDone = !showDone; else return;
    draw();
  };
  draw();
  return { title: 'Tarefas', refresh: draw };
}

/* ================= HÁBITOS ================= */

const DIAS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
export const due = (h, date) => (h.dias || '0123456').includes(String(parseDate(date).getDay()));
export const habitsSorted = () => db.all('Habitos').sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
export const isDone = (h, date) => !!db.get('HabitosFeitos', `${h.id}_${date}`);
export function habitsToday() { const l = habitsSorted().filter(h => due(h, todayStr())); return { total: l.length, feitos: l.filter(h => isDone(h, todayStr())).length }; }
export function toggleHabit(id, date) {
  const key = `${id}_${date}`; haptic();
  if (db.get('HabitosFeitos', key)) db.remove('HabitosFeitos', key); else db.put('HabitosFeitos', { id: key, habito_id: id, data: date, excluido: false });
}
/** Sequência de dias previstos cumpridos. Hoje ainda não feito não quebra. */
export function streak(h) {
  let n = 0, d = todayStr();
  if (!isDone(h, d)) d = addDays(d, -1);
  for (let i = 0; i < 2000; i++, d = addDays(d, -1)) { if (!due(h, d)) { if (isDone(h, d)) n++; continue; } if (!isDone(h, d)) break; n++; }
  return n;
}
async function habitSheet(h = {}) {
  let dias = h.dias || '0123456';
  const v = await form(h.id ? 'Editar hábito' : 'Novo hábito', `
    ${field('Hábito', `<input id="f-nome" value="${esc(h.nome || '')}" placeholder="Ex.: Ler 20 minutos">`)}
    <label>Em quais dias<div class="days">${[1, 2, 3, 4, 5, 6, 0].map(i => `<button type="button" data-w="${i}" class="${dias.includes(i) ? 'on' : ''}" aria-pressed="${dias.includes(i)}">${DIAS[i]}</button>`).join('')}</div></label>`, ['nome'], {
    del: !!h.id, onMount: d => $$('[data-w]', d).forEach(b => { b.onclick = e => { e.preventDefault(); const w = b.dataset.w; dias = dias.includes(w) ? dias.replace(w, '') : dias + w; b.classList.toggle('on', dias.includes(w)); b.setAttribute('aria-pressed', dias.includes(w)); }; }),
  });
  if (!v) return;
  if (v === '__del') { if (await confirmBox(`Excluir o hábito "${h.nome}"?`, 'Excluir', true)) db.remove('Habitos', h.id); return; }
  if (!v.nome || !dias) { toast(v.nome ? 'Escolha pelo menos um dia' : 'Dê um nome ao hábito'); return habitSheet({ ...h, nome: v.nome, dias: dias || undefined }); }
  db.put('Habitos', { id: h.id || uid(), nome: v.nome, dias: [...dias].sort().join(''), ordem: h.ordem ?? Date.now() });
}
export function habits(main) {
  const draw = () => {
    const l = habitsSorted(), today = todayStr(), days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)), t = habitsToday();
    main.innerHTML = l.length ? `
      <p class="muted small" style="padding:0 2px">${t.total ? `${t.feitos} de ${t.total} feitos hoje. ` : ''}Toque no dia para marcar.</p>
      ${l.map(h => { const s = streak(h); return `<section class="card tight">
        <div class="row between"><button class="li-main plain" data-habit="${h.id}"><span class="li-title">${esc(h.nome)}</span></button>${s > 1 ? `<span class="badge soft">${ic('flame', 'xs')} ${s} dias</span>` : ''}</div>
        <div class="days">${days.map(d => `<button data-h="${h.id}" data-d="${d}" class="${isDone(h, d) ? 'on' : due(h, d) ? '' : 'rest-day'} ${d === today ? 'today' : ''}" aria-pressed="${isDone(h, d)}" aria-label="${esc(h.nome)}, ${esc(fmtLong(d))}"><small>${DIAS[parseDate(d).getDay()]}</small>${isDone(h, d) ? ic('check', 'xs') : parseDate(d).getDate()}</button>`).join('')}</div></section>`; }).join('')}
      ${addBtn('new', 'Novo hábito')}` : empty('repeat', 'Pequeno, mas todo dia', 'Comece com um ou dois: dormir cedo, ler, tomar creatina. Marcar leva um toque.', 'new', 'Novo hábito');
  };
  main.onclick = async e => {
    const b = e.target.closest('[data-h]'), ed = e.target.closest('[data-habit]')?.dataset.habit;
    if (b) toggleHabit(b.dataset.h, b.dataset.d); else if (ed) await habitSheet(db.get('Habitos', ed)); else if (e.target.closest('[data-act]')) await habitSheet(); else return;
    draw();
  };
  draw();
  return { title: 'Hábitos', refresh: draw };
}

/* ================= VENCIMENTOS ================= */

const REPETE_V = [['anual', 'Todo ano'], ['semestral', 'A cada 6 meses'], ['mensal', 'Todo mês'], ['', 'Só uma vez']];
export const dues = () => db.all('Vencimentos').sort((a, b) => a.data.localeCompare(b.data));
/** Vencidos ou dentro do prazo de aviso. */
export const duesSoon = () => dues().filter(v => daysBetween(todayStr(), v.data) <= (v.avisar_dias ?? 30));
export async function dueSheet(d = {}) {
  const v = await form(d.id ? 'Editar vencimento' : 'Novo vencimento', `
    ${field('O que vence', `<input id="f-nome" value="${esc(d.nome || '')}" placeholder="Ex.: Seguro do carro">`)}
    ${d.id ? '' : `<div class="chips">${['CNH', 'IPVA', 'Seguro do carro', 'Revisão do carro', 'Exames', 'Dentista', 'Passaporte'].map(x => `<button class="chip" type="button" data-n="${x}">${x}</button>`).join('')}</div>`}
    <div class="grid2">${field('Vence em', `<input type="date" id="f-data" value="${d.data || ''}">`)}${field('Avisar antes', select('f-avisar', [['7', '1 semana'], ['15', '15 dias'], ['30', '1 mês'], ['60', '2 meses']], String(d.avisar_dias ?? 30)))}</div>
    ${field('Repete', select('f-repete', REPETE_V, d.repete ?? 'anual'))}
    ${field('Observação', `<input id="f-obs" value="${esc(d.observacao || '')}" placeholder="Ex.: número da apólice, onde renovar">`)}`, ['nome', 'data', 'avisar', 'repete', 'obs'], {
    del: !!d.id, onMount: m => $$('[data-n]', m).forEach(b => { b.onclick = () => { $('#f-nome', m).value = b.dataset.n; }; }),
  });
  if (!v) return;
  if (v === '__del') return db.remove('Vencimentos', d.id);
  if (!v.nome || !v.data) { toast(v.nome ? 'Informe a data' : 'Diga o que vence'); return dueSheet({ ...d, nome: v.nome, data: v.data, avisar_dias: +v.avisar, repete: v.repete, observacao: v.obs }); }
  db.put('Vencimentos', { id: d.id || uid(), nome: v.nome, data: v.data, avisar_dias: Number(v.avisar), repete: v.repete, observacao: v.obs });
}
export async function renewDue(id) {
  const d = db.get('Vencimentos', id); if (!d) return;
  if (!d.repete) { if (await confirmBox(`${d.nome} resolvido? Ele sai da lista.`, 'Resolvido')) db.remove('Vencimentos', id); return; }
  // a próxima data parte da anterior, mas pode ser ajustada (a CNH, por exemplo, não renova todo ano)
  const nova = await modal({ title: `${d.nome} resolvido`, body: field('Próximo vencimento', `<input type="date" id="nd" value="${nextDate(d.data, d.repete)}">`), actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: x => $('#nd', x).value }] });
  if (nova) { db.put('Vencimentos', { id, data: nova }); toast(`Próximo: ${fmtDate(nova, false)}/${nova.slice(0, 4)}`); }
}
export function dueDates(main) {
  const draw = () => {
    const l = dues();
    main.innerHTML = l.length ? `${addBtn('new', 'Novo vencimento')}<div class="list">${l.map(d => {
      const n = daysBetween(todayStr(), d.data), cls = n < 0 ? 'danger' : n <= (d.avisar_dias ?? 30) ? 'warn' : '';
      return `<div class="li"><button class="li-main plain" data-due="${d.id}"><span class="li-title">${esc(d.nome)}</span><span class="li-sub">${esc(fmtDate(d.data, false))}/${d.data.slice(0, 4)}${d.observacao ? ' · ' + esc(d.observacao) : ''}</span></button>
        <span class="badge ${cls}">${n < 0 ? 'venceu ' + when(d.data) : when(d.data)}</span>${cls ? `<button class="btn soft sm" data-renew="${d.id}">Resolvi</button>` : ''}</div>`;
    }).join('')}</div>` : empty('bell', 'Nunca mais no susto', 'CNH, IPVA, seguro, exames: cadastre uma vez e o app avisa antes.', 'new', 'Novo vencimento');
  };
  main.onclick = async e => {
    const r = e.target.closest('[data-renew]')?.dataset.renew, ed = e.target.closest('[data-due]')?.dataset.due;
    if (r) await renewDue(r); else if (ed) await dueSheet(db.get('Vencimentos', ed)); else if (e.target.closest('[data-act]')) await dueSheet(); else return;
    draw();
  };
  draw();
  return { title: 'Vencimentos', refresh: draw };
}

/* ================= COMPRAS ================= */

const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const cart = () => db.all('Compras').filter(c => c.arquivado !== 'sim');
export const cartOpen = () => cart().filter(c => !c.comprado_em);
/** Aceita "leite", "2 leite" ou vários separados por vírgula ou linha. */
export function addToCart(text) {
  let n = 0;
  text.split(/[,\n;]+/).map(s => s.trim()).filter(Boolean).forEach(s => {
    const m = /^(\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|un|x|dz)?)\s+(.+)$/i.exec(s), nome = m ? m[2] : s, qtd = m ? m[1] : '';
    const ja = cart().find(c => norm(c.nome) === norm(nome));
    if (ja) db.put('Compras', { id: ja.id, comprado_em: '', qtd: qtd || ja.qtd || '' }, { silent: true });
    else db.put('Compras', { id: uid(), nome: nome[0].toUpperCase() + nome.slice(1), qtd, comprado_em: '', arquivado: '' }, { silent: true });
    n++;
  });
  return n;
}
export function shopping(main) {
  const draw = focus => {
    const open = cartOpen().sort((a, b) => a.nome.localeCompare(b.nome)), done = cart().filter(c => c.comprado_em);
    const freq = new Map();
    db.all('Compras').filter(c => c.comprado_em).forEach(c => { const k = norm(c.nome), f = freq.get(k) || { nome: c.nome, n: 0 }; f.n++; freq.set(k, f); });
    const tem = new Set(cart().map(c => norm(c.nome))), sug = [...freq].filter(([k]) => !tem.has(k)).sort((a, b) => b[1].n - a[1].n).slice(0, 12);
    const li = c => `<div class="li task ${c.comprado_em ? 'off' : ''}"><button class="tick ${c.comprado_em ? 'on' : ''}" data-buy="${c.id}" aria-label="${c.comprado_em ? 'Voltar para a lista' : 'Marcar comprado'}: ${esc(c.nome)}">${ic('check')}</button><span class="li-main"><span class="li-title">${esc(c.nome)}</span></span>${c.qtd ? `<span class="tag">${esc(c.qtd)}</span>` : ''}<button class="icon-btn" data-rm="${c.id}" aria-label="Tirar ${esc(c.nome)}">${ic('x', 'sm')}</button></div>`;
    main.innerHTML = `
      <form class="row" id="cf"><input id="ci" class="grow" placeholder="Leite, 2 pão, 1kg banana" autocomplete="off" enterkeyhint="done" aria-label="Adicionar à lista"><button class="btn primary round" aria-label="Adicionar">${ic('plus')}</button></form>
      ${sug.length ? `<div class="chips scroll-x">${sug.map(([, s]) => `<button class="chip" data-sug="${esc(s.nome)}">+ ${esc(s.nome)}</button>`).join('')}</div>` : ''}
      ${open.length ? `<div class="list">${open.map(li).join('')}</div>` : `<p class="empty">${done.length ? 'Tudo no carrinho.' : 'Lista vazia. Separe vários itens por vírgula.'}</p>`}
      ${done.length ? `<div class="sec"><h2>No carrinho</h2><button class="link" data-act="clear">Terminei a compra</button></div><div class="list">${done.map(li).join('')}</div>` : ''}`;
    if (focus) $('#ci', main).focus();
    $('#cf', main).onsubmit = e => { e.preventDefault(); if (addToCart($('#ci', main).value)) draw(true); };
  };
  main.onclick = e => {
    const g = k => e.target.closest(`[data-${k}]`)?.dataset[k];
    if (g('buy')) { const c = db.get('Compras', g('buy')); haptic(); db.put('Compras', { id: c.id, comprado_em: c.comprado_em ? '' : todayStr() }, { silent: true }); }
    else if (g('rm')) db.remove('Compras', g('rm'));
    else if (g('sug')) addToCart(g('sug'));
    else if (g('act') === 'clear') { cart().filter(c => c.comprado_em).forEach(c => db.put('Compras', { id: c.id, arquivado: 'sim' }, { silent: true })); toast('Compra guardada. Os itens viram sugestão na próxima.'); }
    else return;
    draw();
  };
  draw();
  return { title: 'Compras', refresh: () => { if (!$('#ci', main)?.value) draw(); } };
}
