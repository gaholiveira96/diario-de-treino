// Início do Eixo: painel com uma área por cartão, a tela Áreas e o botão +.
import * as db from './db.js';
import * as stats from './stats.js';
import * as sync from './sync.js';
import * as L from './life.js';
import { dayItems, eventSheet, openItem } from './agenda.js';
import { snapshot, medidaSheet } from './body.js';
import { startWorkout } from './session.js';
import { financeTile, txSheet } from './finance.js';
import { foodTile, addFood } from './food.js';
import { pendingReview, reviewArea, weekLabel } from './review.js';
import { trainSheet } from './views.js';
import { esc, $, $$, todayStr, addDays, weekStart, daysBetween, fmtLong, fmtNum, fmtDuration, greeting, lsGet, ic } from './util.js';
import { modal, toast } from './ui.js';

const hhmm = () => new Date().toTimeString().slice(0, 5);

/** Uma linha de resumo por área: usada nos cartões do Início e na lista Áreas. */
export function areas() {
  const today = todayStr(), week = stats.summary(weekStart()), goal = Number(lsGet('cfg', {}).goal || 5);
  const it = dayItems(today).filter(i => i.tipo === 'evento'), rest = it.filter(i => !i.hora || (i.fim || i.hora) >= hhmm());
  const amanha = dayItems(addDays(today, 1)).filter(i => i.tipo === 'evento');
  const ano = L.mainYear(), metas = L.goalsOf(ano).map(L.goalState), ok = metas.filter(m => m.ok).length, espera = metas.length && metas.every(m => m.naoComecou);
  const tk = L.tasksToday(), abertas = L.openTasks().length, feitasHoje = db.all('Tarefas').filter(t => t.feito_em === today).length;
  const hb = L.habitsToday(), compras = L.cartOpen().length, carrinho = L.cart().length, vs = L.duesSoon(), prox = L.dues()[0], c = snapshot();
  const dif = c.ms.length > 1 ? c.last.peso - c.ms[c.ms.length - 2].peso : null;
  return [
    { k: 'fin', nome: 'Finanças', icon: 'wallet', href: '#/financas', wide: true, ...financeTile() },
    { k: 'comida', nome: 'Alimentação', icon: 'food', href: '#/comida', wide: true, ...foodTile() },
    { k: 'treino', nome: 'Treino', icon: 'dumbbell', href: '#/treinos', v: `${week.dias}<small>/${goal}</small>`, sub: 'na semana', pct: week.dias / goal * 100 },
    { k: 'agenda', nome: 'Agenda', icon: 'calendar', href: '#/agenda', v: rest.length || 'Livre', sub: rest.length ? (rest[0].hora ? `${rest[0].hora} ${rest[0].titulo}` : rest[0].titulo) : amanha.length ? `amanhã: ${amanha[0].titulo}` : 'nada marcado hoje', pct: it.length ? (it.length - rest.length) / it.length * 100 : null },
    { k: 'meta', nome: `Metas ${ano}`, icon: 'flag', href: '#/metas', v: metas.length ? (espera ? metas.length : `${ok}<small>/${metas.length}</small>`) : '–', sub: metas.length ? (espera ? `começam ${L.when(`${ano}-01-01`)}` : 'no ritmo') : 'defina as suas', pct: metas.length && !espera ? metas.reduce((a, m) => a + m.pct, 0) / metas.length : null },
    { k: 'tarefa', nome: 'Tarefas', icon: 'check', href: '#/tarefas', v: tk.length || (feitasHoje ? 'Feito' : abertas || '–'), sub: tk.length ? (tk.some(t => t.data < today) ? 'para hoje, com atrasadas' : tk.length === 1 ? tk[0].titulo : 'para hoje') : feitasHoje ? `${feitasHoje} concluída(s) hoje` : abertas ? 'sem prazo para hoje' : 'nada pendente', pct: tk.length + feitasHoje ? feitasHoje / (tk.length + feitasHoje) * 100 : null, alerta: tk.some(t => t.data < today) },
    { k: 'habito', nome: 'Hábitos', icon: 'repeat', href: '#/habitos', v: hb.total ? `${hb.feitos}<small>/${hb.total}</small>` : '–', sub: hb.total ? 'feitos hoje' : 'crie o primeiro', pct: hb.total ? hb.feitos / hb.total * 100 : null },
    { k: 'corpo', nome: 'Corpo', icon: 'scale', href: '#/corpo', v: c.last ? `${fmtNum(c.last.peso, 1)}<small>kg</small>` : '–', sub: dif !== null ? `${dif > 0 ? '+' : dif < 0 ? '−' : ''}${fmtNum(Math.abs(dif), 1)} kg desde o último` : c.last ? 'primeiro registro' : 'registre seu peso', pct: null },
    { k: 'compra', nome: 'Compras', icon: 'cart', href: '#/compras', v: compras || (carrinho ? 'Pronto' : '–'), sub: compras ? (compras === 1 ? 'item na lista' : 'itens na lista') : carrinho ? 'tudo no carrinho' : 'lista vazia', pct: carrinho ? (carrinho - compras) / carrinho * 100 : null },
    { k: 'venc', nome: 'Vencimentos', icon: 'bell', href: '#/vencimentos', v: vs.length || (prox ? Math.max(0, daysBetween(today, prox.data)) + '<small>d</small>' : '–'), sub: vs.length ? `${vs[0].nome}, ${L.when(vs[0].data)}` : prox ? `até ${prox.nome}` : 'CNH, IPVA, seguro', pct: null, alerta: vs.length > 0 },
    { k: 'agenda', nome: 'Revisão da semana', icon: 'chart', href: '#/semana', soLista: true, ...reviewArea() },
  ];
}

