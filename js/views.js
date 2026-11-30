// Telas: início, histórico, rotinas, progresso, exercícios, corridas e ajustes.
import * as db from './db.js';
import * as stats from './stats.js';
import * as sync from './sync.js';
import { startWorkout, newPastWorkout } from './session.js';
import { GROUPS } from './exercises.js';
import {
  esc, $, $$, uid, num, todayStr, addDays, weekStart, parseDate, fmtDate, fmtKg, fmtNum, fmtTon, fmtDuration, parseDuration,
  fmtPace, relDay, e1rm, isWork, MONTHS, lsGet, lsSet, download, SET_TYPES, nowLocal,
} from './util.js';
import { toast, modal, confirmBox, promptBox, choose, pickExercise, editExercise, lineChart, hbars, vbars } from './ui.js';

const setsSummary = sets => sets.filter(s => isWork(s.tipo)).map(s => `${fmtNum(s.peso ?? 0, 2)}×${s.reps ?? '–'}`).join(' · ');

function treinoCard(t) {
  const ss = stats.seriesOf(t.id);
  const work = ss.filter(s => isWork(s.tipo));
  const vol = work.reduce((a, s) => a + (s.peso || 0) * (s.reps || 0), 0);
  const exs = [...new Set(ss.map(s => s.exercicio_nome))];
  return `<a class="card link" href="#/treino/${t.id}">
    <div class="row between"><b>${esc(t.rotina_nome || 'Treino livre')}</b><span class="muted small">${esc(fmtDate(t.data))}</span></div>
    <div class="muted small">${work.length} séries · ${fmtTon(vol)}${!t.fim && t.inicio ? ' · <span class="tag">em andamento</span>' : ''}</div>
    ${exs.length ? `<div class="small clamp">${esc(exs.join(', '))}</div>` : ''}
  </a>`;
}

/* ---------------- Início ---------------- */

export function home(main, nav) {
  const active = stats.activeTreino();
  const next = stats.nextRoutine();
  const ws = weekStart();
  const week = stats.summary(ws);
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const trainedDays = new Set(db.all('Treinos').map(t => t.data));
  const runDays = new Set(db.all('Corridas').map(c => c.data));
  const rec = stats.groupRecency();
  const stale = rec.filter(r => r.dias !== null && r.dias >= 7);
  const recent = stats.treinos().slice(0, 3);
  const st = sync.getStatus();

  main.innerHTML = `
    ${!sync.isConfigured() ? `<a class="card warn link" href="#/ajustes"><b>Conecte sua planilha</b><div class="small">Seus treinos estão salvos só neste aparelho. Toque para configurar a sincronização com o Google Sheets.</div></a>` : ''}
    ${active ? `<a class="card accent link" href="#/treino/${active.id}"><div class="small">Treino em andamento</div><div class="h2">${esc(active.rotina_nome || 'Treino livre')} →</div></a>` : `
    <button class="btn primary block big" data-act="start">${next ? `Iniciar: ${esc(next.nome)}` : 'Iniciar treino'}</button>
    <button class="btn block" data-act="choose">Escolher outra rotina ou treino livre</button>`}

    <section class="card">
      <div class="row between"><h3>Esta semana</h3><span class="muted small">${week.dias} dia(s)</span></div>
      <div class="week">${days.map(d => `<div class="wd ${trainedDays.has(d) ? 'on' : ''} ${runDays.has(d) ? 'run' : ''} ${d === todayStr() ? 'today' : ''}">
        <small>${['S', 'T', 'Q', 'Q', 'S', 'S', 'D'][days.indexOf(d)]}</small><span>${parseDate(d).getDate()}</span></div>`).join('')}</div>
      <div class="grid3">
        <div class="stat"><b>${week.sets}</b><small>séries válidas</small></div>
        <div class="stat"><b>${fmtTon(week.volume)}</b><small>volume</small></div>
        <div class="stat"><b>${fmtNum(week.km, 1)}</b><small>km corridos</small></div>
      </div>
    </section>

    ${stale.length ? `<section class="card"><h3>Grupos parados</h3>
      <div class="chips">${stale.map(r => `<span class="chip warn">${esc(r.grupo)} · ${r.dias}d</span>`).join('')}</div></section>` : ''}

    <div class="row gap">
      <a class="btn grow" href="#/corrida/nova">🏃 Registrar corrida</a>
      <button class="btn grow" data-act="past">📅 Lançar treino passado</button>
    </div>

    <h3 class="section">Últimos treinos</h3>
    ${recent.map(treinoCard).join('') || '<p class="empty">Nenhum treino ainda. Bora começar! 💪</p>'}
    ${st.pending ? `<p class="muted small center">${st.pending} alteração(ões) aguardando envio para a planilha</p>` : ''}`;

  main.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'start') nav(`#/treino/${startWorkout(next).id}`);
    if (act === 'choose') {
      const rots = db.all('Rotinas').sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
      const pick = await choose('Qual treino?', [
        ...rots.map(r => ({ html: `<b>${esc(r.nome)}</b><small>${(r.itens || []).length} exercícios</small>`, value: r.id })),
        { html: '<b>Treino livre</b><small>monte na hora</small>', value: '__free' },
        { html: '<b>+ Nova rotina</b>', value: '__new' },
      ]);
      if (pick === '__free') nav(`#/treino/${startWorkout(null).id}`);
      else if (pick === '__new') nav('#/rotina/nova');
      else if (pick) nav(`#/treino/${startWorkout(db.get('Rotinas', pick)).id}`);
    }
    if (act === 'past') {
      const d = await modal({
        title: 'Lançar treino passado',
        body: `<label>Data<input type="date" id="pd" value="${addDays(todayStr(), -1)}" max="${todayStr()}"></label>`,
        actions: [{ label: 'Cancelar', value: null }, { label: 'Continuar', cls: 'primary', value: dl => $('#pd', dl).value }],
      });
      if (d) nav(`#/treino/${newPastWorkout(d).id}`);
    }
  };
  return { title: 'Diário de Treino', refresh: () => home(main, nav) };
}

