// Revisão da semana: lê todas as áreas, destaca o que foi bem, sugere até três ajustes e guarda as prioridades.
import * as db from './db.js';
import * as stats from './stats.js';
import * as M from './money.js';
import * as L from './life.js';
import * as F from './food.js';
import { dayItems } from './agenda.js';
import { esc, $, $$, uid, todayStr, addDays, daysBetween, parseDate, weekStart, fmtDate, fmtNum, lsGet, ic, MONTHS } from './util.js';
import { toast, haptic } from './ui.js';

const span = (a, b) => Array.from({ length: daysBetween(a, b) + 1 }, (_, i) => addDays(a, i));
export function weekLabel(ws) {
  const we = addDays(ws, 6), a = parseDate(ws), b = parseDate(we);
  return a.getMonth() === b.getMonth() ? `${a.getDate()} a ${b.getDate()} de ${MONTHS[b.getMonth()]}` : `${a.getDate()} de ${MONTHS[a.getMonth()]} a ${b.getDate()} de ${MONTHS[b.getMonth()]}`;
}
/** Gasto do dia a dia entre duas datas. Contas fixas e parcelas antigas ficam fora: não dizem nada sobre a semana. */
function daily(a, b) {
  const meses = [...new Set([M.ymOf(a), M.ymOf(b)])], l = meses.flatMap(M.monthTx).filter(x => x.data >= a && x.data <= b && !x.fixa_id && !(x.parcela > 1) && x.tipo !== 'transf');
  return M.r2(l.reduce((s, x) => s + (x.tipo === 'despesa' ? x.valor : M.isCard(M.account(x.conta_id)) ? -x.valor : 0), 0));
}
const pct = (a, b) => (b ? Math.round((a / b - 1) * 100) : null);

/** Os números da semana. `fim` é hoje quando a semana ainda não acabou. */
export function weekData(ws) {
  const today = todayStr(), we = addDays(ws, 6), fim = we < today ? we : today, dias = span(ws, fim), acabou = we < today || (we === today), goal = Number(lsGet('cfg', {}).goal || 5);
  const t = stats.summary(ws, fim), prs = stats.recentPRs(ws).filter(p => p.data <= fim);
  const com = dias.map(d => ({ d, T: F.total(F.eaten(d)), n: F.eaten(d).length, t: F.target(d) })).filter(x => x.n && (x.d !== today)), cm = com.filter(x => x.t && !x.t.falta), med = (l, f) => (l.length ? l.reduce((a, x) => a + f(x), 0) / l.length : 0);
  const habitos = L.habitsSorted().map(h => { const desde = h.ordem > 1e12 ? todayStr(new Date(h.ordem)) : ws, prev = dias.filter(d => d >= desde && L.due(h, d)); return { h, prev: prev.length, ok: prev.filter(d => L.isDone(h, d)).length }; }).filter(x => x.prev);
  const gasto = daily(ws, fim), antes = [1, 2, 3, 4].map(i => [addDays(ws, -7 * i), addDays(ws, -7 * i + 6)]).filter(([a]) => db.all('Lancamentos').some(l => l.data <= a)).map(([a, b]) => daily(a, b));
  const ms = db.all('Medidas').filter(m => m.peso && m.data <= fim).sort((a, b) => a.data.localeCompare(b.data)), pz = ms.filter(m => m.data >= ws).pop(), pa = ms.filter(m => m.data < ws).pop();
  const tf = db.all('Tarefas').filter(x => x.feito_em >= ws && x.feito_em <= fim), atras = L.openTasks().filter(x => x.data && x.data < today);
  return { ws, we, fim, acabou, goal, treinos: t.dias, km: t.km, kmAntes: stats.summary(addDays(ws, -7), addDays(ws, -1)).km, prs,
    comida: { dias: com.length, kcal: Math.round(med(com, x => x.T.kcal)), meta: Math.round(med(cm, x => x.t.kcal)), prot: cm.filter(x => x.T.prot >= x.t.prot * 0.9).length, comMeta: cm.length },
    habitos, hOk: habitos.reduce((a, x) => a + x.ok, 0), hPrev: habitos.reduce((a, x) => a + x.prev, 0),
    fin: M.accounts().length ? { gasto, media: antes.length >= 2 ? M.r2(antes.reduce((a, b) => a + b, 0) / antes.length) : null, estouro: M.monthSummary(M.ymOf(fim)).cats.filter(c => c.limite && c.valor > c.limite) } : null,
    tarefas: { feitas: tf.length, atrasadas: atras }, peso: pz && pa ? Math.round((pz.peso - pa.peso) * 10) / 10 : null,
    metas: L.goalsOf(fim.slice(0, 4)).map(m => ({ m, s: L.goalState(m) })).filter(x => !x.s.naoComecou && !x.s.acabou) };
}
export const isEmpty = w => !w.treinos && !w.km && !w.comida.dias && !w.hOk && !(w.fin && w.fin.gasto) && !w.tarefas.feitas;