function hero() {
  const today = todayStr(), now = hhmm(), active = stats.activeTreino(), next = stats.nextRoutine();
  if (active) return `<a class="hero live" href="#/treino/${active.id}"><span class="eyebrow">Treino em andamento</span><div class="row between"><span class="hero-title">${esc(active.rotina_nome || 'Treino livre')}</span><span class="live-time" id="hc" style="font-size:2.4rem">0:00</span></div><span class="btn primary big block">${ic('play', 'sm')} Continuar</span></a>`;
  const timed = dayItems(today).filter(i => i.hora && i.hora >= now && i.tipo !== 'treino')[0];
  const treinou = stats.treinos().some(t => t.data === today);
  const minutos = timed ? (Number(timed.hora.slice(0, 2)) - Number(now.slice(0, 2))) * 60 + Number(timed.hora.slice(3)) - Number(now.slice(3)) : Infinity;
  if (timed && (minutos <= 120 || treinou || !next)) {
    const key = `${timed.tipo}|${timed.tipo === 'evento' ? timed.ref.app || 'g:' + timed.ref.gcal_id : timed.ref.id}`;
    return `<button class="hero" data-item="${esc(key)}"><span class="eyebrow">A seguir, ${timed.hora}</span><span class="hero-title">${esc(timed.titulo)}</span><span class="hero-meta">${minutos < 60 ? `em ${minutos} min` : `em ${Math.round(minutos / 60)} h`}${timed.ref.local ? ` · ${esc(timed.ref.local)}` : ''}</span></button>`;
  }
  if (treinou) return `<a class="hero" href="#/treinos"><span class="eyebrow">Hoje</span><span class="hero-title">Treino feito</span><span class="hero-meta">${next ? `Próximo da sequência: ${esc(next.nome)}` : 'Bom trabalho.'}</span></a>`;
  if (next) return `<section class="hero"><span class="eyebrow">Próximo treino</span><span class="hero-title">${esc(next.nome)}</span><span class="hero-meta"><span>${ic('list', 'xs')} ${(next.itens || []).length} exercícios</span><span>${ic('dumbbell', 'xs')} ${(next.itens || []).reduce((a, x) => a + (Number(x.series) || 3), 0)} séries</span></span><div class="hero-actions"><button class="btn primary big" data-act="start">${ic('play', 'sm')} Começar</button><button class="btn soft big round" data-act="train" aria-label="Escolher outro treino">${ic('swap')}</button></div></section>`;
  return `<section class="hero"><span class="eyebrow">Bora treinar</span><span class="hero-title">Treino livre</span><div class="hero-actions"><button class="btn primary big" data-act="train">${ic('play', 'sm')} Começar</button></div></section>`;
}