/* ---------------- Histórico ---------------- */

export function history(main, nav, params) {
  let [y, m] = (params.mes || todayStr().slice(0, 7)).split('-').map(Number);
  let selected = params.dia || null;

  function draw() {
    const mes = `${y}-${String(m).padStart(2, '0')}`;
    const ts = stats.treinos().filter(t => t.data.startsWith(mes));
    const runs = db.all('Corridas').filter(c => c.data.startsWith(mes));
    const byDay = new Set(ts.map(t => t.data)), runDay = new Set(runs.map(r => r.data));
    const first = new Date(y, m - 1, 1);
    const offset = (first.getDay() + 6) % 7;
    const nDays = new Date(y, m, 0).getDate();
    const cells = [];
    for (let i = 0; i < offset; i++) cells.push('<span></span>');
    for (let d = 1; d <= nDays; d++) {
      const ds = `${mes}-${String(d).padStart(2, '0')}`;
      cells.push(`<button class="cal-d ${byDay.has(ds) ? 'on' : ''} ${runDay.has(ds) ? 'run' : ''} ${ds === todayStr() ? 'today' : ''} ${ds === selected ? 'sel' : ''}" data-d="${ds}">${d}</button>`);
    }
    const list = selected ? ts.filter(t => t.data === selected) : ts;
    const runList = selected ? runs.filter(r => r.data === selected) : [];
    const sum = stats.summary(`${mes}-01`, `${mes}-31`);
    main.innerHTML = `
      <section class="card">
        <div class="row between">
          <button class="icon-btn" data-nav="-1" aria-label="Mês anterior">‹</button>
          <h3>${MONTHS[m - 1]} ${y}</h3>
          <button class="icon-btn" data-nav="1" aria-label="Próximo mês">›</button>
        </div>
        <div class="cal"><small>S</small><small>T</small><small>Q</small><small>Q</small><small>S</small><small>S</small><small>D</small>${cells.join('')}</div>
        <div class="legend small muted"><span class="dot-l on"></span>musculação <span class="dot-l run"></span>corrida</div>
        <div class="grid3">
          <div class="stat"><b>${sum.treinos}</b><small>treinos</small></div>
          <div class="stat"><b>${sum.sets}</b><small>séries</small></div>
          <div class="stat"><b>${fmtNum(sum.km, 1)}</b><small>km</small></div>
        </div>
      </section>
      <div class="row between"><h3 class="section">${selected ? esc(fmtDate(selected)) : 'Treinos do mês'}</h3>
        ${selected ? '<button class="btn small ghost" data-act="all">ver mês</button>' : ''}</div>
      ${list.map(treinoCard).join('')}
      ${runList.map(r => `<a class="card link" href="#/corrida/${r.id}">🏃 ${fmtNum(r.distancia_km, 2)} km · ${fmtDuration(r.duracao_seg)}</a>`).join('')}
      ${!list.length && !runList.length ? '<p class="empty">Nada registrado.</p>' : ''}
      ${selected ? `<button class="btn block" data-act="add">+ Lançar treino em ${esc(fmtDate(selected, false))}</button>` : ''}`;
  }

  main.onclick = e => {
    const n = e.target.closest('[data-nav]')?.dataset.nav;
    if (n) { m += Number(n); if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } selected = null; draw(); return; }
    const d = e.target.closest('[data-d]')?.dataset.d;
    if (d) { selected = selected === d ? null : d; draw(); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'all') { selected = null; draw(); }
    if (act === 'add') nav(`#/treino/${newPastWorkout(selected).id}`);
  };
  draw();
  return { title: 'Histórico', refresh: draw };
}