/** O que foi bem e o que ajustar, do mais importante para o menos. */
export function insights(w) {
  const bem = [], aj = [], n = (q, s, p = s + 's') => `${q} ${q === 1 ? s : p}`, dias = daysBetween(w.ws, w.fim) + 1;
  const varia = w.fin?.media && w.acabou ? pct(w.fin.gasto, w.fin.media) : null, h = [...w.habitos].sort((a, b) => a.ok / a.prev - b.ok / b.prev);
  if (w.treinos >= w.goal) bem.push(['dumbbell', `Bateu a meta de treinos: ${w.treinos} de ${w.goal}.`]);
  if (w.prs.length) bem.push(['trophy', w.prs.length === 1 ? `Recorde em ${w.prs[0].nome}.` : `${w.prs.length} recordes, incluindo ${w.prs[0].nome}.`]);
  w.metas.filter(x => x.s.feita).slice(0, 1).forEach(x => bem.push(['flag', `Meta batida: ${x.m.nome}.`]));
  if (w.km && w.km > w.kmAntes) bem.push(['run', `Correu ${fmtNum(w.km, 1)} km${w.kmAntes ? `, mais que os ${fmtNum(w.kmAntes, 1)} da semana anterior` : ''}.`]);
  if (varia !== null && varia <= -10) bem.push(['wallet', `Gastou ${-varia}% menos que a média no dia a dia.`]);
  if (w.comida.comMeta >= 4 && w.comida.prot >= w.comida.comMeta * 0.7) bem.push(['food', `Proteína em dia em ${w.comida.prot} de ${w.comida.comMeta} dias.`]);
  h.filter(x => x.prev >= 3 && x.ok / x.prev >= 0.8).slice(-2).reverse().forEach(x => bem.push(['repeat', `${x.h.nome}: ${x.ok} de ${n(x.prev, 'dia')}.`]));
  if (w.tarefas.feitas >= 3 && !w.tarefas.atrasadas.length) bem.push(['check', `${w.tarefas.feitas} tarefas concluídas e nenhuma atrasada.`]);

  const add = (peso, icon, txt, dica, href, label) => aj.push({ peso, icon, txt, dica, href, label });
  if (w.acabou && w.treinos < w.goal) add(3 * (1 - w.treinos / w.goal) + 1, 'dumbbell', `${n(w.treinos, 'treino')} de ${w.goal}.`, 'Marque na agenda os dias e horários da próxima semana, como um compromisso.', '#/agenda', 'Abrir agenda');
  w.fin?.estouro.slice(0, 1).forEach(c => add(3, 'wallet', `${c.nome} passou ${M.brl(c.valor - c.limite)} do limite do mês.`, 'Segure essa categoria até virar o mês, ou aumente o limite se ele não era realista.', '#/financas', 'Ver finanças'));
  if (varia !== null && varia >= 25) add(2.2, 'wallet', `Gastou ${varia}% mais que a média no dia a dia.`, `Foram ${M.brl(w.fin.gasto)}, contra ${M.brl(w.fin.media)} de costume.`, '#/financas/lancamentos', 'Ver gastos');
  if (w.tarefas.atrasadas.length >= 2) add(1.5 + Math.min(1.5, w.tarefas.atrasadas.length * 0.2), 'check', `${w.tarefas.atrasadas.length} tarefas atrasadas.`, 'Decida agora: faça, mude a data ou apague o que já não importa.', '#/tarefas', 'Resolver');
  const meta = w.metas.filter(x => !x.s.ok).sort((a, b) => (a.s.pct - a.s.esperado) - (b.s.pct - b.s.esperado))[0];
  if (meta) add(2, 'flag', `${meta.m.nome} está atrás do ritmo.`, `${meta.s.texto[0].toUpperCase()}${meta.s.texto.slice(1)}.`, `#/meta/${meta.m.id}`, 'Ver meta');
  if (w.comida.comMeta >= 3 && w.comida.prot < w.comida.comMeta * 0.5) add(1.8, 'food', `Proteína abaixo da meta em ${n(w.comida.comMeta - w.comida.prot, 'dia')}.`, 'Coloque uma fonte de proteína no café da manhã ou no lanche.', '#/comida/semana', 'Ver semana');
  else if (F.target() && !F.target().falta && w.acabou && w.comida.dias < 4) add(1, 'food', `Alimentação registrada em ${n(w.comida.dias, 'dia')}.`, 'Salve seus cafés e almoços de sempre como pratos: registrar vira um toque.', '#/comida', 'Abrir');
  const f = h[0]; if (f && dias >= 4 && f.prev >= 3 && f.ok / f.prev < 0.5) add(1.6, 'repeat', `${f.h.nome}: ${f.ok} de ${n(f.prev, 'dia')}.`, 'Diminua os dias ou encaixe logo depois de algo que você já faz.', '#/habitos', 'Ajustar');
  return { bem: bem.slice(0, 4), ajustar: aj.sort((a, b) => b.peso - a.peso).slice(0, 3) };
}