export function home(main, nav) {
  let clock;
  const draw = () => {
    clearInterval(clock); const rev = pendingReview();
    main.innerHTML = `
      <div class="greet"><span class="eyebrow">${esc(fmtLong(todayStr()))}</span></div>
      ${!sync.isConfigured() ? `<a class="banner" href="#/ajustes"><span class="icontile">${ic('sheet', 'sm')}</span><span class="grow"><b>Conecte sua planilha</b><span class="small muted">Seus dados estão só neste aparelho.</span></span>${ic('chev', 'sm')}</a>`
        : sync.scriptOutdated() ? `<a class="banner" href="#/ajustes"><span class="icontile">${ic('sheet', 'sm')}</span><span class="grow"><b>Falta atualizar a planilha</b><span class="small muted">Liga o Google Agenda e guarda as áreas novas. São 3 passos, no computador.</span></span>${ic('chev', 'sm')}</a>` : ''}
      ${hero()}
      ${rev ? `<a class="banner calm" href="#/semana/${rev}"><span class="icontile">${ic('chart', 'sm')}</span><span class="grow"><b>Feche a semana</b><span class="small muted">${weekLabel(rev)}: o que foi bem e o que ajustar.</span></span>${ic('chev', 'sm')}</a>` : ''}
      <div class="tiles">${areas().filter(a => !a.soLista).map(a => `<a class="tile c-${a.k} ${a.wide ? 'wide' : ''} ${a.alerta ? 'alert' : ''}" href="${a.href}"><span class="row between"><span class="icontile area">${ic(a.icon, 'sm')}</span><span class="tile-n">${a.nome}</span></span><span class="tile-v">${a.v}</span><span class="tile-s">${esc(a.sub)}</span>${a.pct === null ? '' : `<span class="bar"><i style="width:${Math.max(0, Math.min(100, a.pct))}%"></i></span>`}</a>`).join('')}</div>
      ${sync.getStatus().pending && !sync.scriptOutdated() ? `<p class="faint tiny center">${sync.getStatus().pending} alteração(ões) aguardando envio</p>` : ''}`;
    const a = stats.activeTreino();
    if (a) { const t0 = new Date(a.inicio).getTime(), tick = () => { const el = $('#hc', main); if (el) el.textContent = fmtDuration((Date.now() - t0) / 1000); }; tick(); clock = setInterval(tick, 1000); }
    else clock = setInterval(() => { if (!document.querySelector('dialog[open]')) draw(); }, 60000); // "em 20 min" e a saudação andam
    if (location.hash.length < 3) $('#title').textContent = greeting() + '.';
  };
  main.onclick = async e => {
    const it = e.target.closest('[data-item]')?.dataset.item, act = e.target.closest('[data-act]')?.dataset.act;
    if (it) { await openItem(it, nav); if (location.hash.length < 3) draw(); }
    if (act === 'start') nav(`#/treino/${startWorkout(stats.nextRoutine()).id}`);
    if (act === 'train') trainSheet(nav);
  };
  sync.wantAgenda();
  draw();
  return { title: `${greeting()}.`, docTitle: 'Eixo', refresh: draw, cleanup: () => clearInterval(clock) };
}

export function areasView(main) {
  const draw = () => {
    main.innerHTML = `<div class="list">${areas().map(a => `<a class="li c-${a.k}" href="${a.href}"><span class="icontile area">${ic(a.icon, 'sm')}</span><span class="li-main"><span class="li-title">${a.nome}</span><span class="li-sub">${esc(a.sub)}</span></span><span class="li-trail"><span class="li-val">${a.v}</span>${ic('chev', 'sm')}</span></a>`).join('')}</div>
      <div class="list"><a class="li" href="#/ajustes"><span class="icontile">${ic('sliders', 'sm')}</span><span class="li-main"><span class="li-title">Ajustes</span><span class="li-sub">Modo claro ou escuro, planilha, PIN e backup</span></span><span class="li-trail">${ic('chev', 'sm')}</span></a></div>`;
  };
  draw();
  return { title: 'Áreas', refresh: draw };
}

/** Botão +: anota qualquer coisa de qualquer tela. */
export async function addSheet(nav) {
  const a = stats.activeTreino();
  const O = [['fin', 'wallet', 'Gasto'], ['entrada', 'down', 'Entrada'], ['tarefa', 'check', 'Tarefa'], ['agenda', 'calendar', 'Evento'], ['compra', 'cart', 'Compra'], ['comida', 'food', 'Refeição'], ['treino', 'dumbbell', 'Treino'], ['corrida', 'run', 'Corrida'], ['corpo', 'scale', 'Peso']];
  const pick = await modal({
    title: 'Adicionar',
    body: `${a ? `<button class="choice feature" data-v="volta"><span class="icontile">${ic('play', 'sm')}</span><span class="c-main"><b>Voltar ao treino</b><small>${esc(a.rotina_nome || 'Treino livre')} em andamento</small></span></button>` : ''}
      <div class="add-grid">${O.map(([k, i, n]) => `<button class="c-${{ corrida: 'treino', entrada: 'fin' }[k] || k}" data-v="${k}"><span class="icontile area">${ic(i)}</span>${n}</button>`).join('')}</div>`,
    onMount: (d, close) => $$('[data-v]', d).forEach(b => { b.onclick = () => close(b.dataset.v); }),
  });
  if (pick === 'volta') nav(`#/treino/${a.id}`);
  if (pick === 'fin') await txSheet();
  if (pick === 'entrada') await txSheet({ tipo: 'receita' });
  if (pick === 'comida') await addFood();
  if (pick === 'tarefa') await L.taskSheet();
  if (pick === 'agenda') await eventSheet();
  if (pick === 'treino') a ? nav(`#/treino/${a.id}`) : trainSheet(nav);
  if (pick === 'corrida') nav('#/corrida/nova');
  if (pick === 'corpo') await medidaSheet();
  if (pick === 'compra') {
    const t = await modal({ title: 'Adicionar à lista', body: '<input id="qc" placeholder="Leite, 2 pão, 1kg banana" autocomplete="off">', actions: [{ label: 'Cancelar', value: null }, { label: 'Adicionar', cls: 'primary', value: d => $('#qc', d).value }], onMount: d => setTimeout(() => $('#qc', d).focus(), 80) });
    const n = t ? L.addToCart(t) : 0; if (n) toast(n === 1 ? 'Item na lista' : `${n} itens na lista`);
  }
}