/* ---------------- Rotinas ---------------- */

export function routines(main, nav) {
  const draw = () => {
    const rots = db.all('Rotinas').sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
    const next = stats.nextRoutine();
    main.innerHTML = `
      <p class="muted small">As rotinas são feitas em sequência; a próxima sugerida aparece no início.</p>
      ${rots.map((r, i) => `<div class="card">
        <div class="row between">
          <a href="#/rotina/${r.id}" class="grow"><b>${esc(r.nome)}</b>${next?.id === r.id ? ' <span class="tag">próxima</span>' : ''}
            <div class="muted small clamp">${(r.itens || []).map(it => esc(stats.exercise(it.exId)?.nome || it.nome || '?')).join(', ') || 'sem exercícios'}</div></a>
          <div class="col">
            ${i > 0 ? `<button class="icon-btn" data-up="${r.id}" aria-label="Subir">↑</button>` : ''}
            ${i < rots.length - 1 ? `<button class="icon-btn" data-down="${r.id}" aria-label="Descer">↓</button>` : ''}
          </div>
        </div>
        <button class="btn small block" data-start="${r.id}">Iniciar</button>
      </div>`).join('') || '<p class="empty">Nenhuma rotina. Crie as suas (ex.: Treino A, B, C…).</p>'}
      <a class="btn primary block" href="#/rotina/nova">+ Nova rotina</a>`;
  };
  main.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.start) { nav(`#/treino/${startWorkout(db.get('Rotinas', b.dataset.start)).id}`); return; }
    const id = b.dataset.up || b.dataset.down; if (!id) return;
    const rots = db.all('Rotinas').sort((a, c) => (a.ordem ?? 0) - (c.ordem ?? 0));
    const i = rots.findIndex(r => r.id === id), j = b.dataset.up ? i - 1 : i + 1;
    [rots[i], rots[j]] = [rots[j], rots[i]];
    rots.forEach((r, k) => { if (r.ordem !== k + 1) db.put('Rotinas', { id: r.id, ordem: k + 1 }, { silent: true }); });
    draw();
  };
  draw();
  return { title: 'Rotinas', refresh: draw };
}