/** Semana a revisar agora: a atual no domingo, a anterior de segunda a quarta. Senão, null. */
export function pendingReview() {
  const today = todayStr(), wd = parseDate(today).getDay(), ws = wd === 0 ? weekStart() : wd <= 3 ? addDays(weekStart(), -7) : null;
  return ws && !db.get('Revisoes', ws) && !isEmpty(weekData(ws)) ? ws : null;
}
/** Guarda a revisão. Cada prioridade vira tarefa para a sexta-feira da semana seguinte. */
export function saveReview(ws, nota, prioridades) {
  const old = db.get('Revisoes', ws), velhas = old?.itens || [], sexta = addDays(ws, 11);
  const itens = prioridades.map(p => p.trim()).filter(Boolean).map(titulo => {
    const ja = velhas.find(v => v.titulo === titulo); if (ja && db.get('Tarefas', ja.id)) return ja;
    const t = db.put('Tarefas', { id: uid(), titulo, data: sexta, hora: '', repete: '', feito_em: '', proxima_id: '', observacao: 'Prioridade da semana' }, { silent: true }); return { id: t.id, titulo };
  });
  // prioridade trocada antes de ser feita: a tarefa antiga sai junto
  velhas.filter(v => !itens.some(i => i.id === v.id)).forEach(v => { const t = db.get('Tarefas', v.id); if (t && !t.feito_em) db.remove('Tarefas', v.id); });
  return db.put('Revisoes', { id: ws, data: todayStr(), nota: nota.trim(), itens });
}