export function routineEdit(main, nav, id) {
  const isNew = id === 'nova';
  const src = isNew ? null : db.get('Rotinas', id);
  if (!isNew && !src) { main.innerHTML = '<p class="empty">Rotina não encontrada.</p>'; return {}; }
  const r = src ? JSON.parse(JSON.stringify(src)) : { id: uid(), nome: '', itens: [], ordem: db.all('Rotinas').length + 1 };
  r.itens = r.itens || [];

  const draw = () => {
    main.innerHTML = `
      <label>Nome da rotina<input id="r-nome" value="${esc(r.nome)}" placeholder="Ex.: Treino A — Peito e tríceps"></label>
      ${r.itens.map((it, i) => {
        const ex = stats.exercise(it.exId);
        return `<div class="card" data-i="${i}">
          <div class="row between"><b>${i + 1}. ${esc(ex?.nome || it.nome || '?')}</b>
            <div class="row">
              ${i > 0 ? `<button class="icon-btn" data-act="up" aria-label="Subir">↑</button>` : ''}
              ${i < r.itens.length - 1 ? `<button class="icon-btn" data-act="down" aria-label="Descer">↓</button>` : ''}
              <button class="icon-btn" data-act="del" aria-label="Remover">✕</button></div></div>
          <div class="grid3">
            <label>Séries<input data-f="series" inputmode="numeric" value="${esc(it.series ?? 3)}"></label>
            <label>Reps<input data-f="reps" value="${esc(it.reps ?? '8-12')}"></label>
            <label>Descanso (s)<input data-f="descanso" inputmode="numeric" value="${esc(it.descanso ?? '')}" placeholder="${lsGet('cfg', {}).rest || 90}"></label>
          </div></div>`;
      }).join('')}
      <button class="btn block" data-act="add">+ Adicionar exercício</button>
      <button class="btn primary block" data-act="save">Salvar rotina</button>
      ${isNew ? '' : '<button class="btn danger ghost block" data-act="remove">Excluir rotina</button>'}`;
  };
  const readInputs = () => {
    r.nome = $('#r-nome', main)?.value.trim() ?? r.nome;
    $$('[data-i]', main).forEach(card => {
      const it = r.itens[+card.dataset.i];
      $$('[data-f]', card).forEach(inp => { it[inp.dataset.f] = inp.dataset.f === 'reps' ? inp.value.trim() : num(inp.value); });
    });
  };
  main.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
    readInputs();
    const i = +e.target.closest('[data-i]')?.dataset.i;
    if (act === 'add') { const exId = await pickExercise(); if (exId) { r.itens.push({ exId, series: 3, reps: '8-12', descanso: null }); draw(); } }
    if (act === 'up' || act === 'down') { const j = act === 'up' ? i - 1 : i + 1; [r.itens[i], r.itens[j]] = [r.itens[j], r.itens[i]]; draw(); }
    if (act === 'del') { r.itens.splice(i, 1); draw(); }
    if (act === 'save') {
      if (!r.nome) { toast('Dê um nome à rotina'); return; }
      db.put('Rotinas', { id: r.id, nome: r.nome, ordem: r.ordem, itens: r.itens.map(it => ({ ...it, nome: stats.exercise(it.exId)?.nome })) });
      toast('Rotina salva'); nav('#/rotinas');
    }
    if (act === 'remove' && await confirmBox(`Excluir a rotina "${r.nome}"? Os treinos já feitos continuam no histórico.`, 'Excluir', true)) {
      db.remove('Rotinas', r.id); nav('#/rotinas');
    }
  };
  draw();
  return { title: isNew ? 'Nova rotina' : 'Editar rotina' };
}

/* ---------------- Progresso ---------------- */

export function progress(main, nav) {
  let period = lsGet('period', 30);
  const draw = () => {
    const from = addDays(todayStr(), -(period - 1));
    const sum = stats.summary(from);
    const groups = Object.entries(sum.groups).sort((a, b) => b[1].sets - a[1].sets);
    const weeks = stats.weeklyCounts(8, weekStart);
    const prs = stats.recentPRs(from).slice(0, 10);
    const rec = stats.groupRecency();
    // exercícios feitos no período, mais recentes primeiro
    const tmap = new Map(db.all('Treinos').map(t => [t.id, t.data]));
    const exLast = new Map();
    db.all('Series').forEach(s => { const d = tmap.get(s.treino_id); if (d && (!exLast.has(s.exercicio_id) || d > exLast.get(s.exercicio_id).d)) exLast.set(s.exercicio_id, { d, nome: s.exercicio_nome }); });
    const exList = [...exLast.entries()].sort((a, b) => b[1].d.localeCompare(a[1].d)).slice(0, 25);
    const perWeek = period / 7;
    main.innerHTML = `
      <div class="seg">${[7, 30, 90, 365].map(p => `<button class="${p === period ? 'on' : ''}" data-p="${p}">${p === 365 ? '1 ano' : p + ' dias'}</button>`).join('')}</div>
      <div class="grid3">
        <div class="stat"><b>${sum.treinos}</b><small>treinos</small></div>
        <div class="stat"><b>${sum.sets}</b><small>séries válidas</small></div>
        <div class="stat"><b>${fmtTon(sum.volume)}</b><small>volume</small></div>
      </div>
      <section class="card"><h3>Séries por grupo muscular</h3>
        <p class="muted small">Média por semana entre parênteses.</p>
        ${groups.length ? hbars(groups.map(([g, v]) => ({ label: g, value: v.sets, text: `${v.sets} (${fmtNum(v.sets / perWeek, 1)})` }))) : '<p class="muted small">Sem séries no período.</p>'}
      </section>
      <section class="card"><h3>Treinos por semana</h3>
        ${vbars(weeks.map(w => ({ label: fmtDate(w.ws, false), value: w.treinos })))}
      </section>
      <section class="card"><h3>Último treino de cada grupo</h3>
        <div class="chips">${rec.map(r => `<span class="chip ${r.dias === null ? '' : r.dias >= 7 ? 'warn' : 'ok'}">${esc(r.grupo)} · ${r.dias === null ? 'nunca' : r.dias === 0 ? 'hoje' : r.dias + 'd'}</span>`).join('')}</div>
      </section>
      <section class="card"><h3>Recordes no período</h3>
        ${prs.length ? `<ul class="plain">${prs.map(p => `<li><a href="#/exercicio/${encodeURIComponent(p.exId)}">🏆 ${esc(p.nome)}</a><br><span class="muted small">${esc(fmtDate(p.data))} · ${fmtKg(p.s.peso)} × ${p.s.reps} → 1RM est. ${fmtNum(p.v, 1)} kg (+${fmtNum(p.v - p.prev, 1)})</span></li>`).join('')}</ul>` : '<p class="muted small">Nenhum recorde novo no período.</p>'}
      </section>
      <div class="row between"><h3 class="section">Exercícios</h3><a class="btn small ghost" href="#/exercicios">Biblioteca</a></div>
      ${exList.map(([id, v]) => `<a class="card link row between" href="#/exercicio/${encodeURIComponent(id)}"><span>${esc(stats.exercise(id)?.nome || v.nome)}</span><span class="muted small">${esc(relDay(v.d))}</span></a>`).join('') || '<p class="empty">Os exercícios que você fizer aparecem aqui.</p>'}`;
  };
  main.onclick = e => { const p = e.target.closest('[data-p]')?.dataset.p; if (p) { period = +p; lsSet('period', period); draw(); } };
  draw();
  return { title: 'Progresso', refresh: draw };
}