export function review(main, nav, arg = '') {
  const today = todayStr(), wd = parseDate(today).getDay();
  let ws = /^\d{4}-\d{2}-\d{2}$/.test(arg) ? weekStart(arg) : pendingReview() || (wd === 0 || wd > 3 ? weekStart() : addDays(weekStart(), -7));
  const draw = () => {
    const w = weekData(ws), { bem, ajustar } = insights(w), r = db.get('Revisoes', ws), ant = db.get('Revisoes', addDays(ws, -7)), futuro = ws >= weekStart();
    const nws = addDays(ws, 7), prox = addDays(nws, 6) >= today ? span(nws > today ? nws : today, addDays(nws, 6)).flatMap(d => dayItems(d).filter(i => i.tipo !== 'treino' && i.ref.observacao !== 'Prioridade da semana').map(i => ({ d, i }))) : [];
    const dif = w.fin?.media ? pct(w.fin.gasto, w.fin.media) : null, K = [
      [`${w.treinos}<small>/${w.goal}</small>`, 'treinos'], ...(w.km ? [[`${fmtNum(w.km, 1)}<small>km</small>`, 'de corrida']] : []),
      ...(w.fin ? [[M.brl(w.fin.gasto, { cents: false }).replace('R$ ', ''), `reais no dia a dia${dif !== null && w.acabou ? `, ${dif > 0 ? '+' : dif < 0 ? '−' : ''}${Math.abs(dif)}%` : ''}`]] : []),
      ...(w.comida.dias ? [[fmtNum(w.comida.kcal, 0), `kcal por dia${w.comida.meta ? `, meta ${fmtNum(w.comida.meta, 0)}` : ''}`]] : []),
      ...(w.hPrev ? [[`${Math.round(w.hOk / w.hPrev * 100)}<small>%</small>`, 'dos hábitos']] : []), ...(w.tarefas.feitas ? [[w.tarefas.feitas, w.tarefas.feitas === 1 ? 'tarefa feita' : 'tarefas feitas']] : []),
      ...(w.peso !== null ? [[`${w.peso > 0 ? '+' : w.peso < 0 ? '−' : ''}${fmtNum(Math.abs(w.peso), 1)}<small>kg</small>`, 'na balança']] : [])];
    main.innerHTML = `<div class="month-nav"><button class="icon-btn" data-w="-7" aria-label="Semana anterior">${ic('back')}</button><span class="center"><span class="h2" style="font-size:1.35rem;text-transform:none">${weekLabel(ws)}</span></span><button class="icon-btn" data-w="7" aria-label="Próxima semana" ${futuro ? 'disabled style="opacity:.25"' : ''}>${ic('chev')}</button></div>
      ${ant?.itens?.length ? `<div class="sec"><h2>Você queria</h2></div><div class="list">${ant.itens.map(i => { const t = db.get('Tarefas', i.id), ok = !!t?.feito_em; return `<div class="li task ${ok ? 'off' : ''}"><button class="tick ${ok ? 'on' : ''}" data-tick="${i.id}" ${t ? '' : 'disabled'} aria-label="${esc(i.titulo)}">${ic('check')}</button><span class="li-main"><span class="li-title">${esc(i.titulo)}</span></span></div>`; }).join('')}</div>` : ''}
      ${isEmpty(w) ? '<p class="empty">Nada registrado nesta semana.</p>' : `<div class="kpis ${K.length % 3 === 1 || K.length === 2 ? 'two fill' : ''}">${K.map(([v, l]) => `<div class="kpi"><span class="v">${v}</span><span class="l">${l}</span></div>`).join('')}</div>
        ${bem.length ? `<div class="sec"><h2>Foi bem</h2></div><div class="list">${bem.map(([i, t]) => `<div class="li"><span class="icontile soft">${ic(i, 'sm')}</span><span class="li-main wrap">${esc(t)}</span></div>`).join('')}</div>` : ''}
        ${ajustar.length ? `<div class="sec"><h2>Vale ajustar</h2></div>${ajustar.map(a => `<section class="card tight"><div class="row top-a" style="gap:12px"><span class="icontile warn">${ic(a.icon, 'sm')}</span><div class="grow"><b>${esc(a.txt)}</b><p class="small muted">${esc(a.dica)}</p></div></div><a class="btn soft sm" href="${a.href}">${a.label}</a></section>`).join('')}` : `<p class="small muted center">${w.acabou ? 'Nada pedindo ajuste. Repita a receita.' : 'Nada pedindo ajuste até aqui.'}</p>`}`}
      ${prox.length ? `<div class="sec"><h2>${nws > today ? 'Na próxima semana' : 'Nesta semana'}</h2></div><div class="list">${prox.slice(0, 8).map(({ d, i }) => `<div class="li slim"><span class="li-main"><span class="li-title">${esc(i.titulo)}</span><span class="li-sub">${esc(fmtDate(d))}${i.hora ? ` · ${i.hora}` : ''}</span></span></div>`).join('')}</div>${prox.length > 8 ? `<p class="tiny faint center">e mais ${prox.length - 8} na agenda</p>` : ''}` : ''}
      <div class="sec"><h2>Prioridades da próxima</h2></div><section class="card">
        ${[0, 1, 2].map(i => `<input id="pr${i}" value="${esc(r?.itens?.[i]?.titulo || '')}" placeholder="${['A mais importante', 'Segunda', 'Terceira'][i]}" aria-label="Prioridade ${i + 1}">`).join('')}
        <label>Anotação<textarea id="nota" rows="2" placeholder="O que você quer lembrar desta semana">${esc(r?.nota || '')}</textarea></label>
        <button class="btn primary big block" data-act="save">${ic('check', 'sm')} ${r ? 'Atualizar revisão' : 'Fechar a semana'}</button><p class="tiny muted">As prioridades viram tarefas para sexta-feira, ${fmtDate(addDays(ws, 11), false)}.</p></section>`;
  };
  main.onclick = e => {
    const g = k => e.target.closest(`[data-${k}]`)?.dataset[k];
    if (g('w')) { ws = addDays(ws, +g('w')); draw(); window.scrollTo(0, 0); }
    if (g('tick')) { L.toggleTask(g('tick')); draw(); }
    if (g('act') === 'save') { saveReview(ws, $('#nota', main).value, [0, 1, 2].map(i => $('#pr' + i, main).value)); haptic([30, 60, 30]); toast('Semana fechada'); nav('#/'); }
  };
  draw();
  return { title: 'Revisão da semana', refresh: () => { if (!['nota', 'pr0', 'pr1', 'pr2'].some(i => { const x = $('#' + i, main); return x && x.value !== x.defaultValue; })) draw(); } };
}

/** Linha na tela Áreas. */
export function reviewArea() {
  const p = pendingReview(), ult = db.all('Revisoes').map(r => r.id).sort().pop();
  return { v: p ? 'Fazer' : ult ? 'Feita' : '–', sub: p ? weekLabel(p) : ult ? `última: ${weekLabel(ult)}` : 'aos domingos' };
}