export function library(main, nav) {
  let group = '';
  const draw = () => {
    const all = [...stats.exercises().values()].filter(e => !group || e.grupo === group).sort((a, b) => a.nome.localeCompare(b.nome));
    main.innerHTML = `
      <div class="chips scroll-x"><button class="chip ${!group ? 'on' : ''}" data-g="">Todos</button>${GROUPS.map(g => `<button class="chip ${g === group ? 'on' : ''}" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div>
      <button class="btn block" data-act="new">+ Criar exercício</button>
      ${all.map(e => `<a class="card link row between" href="#/exercicio/${encodeURIComponent(e.id)}"><span>${esc(e.nome)}${e.builtin ? '' : ' <span class="tag">meu</span>'}</span><span class="muted small">${esc(e.grupo)}</span></a>`).join('')}`;
  };
  main.onclick = async e => {
    const g = e.target.closest('[data-g]'); if (g) { group = g.dataset.g; draw(); return; }
    if (e.target.closest('[data-act="new"]')) { const ex = await editExercise({ grupo: group || 'Peito', equipamento: 'Halter' }); if (ex) draw(); }
  };
  draw();
  return { title: 'Exercícios', refresh: draw };
}

export function exerciseDetail(main, nav, id) {
  const draw = () => {
    const ex = stats.exercise(id);
    const hist = stats.historyOf(id);
    const name = ex?.nome || hist[0]?.sets[0]?.exercicio_nome || 'Exercício';
    const best = stats.bestOf(hist.flatMap(h => h.sets));
    const points = hist.slice().reverse().map(h => ({ x: fmtDate(h.treino.data, false), y: stats.bestOf(h.sets).e1rm })).filter(p => p.y);
    main.innerHTML = `
      <div class="card">
        <div class="h2">${esc(name)}</div>
        <div class="muted small">${esc(ex?.grupo || '')} · ${esc(ex?.equipamento || '')}${ex && !ex.builtin ? ' · <button class="link-btn" data-act="edit">editar</button>' : ''}</div>
        <div class="grid3">
          <div class="stat"><b>${best.e1rm ? fmtNum(best.e1rm, 1) : '–'}</b><small>1RM est. (kg)</small></div>
          <div class="stat"><b>${best.peso ? fmtNum(best.peso, 2) : '–'}</b><small>maior carga</small></div>
          <div class="stat"><b>${hist.length}</b><small>sessões</small></div>
        </div>
        ${best.set ? `<div class="muted small">Melhor série: ${fmtKg(best.set.peso)} × ${best.set.reps}</div>` : ''}
      </div>
      <section class="card"><h3>Evolução do 1RM estimado</h3>${lineChart(points.slice(-30), { fmt: v => fmtNum(v, 0) })}</section>
      <h3 class="section">Histórico</h3>
      ${hist.map(h => `<a class="card link" href="#/treino/${h.treino.id}"><div class="row between"><b>${esc(fmtDate(h.treino.data))}</b><span class="muted small">${esc(h.treino.rotina_nome || '')}</span></div>
        <div class="small">${h.sets.map(s => `<span class="${isWork(s.tipo) ? '' : 'muted'}">${SET_TYPES[s.tipo]?.short !== 'V' ? `<small>${SET_TYPES[s.tipo]?.short || ''}</small> ` : ''}${fmtNum(s.peso ?? 0, 2)}×${s.reps ?? '–'}${s.rpe ? ` @${fmtNum(s.rpe, 1)}` : ''}</span>`).join(' · ')}</div></a>`).join('') || '<p class="empty">Ainda não feito.</p>'}
      ${ex && !ex.builtin ? '<button class="btn danger ghost block" data-act="del">Excluir exercício</button>' : ''}`;
  };
  main.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const ex = stats.exercise(id);
    if (act === 'edit') { await editExercise(ex); draw(); }
    if (act === 'del' && await confirmBox(`Excluir "${ex.nome}"? O histórico continua salvo.`, 'Excluir', true)) { db.remove('Exercicios', id); nav('#/exercicios'); }
  };
  draw();
  return { title: 'Exercício', refresh: draw };
}

/* ---------------- Corridas ---------------- */

export function runs(main, nav) {
  const draw = () => {
    const rs = db.all('Corridas').sort((a, b) => b.data.localeCompare(a.data));
    const best = stats.bestRuns();
    const month = todayStr().slice(0, 7);
    const kmMonth = rs.filter(r => r.data.startsWith(month)).reduce((a, r) => a + (r.distancia_km || 0), 0);
    const weeks = stats.weeklyCounts(8, weekStart);
    const bestCell = (b, label) => `<div class="stat"><b>${b ? fmtDuration(b.tempo) : '–'}</b><small>${label}${b ? `<br>${fmtPace(b.pace)}` : ''}</small></div>`;
    main.innerHTML = `
      <a class="btn primary block" href="#/corrida/nova">+ Registrar corrida</a>
      <section class="card"><h3>Melhores marcas</h3>
        <div class="grid3">${bestCell(best.k5, '5 km')}${bestCell(best.k10, '10 km')}${bestCell(best.k21, '21 km')}</div>
        <p class="muted small">Pelo melhor ritmo em corridas de pelo menos essa distância.</p></section>
      <section class="card"><h3>Km por semana</h3>${vbars(weeks.map(w => ({ label: fmtDate(w.ws, false), value: w.km, text: fmtNum(w.km, 1) })))}
        <p class="muted small">Neste mês: ${fmtNum(kmMonth, 1)} km</p></section>
      ${rs.map(r => `<a class="card link" href="#/corrida/${r.id}"><div class="row between"><b>${fmtNum(r.distancia_km, 2)} km</b><span class="muted small">${esc(fmtDate(r.data))}</span></div>
        <div class="muted small">${fmtDuration(r.duracao_seg)} · ${fmtPace(r.distancia_km ? r.duracao_seg / r.distancia_km : null)}${r.fc_media ? ` · ${r.fc_media} bpm` : ''}</div></a>`).join('') || '<p class="empty">Nenhuma corrida registrada.</p>'}`;
  };
  draw();
  return { title: 'Corridas', refresh: draw };
}

export function runEdit(main, nav, id) {
  const isNew = id === 'nova';
  const r = isNew ? { id: uid(), data: todayStr() } : db.get('Corridas', id);
  if (!r) { main.innerHTML = '<p class="empty">Corrida não encontrada.</p>'; return {}; }
  main.innerHTML = `
    <div class="card">
      <label>Data<input type="date" id="c-data" value="${esc(r.data)}"></label>
      <div class="grid2">
        <label>Distância (km)<input id="c-km" inputmode="decimal" value="${r.distancia_km ?? ''}" placeholder="5,0"></label>
        <label>Tempo (h:mm:ss)<input id="c-dur" inputmode="numeric" value="${r.duracao_seg ? fmtDuration(r.duracao_seg) : ''}" placeholder="28:30"></label>
        <label>FC média (bpm)<input id="c-fc" inputmode="numeric" value="${r.fc_media ?? ''}"></label>
        <label>Elevação (m)<input id="c-el" inputmode="numeric" value="${r.elevacao_m ?? ''}"></label>
      </div>
      <div class="muted small" id="c-pace"></div>
      <label>Observação<textarea id="c-obs" rows="3">${esc(r.observacao || '')}</textarea></label>
    </div>
    <button class="btn primary block" data-act="save">Salvar</button>
    ${isNew ? '' : '<button class="btn danger ghost block" data-act="del">Excluir corrida</button>'}`;
  const pace = () => {
    const km = num($('#c-km', main).value), s = parseDuration($('#c-dur', main).value);
    $('#c-pace', main).textContent = km && s ? `Ritmo: ${fmtPace(s / km)}` : '';
  };
  main.oninput = pace; pace();
  main.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'save') {
      const km = num($('#c-km', main).value), dur = parseDuration($('#c-dur', main).value);
      if (!km || !dur) { toast('Informe distância e tempo'); return; }
      db.put('Corridas', { id: r.id, data: $('#c-data', main).value || todayStr(), distancia_km: km, duracao_seg: dur,
        fc_media: num($('#c-fc', main).value), elevacao_m: num($('#c-el', main).value), observacao: $('#c-obs', main).value.trim() });
      toast('Corrida salva'); nav('#/corridas');
    }
    if (act === 'del' && await confirmBox('Excluir esta corrida?', 'Excluir', true)) { db.remove('Corridas', r.id); nav('#/corridas'); }
  };
  return { title: isNew ? 'Nova corrida' : 'Corrida' };
}

/* ---------------- Ajustes ---------------- */

function csv(rows, cols) {
  const q = v => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [cols.join(';'), ...rows.map(r => cols.map(c => q(typeof r[c] === 'number' ? String(r[c]).replace('.', ',') : r[c])).join(';'))].join('\n');
}

/** Link de configuração: #/conectar?url=...&token=... (gerado pelo script da planilha). */
export function connect(main, nav, params) {
  main.innerHTML = '<p class="empty">Conectando à planilha…</p>';
  (async () => {
    try {
      await sync.testConnection(params.url, params.token);
      lsSet('cfg', { ...lsGet('cfg', {}), url: params.url, token: params.token });
      sync.resetSince(); await sync.sync();
      toast('Planilha conectada ✅');
      nav('#/', true);
    } catch (err) {
      main.innerHTML = `<div class="card warn"><b>Não consegui conectar</b><p class="small">${esc(err.message)}</p><a class="btn block" href="#/ajustes">Abrir ajustes</a></div>`;
    }
  })();
  return { title: 'Conectar' };
}

let settingsHooked = false, redrawSettings = () => {};
export function settings(main, nav) {
  const draw = () => {
    const cfg = lsGet('cfg', {});
    const st = sync.getStatus();
    const stTxt = { ok: '✅ Sincronizado', syncing: '⏳ Sincronizando…', offline: '📴 Sem internet', error: `⚠️ ${st.msg}`, off: '— não configurado', idle: '' }[st.state] || '';
    main.innerHTML = `
      <section class="card"><h3>Planilha (Google Sheets)</h3>
        <p class="muted small">O jeito mais fácil é abrir no celular o link de conexão que o script da planilha mostra. Ou cole aqui a URL do App da Web (termina em <code>/exec</code>) e a chave.</p>
        <label>URL do script<input id="cf-url" value="${esc(cfg.url || '')}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
        <label>Chave<input id="cf-token" value="${esc(cfg.token || '')}" autocomplete="off"></label>
        <button class="btn primary block" data-act="save">Salvar e testar</button>
        <div class="small">${esc(stTxt)}${st.pending ? ` · ${st.pending} pendente(s)` : ''}${st.last ? `<br><span class="muted">Última sincronização: ${new Date(st.last).toLocaleString('pt-BR')}</span>` : ''}</div>
        <div class="row gap"><button class="btn small grow" data-act="sync">Sincronizar agora</button><button class="btn small grow" data-act="full">Baixar tudo de novo</button></div>
      </section>
      <section class="card"><h3>Treino</h3>
        <label>Descanso padrão (segundos)<input id="cf-rest" inputmode="numeric" value="${esc(cfg.rest || 90)}"></label>
        <label>Tema<select id="cf-theme">${[['auto', 'Automático (do celular)'], ['dark', 'Escuro'], ['light', 'Claro']].map(([v, l]) => `<option value="${v}" ${(cfg.theme || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </section>
      <section class="card"><h3>Exportar e backup</h3>
        <button class="btn block" data-act="csv">Exportar séries (CSV)</button>
        <button class="btn block" data-act="csvrun">Exportar corridas (CSV)</button>
        <button class="btn block" data-act="json">Baixar backup completo (JSON)</button>
        <label class="btn block">Restaurar backup (JSON)<input type="file" id="cf-import" accept="application/json,.json" hidden></label>
      </section>
      <section class="card"><h3>Este aparelho</h3>
        <p class="muted small">Apaga os dados guardados neste celular. O que já foi para a planilha não é afetado e volta na próxima sincronização.</p>
        <button class="btn danger ghost block" data-act="wipe">Apagar dados locais</button>
      </section>
      <p class="muted small center">Diário de Treino · v<span id="ver"></span></p>`;
    $('#ver', main).textContent = window.APP_VERSION || '';
  };

  main.onchange = e => {
    const cfg = lsGet('cfg', {});
    if (e.target.id === 'cf-rest') { cfg.rest = num(e.target.value) || 90; lsSet('cfg', cfg); }
    if (e.target.id === 'cf-theme') { cfg.theme = e.target.value; lsSet('cfg', cfg); window.applyTheme(); }
    if (e.target.id === 'cf-import') {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(async txt => {
        try {
          const data = JSON.parse(txt);
          if (!(await confirmBox('Restaurar este backup? Os registros dele serão mesclados aos atuais e enviados para a planilha.', 'Restaurar'))) return;
          db.importDump(data); toast('Backup restaurado'); sync.scheduleSoon();
        } catch { toast('Arquivo inválido'); }
      });
    }
  };
  main.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
    if (act === 'save') {
      const url = $('#cf-url', main).value.trim(), token = $('#cf-token', main).value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) { toast('A URL deve começar com https://script.google.com/'); return; }
      try {
        toast('Testando conexão…');
        await sync.testConnection(url, token);
        lsSet('cfg', { ...lsGet('cfg', {}), url, token });
        toast('Conectado! ✅'); sync.resetSince(); await sync.sync(); draw();
      } catch (err) { modal({ title: 'Não consegui conectar', body: `<p>${esc(err.message)}</p>`, actions: [{ label: 'OK', value: 1 }] }); }
    }
    if (act === 'sync') { await sync.sync(); draw(); }
    if (act === 'full') { sync.resetSince(); await sync.sync(); toast('Dados baixados da planilha'); draw(); }
    if (act === 'csv') {
      const tmap = new Map(db.all('Treinos').map(t => [t.id, t]));
      const rows = db.all('Series').filter(s => tmap.has(s.treino_id)).map(s => ({ ...s, treino: tmap.get(s.treino_id).rotina_nome, e1rm: e1rm(s.peso, s.reps) ? Math.round(e1rm(s.peso, s.reps) * 10) / 10 : '' }))
        .sort((a, b) => a.data.localeCompare(b.data) || a.treino_id.localeCompare(b.treino_id) || (a.ordem_exercicio - b.ordem_exercicio) || (a.ordem_serie - b.ordem_serie));
      download(`series-${todayStr()}.csv`, csv(rows, ['data', 'treino', 'exercicio_nome', 'grupo', 'ordem_serie', 'tipo', 'peso', 'reps', 'rpe', 'e1rm', 'observacao']), 'text/csv');
    }
    if (act === 'csvrun') download(`corridas-${todayStr()}.csv`, csv(db.all('Corridas'), ['data', 'distancia_km', 'duracao_seg', 'fc_media', 'elevacao_m', 'observacao']), 'text/csv');
    if (act === 'json') download(`backup-treinos-${todayStr()}.json`, JSON.stringify(db.dump()), 'application/json');
    if (act === 'wipe') {
      const pend = db.pendingCount();
      if (!(await confirmBox(pend ? `Há ${pend} alteração(ões) que ainda NÃO foram para a planilha e serão perdidas. Apagar mesmo assim?` : 'Apagar os dados deste aparelho?', 'Apagar', true))) return;
      const cfg = lsGet('cfg', {});
      await db.wipe(); lsSet('cfg', cfg); toast('Dados locais apagados'); await sync.sync(); draw();
    }
  };
  redrawSettings = draw;
  if (!settingsHooked) { settingsHooked = true; sync.onStatus(() => { if (location.hash === '#/ajustes' && !document.activeElement?.matches('input')) redrawSettings(); }); }
  draw();
  return { title: 'Ajustes' };
}
