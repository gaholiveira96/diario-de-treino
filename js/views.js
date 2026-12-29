// Telas: início, histórico, rotinas, progresso, exercícios, corridas e ajustes.
import * as db from './db.js';
import * as stats from './stats.js';
import * as sync from './sync.js';
import { startWorkout, newPastWorkout } from './session.js';
import { GROUPS } from './exercises.js';
import {
  esc, $, $$, uid, num, todayStr, addDays, weekStart, parseDate, fmtDate, fmtKg, fmtNum, fmtTon, fmtDuration, parseDuration,
  fmtPace, relDay, e1rm, isWork, MONTHS, lsGet, lsSet, download, SET_TYPES, ic, fmtLong, WEEKDAY_SHORT, fmtSet, parseTempo,
} from './util.js';
import { toast, modal, confirmBox, choose, pickExercise, editExercise, lineChart, hbars, vbars, ring } from './ui.js';
import { progressSwitch, homeBodyCard, medidaSheet } from "./body.js";
import { category } from './money.js';
import { hasPin, setPin, removePin } from './lock.js';

const goal = () => Number(lsGet('cfg', {}).goal || 5);
const routinesSorted = () => db.all('Rotinas').sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
const routineGroups = r => [...new Set((r.itens || []).map(it => stats.exercise(it.exId)?.grupo).filter(Boolean))];
const routineSets = r => (r.itens || []).reduce((a, it) => a + (Number(it.series) || 3), 0);
const kpi = (v, l, cls = '') => `<div class="kpi ${cls}"><span class="v">${v}</span><span class="l">${esc(l)}</span></div>`;
const datetile = (d, cls = 'accent') => `<span class="datetile ${cls}"><b>${parseDate(d).getDate()}</b><small>${WEEKDAY_SHORT[parseDate(d).getDay()]}</small></span>`;
const initials = s => String(s || '?').split(/\s+/).filter(w => w.length > 2).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

function treinoLi(t) {
  const ss = stats.seriesOf(t.id);
  const work = ss.filter(s => isWork(s.tipo));
  const vol = work.reduce((a, s) => a + (s.peso || 0) * (s.reps || 0), 0);
  const exs = [...new Set(ss.map(s => s.exercicio_nome))];
  const live = !t.fim && t.inicio;
  return `<a class="li" href="#/treino/${t.id}">
    ${datetile(t.data)}
    <span class="li-main"><span class="li-title">${esc(t.rotina_nome || 'Treino livre')}</span>
      <span class="li-sub">${work.length} séries · ${fmtTon(vol)}${exs.length ? ' · ' + esc(exs.join(', ')) : ''}</span></span>
    <span class="li-trail">${live ? '<span class="badge accent">ao vivo</span>' : ''}${ic('chev', 'sm')}</span></a>`;
}
const isStrava = r => r.origem === 'strava';
function runLi(r) {
  return `<a class="li" href="#/corrida/${r.id}">
    ${datetile(r.data, 'run')}
    <span class="li-main"><span class="li-title">${fmtNum(r.distancia_km, 2)} km${r.nome ? ` <span class="muted" style="font-weight:500">· ${esc(r.nome)}</span>` : ''}</span>
      <span class="li-sub">${fmtDuration(r.duracao_seg)} · ${fmtPace(r.distancia_km ? r.duracao_seg / r.distancia_km : null)}${r.fc_media ? ` · ${r.fc_media} bpm` : ''}</span></span>
    <span class="li-trail">${isStrava(r) ? '<span class="badge strava">Strava</span>' : ''}${ic('chev', 'sm')}</span></a>`;
}

/** Corridas lançadas à mão que parecem ser a mesma de uma importada do Strava (mesmo dia, distância parecida). */
function duplicates() {
  const ignored = new Set(db.getMeta('dupIgnore', []));
  const all = db.all('Corridas');
  const strava = all.filter(isStrava);
  return all.filter(m => !isStrava(m) && !ignored.has(m.id)).map(m => {
    const s = strava.find(x => x.data === m.data && Math.abs((x.distancia_km || 0) - (m.distancia_km || 0)) <= Math.max(0.3, (m.distancia_km || 0) * 0.1));
    return s ? { manual: m, strava: s } : null;
  }).filter(Boolean);
}

/* ---------------- Folha "Treinar" (botão central) ---------------- */

async function pastWorkout(nav, date) {
  const d = date || await modal({
    title: 'Treino de outro dia',
    body: `<p class="muted small">Para registrar um treino que você já fez e não lançou na hora.</p>
      <label>Data<input type="date" id="pd" value="${addDays(todayStr(), -1)}" max="${todayStr()}"></label>`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Continuar', cls: 'primary', value: dl => $('#pd', dl).value }],
  });
  if (d) nav(`#/treino/${newPastWorkout(d).id}`);
}

export async function trainSheet(nav) {
  const next = stats.nextRoutine();
  const rots = routinesSorted().filter(r => r.id !== next?.id);
  const opts = [
    ...(next ? [{ cls: 'feature', icon: 'play', label: next.nome, sub: `Próximo da sequência · ${(next.itens || []).length} exercícios`, value: 'r:' + next.id }] : []),
    ...(rots.length ? [{ sep: 'Outras rotinas' }] : []),
    ...rots.map(r => ({ icon: 'list', label: r.nome, sub: `${(r.itens || []).length} exercícios · ${routineGroups(r).slice(0, 3).join(', ')}`, value: 'r:' + r.id })),
    { sep: next || rots.length ? 'Ou' : 'Começar' },
    { icon: 'plus', tile: next ? '' : 'accent', label: 'Treino livre', sub: 'Escolha os exercícios na hora', value: 'free' },
    { icon: 'run', tile: 'run', label: 'Registrar corrida', sub: 'Distância, tempo e ritmo', value: 'run' },
    { icon: "scale", label: "Registrar peso", sub: "Peso, gordura e cintura", value: "weigh" },
    { icon: 'history', label: 'Treino de outro dia', sub: 'Lançar algo que já foi feito', value: 'past' },
    { icon: 'edit', label: routinesSorted().length ? 'Gerenciar rotinas' : 'Criar minha primeira rotina', sub: 'Monte sua divisão (A, B, C…)', value: 'routines' },
  ];
  const pick = await choose('Treinar', opts);
  if (!pick) return;
  if (pick.startsWith('r:')) nav(`#/treino/${startWorkout(db.get('Rotinas', pick.slice(2))).id}`);
  if (pick === 'free') nav(`#/treino/${startWorkout(null).id}`);
  if (pick === 'run') nav('#/corrida/nova');
  if (pick === 'past') pastWorkout(nav);
  if (pick === "weigh") medidaSheet();
  if (pick === 'routines') nav(routinesSorted().length ? '#/rotinas' : '#/rotina/nova');
}

/* ---------------- Área Treino ---------------- */

export function train(main, nav) {
  const active = stats.activeTreino();
  const next = stats.nextRoutine();
  const ws = weekStart();
  const week = stats.summary(ws);
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const trainedDays = new Set(db.all('Treinos').map(t => t.data));
  const runDays = new Set(db.all('Corridas').map(c => c.data));
  const rec = stats.groupRecency();
  const recent = [...stats.treinos().slice(0, 4).map(t => ({ d: t.data + (t.inicio || ''), html: treinoLi(t) })),
    ...db.all('Corridas').sort((a, b) => b.data.localeCompare(a.data)).slice(0, 2).map(r => ({ d: r.data, html: runLi(r) }))]
    .sort((a, b) => b.d.localeCompare(a.d)).slice(0, 4);
  const rots = routinesSorted();
  const st = sync.getStatus();
  const g = goal(), done = week.dias;
  const lastOfNext = next ? stats.treinos().find(t => t.rotina_id === next.id) : null;

  let hero;
  if (active) {
    const planned = (db.getMeta('draft:' + active.id)?.blocks || []).reduce((a, b) => a + b.sets.length, 0);
    const doneSets = stats.seriesOf(active.id).length;
    hero = `<a class="hero live" href="#/treino/${active.id}">
      <div class="row between"><span class="eyebrow">Treino em andamento</span><span class="badge" style="background:rgba(0,0,0,.12);color:inherit">${ic('zap', 'xs')} ao vivo</span></div>
      <div><div class="hero-title">${esc(active.rotina_nome || 'Treino livre')}</div></div>
      <div class="row between top-a"><div class="live-time" id="home-clock">0:00</div>
        <div class="col" style="align-items:flex-end"><b class="display" style="font-size:1.5rem">${doneSets}${planned ? `<span class="muted" style="font-size:1rem">/${planned}</span>` : ''}</b><span class="muted tiny">séries</span></div></div>
      ${planned ? `<div class="bar"><i style="width:${Math.min(100, (doneSets / planned) * 100)}%"></i></div>` : ''}
      <span class="btn primary big block">${ic('play', 'sm')} Continuar treino</span></a>`;
  } else if (next) {
    const groups = routineGroups(next);
    hero = `<section class="hero">
      <span class="eyebrow">Próximo treino</span>
      <div class="stack tight"><div class="hero-title">${esc(next.nome)}</div>
        <div class="hero-meta"><span>${ic('list', 'xs')} ${(next.itens || []).length} exercícios</span><span>${ic('dumbbell', 'xs')} ${routineSets(next)} séries</span>${lastOfNext ? `<span>${ic('history', 'xs')} ${esc(relDay(lastOfNext.data))}</span>` : ''}</div></div>
      ${groups.length ? `<div class="chips">${groups.slice(0, 5).map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}
      <div class="hero-actions"><button class="btn primary big" data-act="start">${ic('play', 'sm')} Começar treino</button>
        <button class="btn soft big round" data-act="choose" aria-label="Escolher outro treino">${ic('swap')}</button></div>
    </section>`;
  } else {
    hero = `<section class="hero">
      <span class="eyebrow">Bora treinar</span>
      <div class="stack tight"><div class="hero-title">Treino livre</div>
        <p class="muted small">Escolha os exercícios na hora — ou monte sua divisão de rotinas para o app sugerir o próximo treino.</p></div>
      <div class="hero-actions"><button class="btn primary big" data-act="free">${ic('play', 'sm')} Começar</button>
        <a class="btn soft big" href="#/rotina/nova">${ic('plus', 'sm')} Rotina</a></div>
    </section>`;
  }

  const musClass = r => r.dias === null ? 'never' : r.dias <= 3 ? 'fresh' : r.dias >= 7 ? 'stale' : '';
  const musVal = r => r.dias === null ? '–' : r.dias === 0 ? 'hoje' : r.dias + 'd';
  const left = Math.max(0, g - done);

  main.innerHTML = `
    ${hero}

    <section class="card">
      <div class="weekcard">
        ${ring(done, g, { inner: `<div class="ring-in"><b>${done}<small>/${g}</small></b></div>` })}
        <div class="stack tight">
          <span class="eyebrow">Esta semana</span>
          <b style="font-size:1.02rem;line-height:1.3">${done >= g ? `${ic('flame', 'xs')} Meta batida!` : done ? `Faltam ${left} treino${left > 1 ? 's' : ''} para a meta` : 'Semana nova, meta zerada'}</b>
          <div class="wstrip">${days.map((d, i) => `<span class="wday ${trainedDays.has(d) ? 'on' : ''} ${runDays.has(d) ? 'run' : ''} ${d === todayStr() ? 'today' : ''}"><i>${parseDate(d).getDate()}</i>${'STQQSSD'[i]}</span>`).join('')}</div>
        </div>
      </div>
      <div class="kpis">${kpi(week.sets, 'séries')}${kpi(fmtTon(week.volume).replace(/ (kg|t)$/, '<small>$1</small>'), 'volume')}${kpi(`${fmtNum(week.km, 1)}<small>km</small>`, 'corrida', 'run')}</div>
    </section>

    ${homeBodyCard()}

    <div class="sec"><h2>Recuperação</h2><span class="tiny muted">dias desde o último treino</span></div>
    <section class="card tight">
      <div class="muscles">${rec.map(r => `<div class="mus ${musClass(r)}"><b>${musVal(r)}</b><span>${esc(r.grupo)}</span></div>`).join('')}</div>
      <div class="legend"><span><i style="background:var(--accent)"></i>recente</span><span><i style="background:var(--warn)"></i>7+ dias parado</span></div>
    </section>

    <div class="sec"><h2>Suas rotinas</h2><a href="#/rotinas">Gerenciar ${ic('chev', 'xs')}</a></div>
    <div class="carousel">
      ${rots.map(r => `<button class="rcard ${next?.id === r.id ? 'next' : ''}" data-start="${r.id}">
        ${next?.id === r.id ? '<span class="badge accent" style="align-self:flex-start">próximo</span>' : `<span class="badge" style="align-self:flex-start">${(r.itens || []).length} exercícios</span>`}
        <span class="rc-name">${esc(r.nome)}</span>
        <span class="rc-sub clamp">${esc(routineGroups(r).join(' · ') || 'sem exercícios')}</span>
        <span class="rc-foot"><span class="tiny muted">${routineSets(r)} séries</span><span class="play">${ic('play')}</span></span></button>`).join('')}
      <a class="rcard add" href="#/rotina/nova">${ic('plus')} Nova rotina</a>
    </div>

    <div class="sec"><h2>Recentes</h2><a href="#/historico">Histórico ${ic('chev', 'xs')}</a></div>
    ${recent.length ? `<div class="list">${recent.map(x => x.html).join('')}</div>` : `<div class="card center"><span class="icontile soft" style="margin:0 auto">${ic('dumbbell')}</span><p class="muted small">Nenhum treino ainda. Seu primeiro registro aparece aqui.</p></div>`}
    ${st.pending ? `<p class="faint tiny center">${st.pending} alteração(ões) aguardando envio para a planilha</p>` : ''}`;

  let clock;
  if (active) {
    const start = new Date(active.inicio).getTime();
    const tick = () => { const el = $('#home-clock', main); if (el) el.textContent = fmtDuration((Date.now() - start) / 1000); };
    tick(); clock = setInterval(tick, 1000);
  }

  main.onclick = async e => {
    const st = e.target.closest('[data-start]')?.dataset.start;
    if (st) { nav(`#/treino/${startWorkout(db.get('Rotinas', st)).id}`); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'start') nav(`#/treino/${startWorkout(next).id}`);
    if (act === 'free') nav(`#/treino/${startWorkout(null).id}`);
    if (act === 'choose') trainSheet(nav);
    if (act === "weigh") medidaSheet();
  };
  return { title: 'Treino', refresh: () => { clearInterval(clock); train(main, nav); }, cleanup: () => clearInterval(clock) };
}

/* ---------------- Histórico ---------------- */

export function history(main, nav, params) {
  let [y, m] = (params.mes || todayStr().slice(0, 7)).split('-').map(Number);
  let selected = params.dia || null;

  function draw() {
    const mes = `${y}-${String(m).padStart(2, '0')}`;
    const ts = stats.treinos().filter(t => t.data.startsWith(mes));
    const runs = db.all('Corridas').filter(c => c.data.startsWith(mes)).sort((a, b) => b.data.localeCompare(a.data));
    const byDay = new Set(ts.map(t => t.data)), runDay = new Set(runs.map(r => r.data));
    const first = new Date(y, m - 1, 1);
    const offset = (first.getDay() + 6) % 7;
    const nDays = new Date(y, m, 0).getDate();
    const today = todayStr();
    const cells = [];
    for (let i = 0; i < offset; i++) cells.push('<span></span>');
    for (let d = 1; d <= nDays; d++) {
      const ds = `${mes}-${String(d).padStart(2, '0')}`;
      cells.push(`<button class="cal-d ${byDay.has(ds) ? 'on' : ''} ${runDay.has(ds) ? 'run' : ''} ${ds === today ? 'today' : ''} ${ds === selected ? 'sel' : ''} ${ds > today ? 'future' : ''}" data-d="${ds}">${d}</button>`);
    }
    const list = selected ? ts.filter(t => t.data === selected) : ts;
    const runList = selected ? runs.filter(r => r.data === selected) : runs;
    const items = [...list.map(t => ({ d: t.data + (t.inicio || ''), html: treinoLi(t) })), ...runList.map(r => ({ d: r.data, html: runLi(r) }))].sort((a, b) => b.d.localeCompare(a.d));
    const sum = stats.summary(`${mes}-01`, `${mes}-31`);
    main.innerHTML = `
      <section class="card">
        <div class="month-nav">
          <button class="icon-btn soft" data-nav="-1" aria-label="Mês anterior">${ic('back')}</button>
          <div class="center"><div class="h2">${MONTHS[m - 1]}</div><span class="tiny muted">${y}</span></div>
          <button class="icon-btn soft" data-nav="1" aria-label="Próximo mês">${ic('chev')}</button>
        </div>
        <div class="cal">${['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map(x => `<small>${x}</small>`).join('')}${cells.join('')}</div>
        <div class="legend" style="justify-content:center"><span><i style="background:var(--accent)"></i>musculação</span><span><i style="background:var(--run);border-radius:50%"></i>corrida</span></div>
        <div class="kpis">${kpi(sum.dias, 'dias treinados', 'accent')}${kpi(sum.sets, 'séries')}${kpi(`${fmtNum(sum.km, 1)}<small>km</small>`, 'corrida', 'run')}</div>
      </section>
      <div class="sec"><h2>${selected ? esc(fmtLong(selected)) : (mes === todayStr().slice(0, 7) ? "Neste mês" : "Em " + MONTHS[m - 1])}</h2>${selected ? '<button class="link" data-act="all">ver mês todo</button>' : ''}</div>
      ${items.length ? `<div class="list">${items.map(x => x.html).join('')}</div>` : `<p class="empty">${selected ? 'Nada registrado neste dia.' : 'Nada registrado neste mês.'}</p>`}
      ${selected && selected <= today ? `<button class="btn dashed block" data-act="add">${ic('plus', 'sm')} Lançar treino neste dia</button>` : ''}
      ${!selected ? `<button class="btn dashed block" data-act="past">${ic('history', 'sm')} Lançar treino de outro dia</button>` : ''}`;
  }

  main.onclick = e => {
    const n = e.target.closest('[data-nav]')?.dataset.nav;
    if (n) { m += Number(n); if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } selected = null; draw(); return; }
    const d = e.target.closest('[data-d]')?.dataset.d;
    if (d) { selected = selected === d ? null : d; draw(); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'all') { selected = null; draw(); }
    if (act === 'add') pastWorkout(nav, selected);
    if (act === 'past') pastWorkout(nav);
  };
  draw();
  return { title: 'Histórico', refresh: draw };
}

/* ---------------- Rotinas ---------------- */

export function routines(main, nav) {
  const draw = () => {
    const rots = routinesSorted();
    const next = stats.nextRoutine();
    main.innerHTML = `
      <p class="muted small" style="padding:0 2px">Faça na ordem: o app sugere sempre a próxima da sequência.</p>
      ${rots.map((r, i) => `<section class="card tight">
        <div class="row top-a">
          <span class="icontile ${next?.id === r.id ? 'accent' : ''} display" style="font-size:1.2rem">${i + 1}</span>
          <a href="#/rotina/${r.id}" class="grow stack tight" style="gap:3px">
            <span class="row" style="gap:6px"><b style="font-size:1.05rem">${esc(r.nome)}</b>${next?.id === r.id ? '<span class="badge accent">próximo</span>' : ''}</span>
            <span class="muted small clamp">${(r.itens || []).map(it => esc(stats.exercise(it.exId)?.nome || it.nome || '?')).join(' · ') || 'sem exercícios'}</span>
            <span class="tiny faint">${(r.itens || []).length} exercícios · ${routineSets(r)} séries</span>
          </a>
          <div class="col">
            <button class="icon-btn" data-up="${r.id}" aria-label="Subir" ${i === 0 ? 'disabled style="opacity:.25"' : ''}>${ic('up', 'sm')}</button>
            <button class="icon-btn" data-down="${r.id}" aria-label="Descer" ${i === rots.length - 1 ? 'disabled style="opacity:.25"' : ''}>${ic('down', 'sm')}</button>
          </div>
        </div>
        <div class="row"><button class="btn primary sm grow" data-start="${r.id}">${ic('play', 'xs')} Começar</button><a class="btn soft sm grow" href="#/rotina/${r.id}">${ic('edit', 'xs')} Editar</a></div>
      </section>`).join('') || `<div class="card center"><span class="icontile soft" style="margin:0 auto">${ic('list')}</span><b>Nenhuma rotina ainda</b><p class="muted small">Crie sua divisão — por exemplo Treino A, B e C — e o app sugere qual fazer a cada dia.</p></div>`}
      <a class="btn primary big block" href="#/rotina/nova">${ic('plus', 'sm')} Nova rotina</a>`;
  };
  main.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.start) { nav(`#/treino/${startWorkout(db.get('Rotinas', b.dataset.start)).id}`); return; }
    const id = b.dataset.up || b.dataset.down; if (!id) return;
    const rots = routinesSorted();
    const i = rots.findIndex(r => r.id === id), j = b.dataset.up ? i - 1 : i + 1;
    if (j < 0 || j >= rots.length) return;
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
    const defRest = lsGet('cfg', {}).rest || 90;
    main.innerHTML = `
      <input class="title-input" id="r-nome" value="${esc(r.nome)}" placeholder="Nome da rotina" aria-label="Nome da rotina">
      <p class="tiny muted" style="margin-top:-6px">Ex.: "Treino A — Peito e tríceps"</p>
      ${r.itens.map((it, i) => {
        const ex = stats.exercise(it.exId);
        return `<section class="ex" data-i="${i}">
          <div class="ex-head">
            <span class="ex-num">${i + 1}</span>
            <div class="grow"><span class="ex-title">${esc(ex?.nome || it.nome || '?')}</span><div class="ex-meta"><span>${esc(ex?.grupo || '')}</span></div></div>
            <button class="icon-btn" data-act="up" aria-label="Subir" ${i === 0 ? 'disabled style="opacity:.25"' : ''}>${ic('up', 'sm')}</button>
            <button class="icon-btn" data-act="down" aria-label="Descer" ${i === r.itens.length - 1 ? 'disabled style="opacity:.25"' : ''}>${ic('down', 'sm')}</button>
            <button class="icon-btn" data-act="del" aria-label="Remover">${ic('x', 'sm')}</button>
          </div>
          <div class="grid3">
            <label>Séries<input data-f="series" inputmode="numeric" value="${esc(it.series ?? 3)}" class="center"></label>
            ${ex?.por_tempo ? `<label>Tempo<input data-f="tempo" inputmode="numeric" value="${fmtDuration(it.tempo || 30)}" class="center" aria-label="Tempo (segundos ou min:seg)"></label>`
              : `<label>Reps<input data-f="reps" value="${esc(it.reps ?? '8-12')}" class="center"></label>`}
            <label>Descanso (s)<input data-f="descanso" inputmode="numeric" value="${esc(it.descanso ?? '')}" placeholder="${defRest}" class="center"></label>
          </div></section>`;
      }).join('')}
      <button class="btn dashed block big" data-act="add">${ic('plus', 'sm')} Adicionar exercício</button>
      <button class="btn primary big block" data-act="save">${ic('check', 'sm')} Salvar rotina</button>
      ${isNew ? '' : `<button class="btn danger block" data-act="remove">${ic('trash', 'sm')} Excluir rotina</button>`}`;
  };
  const readInputs = () => {
    r.nome = $('#r-nome', main)?.value.trim() ?? r.nome;
    $$('[data-i]', main).forEach(card => {
      const it = r.itens[+card.dataset.i];
      $$('[data-f]', card).forEach(inp => { it[inp.dataset.f] = inp.dataset.f === 'reps' ? inp.value.trim() : inp.dataset.f === 'tempo' ? parseTempo(inp.value) : num(inp.value); });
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
      if (!r.nome) { toast('Dê um nome à rotina'); $('#r-nome', main).focus(); return; }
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
    const prs = stats.recentPRs(from);
    const tmap = new Map(db.all('Treinos').map(t => [t.id, t.data]));
    const exLast = new Map();
    db.all('Series').forEach(s => { const d = tmap.get(s.treino_id); if (d && (!exLast.has(s.exercicio_id) || d > exLast.get(s.exercicio_id).d)) exLast.set(s.exercicio_id, { d, nome: s.exercicio_nome }); });
    const exList = [...exLast.entries()].sort((a, b) => b[1].d.localeCompare(a[1].d)).slice(0, 20);
    const perWeek = period / 7;
    main.innerHTML = `
      ${progressSwitch("treino")}
      <div class="seg">${[7, 30, 90, 365].map(p => `<button class="${p === period ? 'on' : ''}" data-p="${p}">${p === 365 ? '1 ano' : p + ' dias'}</button>`).join('')}</div>
      <div class="kpis two">
        ${kpi(sum.treinos, 'treinos')}${kpi(sum.sets, 'séries válidas')}
        ${kpi(fmtTon(sum.volume).replace(/ (kg|t)$/, '<small>$1</small>'), 'volume levantado')}${kpi(prs.length, 'recordes batidos', 'accent')}
      </div>

      <section class="card">
        <div class="card-head"><h3>Séries por grupo muscular</h3><span class="tiny muted">total · por semana</span></div>
        ${groups.length ? hbars(groups.map(([g, v]) => ({ label: g, value: v.sets, text: v.sets, sub: fmtNum(v.sets / perWeek, 1) + '/sem' }))) : '<p class="muted small">Sem séries no período.</p>'}
      </section>

      <section class="card">
        <div class="card-head"><h3>Treinos por semana</h3><span class="tiny muted">últimas 8</span></div>
        ${vbars(weeks.map(w => ({ label: fmtDate(w.ws, false), value: w.treinos })))}
      </section>

      <section class="card">
        <div class="card-head"><h3>Recordes</h3>${prs.length ? `<span class="badge gold">${ic('trophy', 'xs')} ${prs.length}</span>` : ''}</div>
        ${prs.length ? `<div class="stack tight">${prs.slice(0, 8).map(p => `<a class="pr-row" href="#/exercicio/${encodeURIComponent(p.exId)}">
          <span class="icontile gold">${ic('trophy', 'sm')}</span>
          <span class="li-main"><span class="li-title">${esc(p.nome)}</span><span class="li-sub">${esc(fmtDate(p.data))} · ${p.tempo ? 'maior tempo' : `${fmtKg(p.s.peso)} × ${p.s.reps}`}</span></span>
          <span class="col" style="align-items:flex-end"><b class="display" style="font-size:1.25rem">${p.tempo ? fmtDuration(p.v) : fmtNum(p.v, 1)}</b><span class="tiny ink">+${fmtNum(p.v - p.prev, 1)} ${p.tempo ? 's' : 'kg'}</span></span></a>`).join('')}</div>`
          : '<p class="muted small">Nenhum recorde novo no período. O 1RM estimado de cada exercício é comparado com todo o seu histórico.</p>'}
      </section>

      <div class="sec"><h2>Exercícios</h2><a href="#/exercicios">Biblioteca ${ic('chev', 'xs')}</a></div>
      ${exList.length ? `<div class="list">${exList.map(([id, v]) => {
        const ex = stats.exercise(id);
        const best = stats.bestOf(stats.historyOf(id).flatMap(h => h.sets));
        return `<a class="li" href="#/exercicio/${encodeURIComponent(id)}">
          <span class="icontile soft display" style="font-size:.95rem">${esc(initials(ex?.nome || v.nome))}</span>
          <span class="li-main"><span class="li-title">${esc(ex?.nome || v.nome)}</span><span class="li-sub">${esc(ex?.grupo || '')} · ${esc(relDay(v.d))}</span></span>
          <span class="li-trail">${ex?.por_tempo && best.tempo ? `<span class="col" style="align-items:flex-end"><span class="li-val">${fmtDuration(best.tempo)}</span><span class="tiny faint">melhor</span></span>` : best.e1rm ? `<span class="col" style="align-items:flex-end"><span class="li-val">${fmtNum(best.e1rm, 0)}</span><span class="tiny faint">1RM kg</span></span>` : ''}${ic('chev', 'sm')}</span></a>`;
      }).join('')}</div>` : '<p class="empty">Os exercícios que você fizer aparecem aqui.</p>'}`;
  };
  main.onclick = e => { const p = e.target.closest('[data-p]')?.dataset.p; if (p) { period = +p; lsSet('period', period); draw(); } };
  draw();
  return { title: 'Progresso', refresh: draw };
}

export function library(main, nav) {
  let group = '', term = '';
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const drawList = () => {
    const all = [...stats.exercises().values()].filter(e => (!group || e.grupo === group) && (!term || norm(e.nome).includes(norm(term)))).sort((a, b) => a.nome.localeCompare(b.nome));
    $('#lib-list', main).innerHTML = all.length ? `<div class="list">${all.map(e => `<a class="li" href="#/exercicio/${encodeURIComponent(e.id)}">
      <span class="icontile ${e.builtin ? '' : 'soft'} display" style="font-size:.95rem">${esc(initials(e.nome))}</span>
      <span class="li-main"><span class="li-title">${esc(e.nome)}</span><span class="li-sub">${esc(e.grupo)} · ${esc(e.equipamento || '')}</span></span>
      <span class="li-trail">${e.builtin ? '' : '<span class="badge soft">meu</span>'}${ic('chev', 'sm')}</span></a>`).join('')}</div>` : '<p class="empty">Nada encontrado.</p>';
  };
  main.innerHTML = `
    <div class="searchbox">${ic('search')}<input id="lib-q" type="search" placeholder="Buscar exercício" autocomplete="off"></div>
    <div class="chips scroll-x" id="lib-g"><button class="chip on" data-g="">Todos</button>${GROUPS.map(g => `<button class="chip" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div>
    <button class="btn dashed block" data-act="new">${ic('plus', 'sm')} Criar exercício</button>
    <div id="lib-list"></div>`;
  main.oninput = e => { if (e.target.id === 'lib-q') { term = e.target.value.trim(); drawList(); } };
  main.onclick = async e => {
    const g = e.target.closest('[data-g]');
    if (g) { group = g.dataset.g; $$('#lib-g .chip', main).forEach(c => c.classList.toggle('on', c === g)); drawList(); return; }
    if (e.target.closest('[data-act="new"]')) { const ex = await editExercise({ grupo: group || 'Peito', equipamento: 'Halter' }); if (ex) drawList(); }
  };
  drawList();
  return { title: 'Exercícios', refresh: drawList };
}

export function exerciseDetail(main, nav, id) {
  const draw = () => {
    const ex = stats.exercise(id);
    const hist = stats.historyOf(id);
    const name = ex?.nome || hist[0]?.sets[0]?.exercicio_nome || 'Exercício';
    const best = stats.bestOf(hist.flatMap(h => h.sets));
    const timed = !!ex?.por_tempo;
    const points = hist.slice().reverse().map(h => ({ x: fmtDate(h.treino.data, false), y: stats.bestOf(h.sets)[timed ? 'tempo' : 'e1rm'] })).filter(p => p.y);
    const holdTotal = hist.reduce((a, h) => a + h.sets.reduce((c, s) => c + (s.tempo_seg || 0), 0), 0);
    main.innerHTML = `
      <section class="hero">
        <div class="row between"><span class="eyebrow">${esc([ex?.grupo, ex?.equipamento].filter(Boolean).join(' · '))}</span>
          ${ex && !ex.builtin ? `<button class="btn soft sm" data-act="edit">${ic('edit', 'xs')} Editar</button>` : ''}</div>
        <div class="hero-title">${esc(name)}</div>
        <div class="kpis">${timed ? kpi(best.tempo ? fmtDuration(best.tempo) : '–', 'melhor tempo', 'accent') + kpi(holdTotal ? fmtDuration(holdTotal) : '–', 'tempo total') : ''}${timed ? '' : kpi(best.e1rm ? `${fmtNum(best.e1rm, 1)}` : '–', '1RM estimado (kg)', 'accent') + kpi(best.peso ? fmtNum(best.peso, 2) : '–', 'maior carga (kg)')}${kpi(hist.length, 'sessões')}</div>
        ${!timed && best.set ? `<span class="small muted">${ic('trophy', 'xs')} Melhor série: <b style="color:var(--text)">${fmtKg(best.set.peso)} × ${best.set.reps}</b> em ${esc(fmtDate(best.set.data))}</span>` : ''}
      </section>
      <section class="card"><div class="card-head"><h3>${timed ? 'Evolução do melhor tempo' : 'Evolução do 1RM estimado'}</h3><span class="tiny muted">${timed ? 'min:seg' : 'kg'}</span></div>${lineChart(points.slice(-30), { fmt: v => (timed ? fmtDuration(v) : fmtNum(v, 0)) })}</section>
      <div class="sec"><h2>Sessões</h2></div>
      ${hist.length ? `<div class="list">${hist.map(h => `<a class="li" href="#/treino/${h.treino.id}">
        ${datetile(h.treino.data)}
        <span class="li-main"><span class="li-title">${esc(h.treino.rotina_nome || 'Treino livre')}</span>
          <span class="li-sub">${h.sets.map(s => `${!isWork(s.tipo) ? SET_TYPES[s.tipo]?.short + ' ' : ''}${fmtSet(s)}${s.rpe ? `@${fmtNum(s.rpe, 1)}` : ''}`).join('  ·  ')}</span></span>
        <span class="li-trail">${ic('chev', 'sm')}</span></a>`).join('')}</div>` : '<p class="empty">Você ainda não fez este exercício.</p>'}
      ${ex && !ex.builtin ? `<button class="btn danger block" data-act="del">${ic('trash', 'sm')} Excluir exercício</button>` : ''}`;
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
    const from30 = addDays(todayStr(), -29);
    const mr = rs.filter(r => r.data >= from30);
    const kmMonth = mr.reduce((a, r) => a + (r.distancia_km || 0), 0);
    const secMonth = mr.reduce((a, r) => a + (r.duracao_seg || 0), 0);
    const weeks = stats.weeklyCounts(8, weekStart);
    const bestCell = (b, label) => kpi(b ? fmtDuration(b.tempo) : '–', b ? `${label} · ${fmtPace(b.pace)}` : label, b ? 'run' : '');
    const dups = duplicates();
    const sv = db.getMeta('strava', null);
    main.innerHTML = `
      ${dups.map(d => `<section class="card tight" style="border-color:color-mix(in srgb, var(--warn) 45%, transparent)">
        <div class="status-card"><span class="icontile warn">${ic('copy', 'sm')}</span><div class="grow"><b>Corrida repetida?</b>
          <div class="small muted">${esc(fmtDate(d.manual.data))}: ${fmtNum(d.manual.distancia_km, 2)} km lançada à mão e ${fmtNum(d.strava.distancia_km, 2)} km do Strava${d.strava.nome ? ` (${esc(d.strava.nome)})` : ''}.</div></div></div>
        <div class="row"><button class="btn primary sm grow" data-dup-keep="${d.manual.id}">Ficar com a do Strava</button><button class="btn soft sm grow" data-dup-ignore="${d.manual.id}">São diferentes</button></div>
      </section>`).join('')}
      ${sv?.importing ? `<div class="banner" style="background:var(--run-soft);border-color:transparent"><span class="icontile strava">${ic('refresh', 'sm')}</span><span class="grow"><b>Importando seu histórico do Strava</b><span class="small muted">As corridas vão aparecendo conforme a importação avança.</span></span></div>` : ''}
      <section class="hero run">
        <span class="eyebrow">Últimos 30 dias</span>
        <div class="row top-a" style="gap:6px"><span class="display" style="font-size:4rem;font-weight:800;line-height:.85">${fmtNum(kmMonth, 1)}</span><span class="display muted" style="font-size:1.5rem;align-self:flex-end">km</span></div>
        <div class="hero-meta"><span>${ic('route', 'xs')} ${mr.length} corrida${mr.length === 1 ? '' : 's'}</span><span>${ic('clock', 'xs')} ${fmtDuration(secMonth)}</span>${kmMonth ? `<span>${ic('zap', 'xs')} ${fmtPace(secMonth / kmMonth)} médio</span>` : ''}</div>
        <a class="btn primary big block" href="#/corrida/nova">${ic('plus', 'sm')} Registrar corrida</a>
      </section>
      <div class="sec"><h2>Melhores marcas</h2><span class="tiny muted">pelo melhor ritmo</span></div>
      <div class="kpis">${bestCell(best.k5, '5 km')}${bestCell(best.k10, '10 km')}${bestCell(best.k21, '21 km')}</div>
      <section class="card"><div class="card-head"><h3>Km por semana</h3><span class="tiny muted">últimas 8</span></div>${vbars(weeks.map(w => ({ label: fmtDate(w.ws, false), value: w.km, text: fmtNum(w.km, 1) })), 'run')}</section>
      <div class="sec"><h2>Corridas</h2></div>
      ${rs.length ? `<div class="list">${rs.map(runLi).join('')}</div>` : `<div class="card center"><span class="icontile run" style="margin:0 auto">${ic('run')}</span><p class="muted small">Nenhuma corrida registrada ainda.</p></div>`}
      `;  // convite do Strava escondido enquanto a integração está em stand-by (só aparece se já estiver conectado)
  };
  main.onclick = async e => {
    const keep = e.target.closest('[data-dup-keep]')?.dataset.dupKeep;
    if (keep) { db.remove('Corridas', keep); toast('Mantida a corrida do Strava'); draw(); return; }
    const ign = e.target.closest('[data-dup-ignore]')?.dataset.dupIgnore;
    if (ign) { db.setMeta('dupIgnore', [...db.getMeta('dupIgnore', []), ign]); draw(); }
  };
  draw();
  return { title: 'Corridas', refresh: draw };
}

export function runEdit(main, nav, id) {
  const isNew = id === 'nova';
  const r = isNew ? { id: uid(), data: todayStr() } : db.get('Corridas', id);
  if (!r) { main.innerHTML = '<p class="empty">Corrida não encontrada.</p>'; return {}; }
  main.innerHTML = `
    ${isStrava(r) ? `<section class="card tight"><div class="status-card"><span class="icontile strava">${ic('run', 'sm')}</span>
      <div class="grow"><b>${esc(r.nome || 'Corrida do Strava')}</b><div class="small muted">Importada do Strava. Se editar aqui, a mudança vale só no app e na planilha.</div></div></div>
      <a class="btn soft block strava-link" href="https://www.strava.com/activities/${encodeURIComponent(r.strava_id)}" target="_blank" rel="noopener">Ver no Strava</a></section>` : ''}
    <section class="card">
      <div class="grid2">
        <label>Distância (km)<input id="c-km" class="big-input" inputmode="decimal" value="${r.distancia_km != null ? String(r.distancia_km).replace('.', ',') : ''}" placeholder="5,0"></label>
        <label>Tempo<input id="c-dur" class="big-input" inputmode="numeric" value="${r.duracao_seg ? fmtDuration(r.duracao_seg) : ''}" placeholder="28:30"></label>
      </div>
      <div class="kpi run" id="c-pace-box"><span class="v" id="c-pace">–</span><span class="l">ritmo médio</span></div>
      <label>Data<input type="date" id="c-data" value="${esc(r.data)}" max="${todayStr()}"></label>
      <div class="grid2">
        <label>FC média (bpm)<input id="c-fc" inputmode="numeric" value="${r.fc_media ?? ''}" placeholder="opcional"></label>
        <label>Elevação (m)<input id="c-el" inputmode="numeric" value="${r.elevacao_m ?? ''}" placeholder="opcional"></label>
      </div>
      <label>Observação<textarea id="c-obs" rows="3" placeholder="Como foi?">${esc(r.observacao || '')}</textarea></label>
    </section>
    <button class="btn primary big block" data-act="save">${ic('check', 'sm')} Salvar corrida</button>
    ${isNew ? '' : `<button class="btn danger block" data-act="del">${ic('trash', 'sm')} Excluir corrida</button>`}`;
  const pace = () => {
    const km = num($('#c-km', main).value), s = parseDuration($('#c-dur', main).value);
    $('#c-pace', main).textContent = km && s ? fmtPace(s / km) : '–';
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
  main.innerHTML = `<div class="card center" style="margin-top:40px"><span class="icontile soft" style="margin:0 auto">${ic('refresh')}</span><b>Conectando à planilha…</b></div>`;
  (async () => {
    try {
      await sync.testConnection(params.url, params.token);
      lsSet('cfg', { ...lsGet('cfg', {}), url: params.url, token: params.token });
      sync.resetSince(); await sync.sync();
      toast('Planilha conectada');
      nav('#/', true);
    } catch (err) {
      main.innerHTML = `<div class="card"><div class="status-card"><span class="icontile danger">${ic('x')}</span><div><b>Não consegui conectar</b><p class="small muted">${esc(err.message)}</p></div></div><a class="btn soft block" href="#/ajustes">Abrir ajustes</a></div>`;
    }
  })();
  return { title: 'Conectar' };
}

const APP_HOME = 'https://gaholiveira96.github.io/diario-de-treino/';
function stravaCard() {
  const sv = db.getMeta('strava', 'unset');
  const n = db.all('Corridas').filter(isStrava).length;
  const head = (cls, icon, title, sub) => `<div class="status-card"><span class="icontile ${cls}">${ic(icon)}</span><div class="grow"><b>${title}</b><div class="small muted">${sub}</div></div></div>`;
  let body;
  if (sv === null) {
    body = `${head('', 'zap', 'Strava', 'Para importar suas corridas, atualize o script da planilha para a versão 3 (mesmos 3 passos de antes: colar o Code.gs, executar <b>setup</b> e publicar uma nova versão).')}
      <a class="btn soft block" href="https://github.com/gaholiveira96/diario-de-treino/blob/main/apps-script/Code.gs" target="_blank" rel="noopener">${ic('copy', 'sm')} Abrir o Code.gs novo</a>`;
  } else if (sv === 'unset') {
    body = head('', 'zap', 'Strava', 'Toque em Sincronizar para verificar a conexão com o Strava.');
  } else if (!sv.connected) {
    body = `${head('strava', 'zap', 'Importar corridas do Strava', 'Uma vez só, uns 10 minutos, pelo computador.')}
      <ol class="small" style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px">
        <li>Abra <b>strava.com/settings/api</b> e crie um aplicativo:
          <div class="tiny muted" style="margin-top:4px;line-height:1.6">
            Nome: <code>Eixo pessoal</code> · Categoria: <code>Training</code><br>
            Site: <code>${APP_HOME}</code><br>
            Domínio de retorno da autorização: <code>script.google.com</code><br>
            Ícone: qualquer imagem (pode usar <a class="ink" href="${APP_HOME}icons/eixo-512.png" target="_blank" rel="noopener">este</a>)</div></li>
        <li>Na planilha: <b>Eixo → Conectar Strava</b> e cole o <b>Client ID</b> e o <b>Client Secret</b> que o Strava mostrar.</li>
        <li>Clique em <b>Autorizar no Strava</b> e confirme. Todo o histórico de corridas é importado em alguns minutos.</li>
      </ol>
      <a class="btn soft block" href="https://www.strava.com/settings/api" target="_blank" rel="noopener">Abrir configurações de API do Strava</a>`;
  } else {
    const when = sv.lastPull ? new Date(sv.lastPull).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
    body = sv.error
      ? `${head('danger', 'x', 'Strava: algo deu errado', esc(sv.error))}`
      : head('strava', 'check', `Strava conectado${sv.athlete ? ` · ${esc(sv.athlete)}` : ''}`,
        sv.importing ? 'Importando seu histórico de corridas… elas vão aparecendo em Corridas.' : `${n} corrida${n === 1 ? '' : 's'} importada${n === 1 ? '' : 's'} · última busca ${when}`);
    body += `<p class="tiny muted">O app busca corridas novas de hora em hora e sempre que você sincroniza. Para desconectar: menu <b>Eixo → Desconectar Strava</b> na planilha.</p>`;
  }
  return `<section class="card">${body}</section>`;
}

let settingsHooked = false, redrawSettings = () => {};
export function settings(main, nav) {
  const draw = () => {
    const cfg = lsGet('cfg', {});
    const st = sync.getStatus();
    const configured = sync.isConfigured();
    const state = !configured ? ['warn', 'sheet', 'Planilha não conectada', 'Seus dados estão só neste aparelho.']
      : st.state === 'error' ? ['danger', 'x', 'Erro na sincronização', st.msg]
      : st.state === 'offline' ? ['warn', 'cloud', 'Sem internet', 'Os registros serão enviados quando voltar.']
      : st.state === 'syncing' ? ['run', 'refresh', 'Sincronizando…', '']
      : ['accent', 'check', 'Sincronizado com a planilha', st.last ? `Última vez ${new Date(st.last).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''];
    const theme = cfg.theme || 'dark';
    main.innerHTML = `
      <div class="group-title">Aparência</div>
      <section class="card"><div class="seg switch" role="group" aria-label="Tema">${[['light', 'Claro', 'sun'], ['dark', 'Escuro', 'moon'], ['auto', 'Automático', '']].map(([v, l, i]) => `<button class="${theme === v ? 'on' : ''}" aria-pressed="${theme === v}" data-theme-v="${v}">${i ? ic(i, 'xs') + ' ' : ''}${l}</button>`).join('')}</div>
        <p class="small muted">${{ light: 'Fundo claro, melhor sob o sol.', dark: 'Fundo escuro, gasta menos bateria.', auto: 'Acompanha o tema do seu celular.' }[theme]}</p></section>

      <div class="group-title">Planilha</div>
      ${sync.needsScriptUpdate() || sync.scriptOutdated() ? `<section class="card" style="border-color:color-mix(in srgb, var(--warn) 45%, transparent)">
        <div class="status-card"><span class="icontile warn">${ic('sheet')}</span><div class="grow"><b>Atualize o script da planilha</b>
          <div class="small muted">Liga o Google Agenda e guarda na planilha metas, tarefas, hábitos, vencimentos e compras. Até lá, tudo isso fica salvo neste celular. É a última vez: daqui em diante o script cria as abas novas sozinho.</div></div></div>
        <ol class="small" style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px">
          <li>No computador, na planilha: <b>Extensões → Apps Script</b>, apague tudo e cole o <b>Code.gs</b> novo. Salve.</li>
          <li>Escolha a função <b>setup</b>, clique em <b>Executar</b> e autorize o acesso à agenda. Nada é apagado.</li>
          <li><b>Implantar → Gerenciar implantações → ✏️ → Versão: Nova versão → Implantar</b>. A URL continua a mesma.</li>
        </ol>
        <a class="btn soft block" href="https://github.com/gaholiveira96/diario-de-treino/blob/main/apps-script/Code.gs" target="_blank" rel="noopener">${ic('copy', 'sm')} Abrir o Code.gs novo</a>
        <button class="btn soft block" data-act="sync">${ic('refresh', 'sm')} Já atualizei — sincronizar</button>
      </section>` : ''}
      <section class="card">
        <div class="status-card"><span class="icontile ${state[0]}">${ic(state[1] === 'cloud' ? 'refresh' : state[1])}</span>
          <div class="grow"><b>${esc(state[2])}</b><div class="small muted">${esc(state[3])}${st.pending ? ` · ${st.pending} pendente(s)` : ''}</div></div></div>
        ${configured ? `<div class="row"><button class="btn soft sm grow" data-act="sync">${ic('refresh', 'xs')} Sincronizar</button><button class="btn soft sm grow" data-act="full">${ic('download', 'xs')} Baixar tudo</button></div>` : ''}
        <details ${configured ? '' : 'open'}>
          <summary class="small muted" style="cursor:pointer;padding:4px 0">${configured ? 'Trocar planilha ou chave' : 'Conectar manualmente'}</summary>
          <div class="stack" style="margin-top:10px">
            <p class="muted small">O mais fácil é abrir no celular o link que o menu <b>Eixo</b> da planilha gera. Ou cole a URL do App da Web (termina em <code>/exec</code>) e a chave.</p>
            <label>URL do script<input id="cf-url" value="${esc(cfg.url || '')}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
            <label>Chave<input id="cf-token" value="${esc(cfg.token || '')}" autocomplete="off"></label>
            <button class="btn primary block" data-act="save">Salvar e testar</button>
          </div>
        </details>
      </section>

      ${configured && db.getMeta('strava', null)?.connected ? stravaCard() : ''}

      <div class="group-title">Segurança</div>
      <section class="card">
        <div class="status-card"><span class="icontile ${hasPin() ? 'accent' : ''}">${ic('lock')}</span><div class="grow"><b>${hasPin() ? 'PIN ativado' : 'Bloquear com PIN'}</b>
          <div class="small muted">${hasPin() ? 'Pede ao abrir e depois de 3 minutos fora do app. Durante um treino, não pede.' : 'Para ninguém ver seus dados se pegar seu celular desbloqueado.'}</div></div></div>
        <div class="row"><button class="btn soft sm grow" data-act="pin">${hasPin() ? 'Trocar PIN' : 'Criar PIN'}</button>${hasPin() ? '<button class="btn soft sm grow" data-act="unpin">Desativar</button>' : ''}</div>
      </section>

      <div class="group-title">Treino</div>
      <section class="card">
        <div class="grid2">
          <label>Descanso padrão (s)<input id="cf-rest" inputmode="numeric" value="${esc(cfg.rest || 90)}" class="center"></label>
          <label>Meta semanal (treinos)<input id="cf-goal" inputmode="numeric" value="${esc(cfg.goal || 5)}" class="center"></label>
        </div>
        <a class="li" href="#/exercicios" style="margin:0 -16px -16px;width:auto;border-top:1px solid var(--line)"><span class="icontile">${ic('dumbbell', 'sm')}</span><span class="li-main"><span class="li-title">Biblioteca de exercícios</span><span class="li-sub">Ver e criar exercícios próprios</span></span><span class="li-trail">${ic('chev', 'sm')}</span></a>
      </section>

      <div class="group-title">Dados</div>
      <div class="list">
        <button class="li" data-act="csv"><span class="icontile">${ic('download', 'sm')}</span><span class="li-main"><span class="li-title">Exportar séries</span><span class="li-sub">Planilha CSV com todas as séries</span></span></button>
        <button class="li" data-act="csvrun"><span class="icontile">${ic('download', 'sm')}</span><span class="li-main"><span class="li-title">Exportar corridas</span><span class="li-sub">Planilha CSV</span></span></button>
        <button class="li" data-act="csvbody"><span class="icontile">${ic('download', 'sm')}</span><span class="li-main"><span class="li-title">Exportar medidas</span><span class="li-sub">Peso, gordura e cintura em CSV</span></span></button>
        <button class="li" data-act="csvfin"><span class="icontile">${ic('download', 'sm')}</span><span class="li-main"><span class="li-title">Exportar finanças</span><span class="li-sub">Todos os lançamentos em CSV</span></span></button>
        <button class="li" data-act="json"><span class="icontile">${ic('copy', 'sm')}</span><span class="li-main"><span class="li-title">Baixar backup completo</span><span class="li-sub">Arquivo JSON</span></span></button>
        <label class="li file-li" style="cursor:pointer"><span class="icontile">${ic('upload', 'sm')}</span><span class="li-main"><span class="li-title" style="color:var(--text);font-size:.95rem">Restaurar backup</span><span class="li-sub" style="font-weight:400">Mescla um arquivo JSON aos dados atuais</span></span><input type="file" id="cf-import" accept="application/json,.json"></label>
      </div>

      <div class="group-title">Este aparelho</div>
      <section class="card">
        <p class="muted small">Apaga os dados guardados neste celular. O que já foi para a planilha não é afetado e volta na próxima sincronização.</p>
        <button class="btn danger block" data-act="wipe">${ic('trash', 'sm')} Apagar dados locais</button>
      </section>
      <p class="version">Eixo · v<span id="ver"></span></p>`;
    $('#ver', main).textContent = window.APP_VERSION || '';
  };

  main.onchange = e => {
    const cfg = lsGet('cfg', {});
    if (e.target.id === 'cf-rest') { cfg.rest = num(e.target.value) || 90; lsSet('cfg', cfg); toast('Descanso padrão salvo', 1200); }
    if (e.target.id === 'cf-goal') { cfg.goal = Math.max(1, Math.min(7, num(e.target.value) || 5)); lsSet('cfg', cfg); toast('Meta salva', 1200); }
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
    const tv = e.target.closest('[data-theme-v]')?.dataset.themeV;
    if (tv) { e.preventDefault(); const cfg = lsGet('cfg', {}); cfg.theme = tv; lsSet('cfg', cfg); window.applyTheme(); draw(); return; }
    const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
    if (act === 'save') {
      const url = $('#cf-url', main).value.trim(), token = $('#cf-token', main).value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) { toast('A URL deve começar com https://script.google.com/'); return; }
      try {
        toast('Testando conexão…');
        await sync.testConnection(url, token);
        lsSet('cfg', { ...lsGet('cfg', {}), url, token });
        toast('Conectado!'); sync.resetSince(); await sync.sync(); draw();
      } catch (err) { modal({ title: 'Não consegui conectar', body: `<p>${esc(err.message)}</p>`, actions: [{ label: 'OK', value: 1 }] }); }
    }
    if (act === 'pin') { await setPin(); draw(); }
    if (act === 'unpin') { await removePin(); draw(); }
    if (act === 'sync') { sync.wantAgenda(true); await sync.sync(); if (sync.scriptOutdated()) toast('A planilha ainda está com o script antigo'); draw(); }
    if (act === 'full') { sync.resetSince(); await sync.sync(); toast('Dados baixados da planilha'); draw(); }
    if (act === 'csv') {
      const tmap = new Map(db.all('Treinos').map(t => [t.id, t]));
      const rows = db.all('Series').filter(s => tmap.has(s.treino_id)).map(s => ({ ...s, treino: tmap.get(s.treino_id).rotina_nome, e1rm: e1rm(s.peso, s.reps) ? Math.round(e1rm(s.peso, s.reps) * 10) / 10 : '' }))
        .sort((a, b) => a.data.localeCompare(b.data) || a.treino_id.localeCompare(b.treino_id) || (a.ordem_exercicio - b.ordem_exercicio) || (a.ordem_serie - b.ordem_serie));
      download(`series-${todayStr()}.csv`, csv(rows, ['data', 'treino', 'exercicio_nome', 'grupo', 'ordem_serie', 'tipo', 'peso', 'reps', 'tempo_seg', 'rpe', 'e1rm', 'observacao']), 'text/csv');
    }
    if (act === 'csvfin') {
      const nome = (t, id) => db.getRaw(t, id)?.nome || '';
      download(`financas-${todayStr()}.csv`, csv(db.all('Lancamentos').sort((a, b) => a.data.localeCompare(b.data)).map(l => ({ ...l, conta: nome('Contas', l.conta_id), destino: nome('Contas', l.destino_id), categoria: category(l.categoria)?.nome || '' })), ['data', 'descricao', 'tipo', 'valor', 'categoria', 'conta', 'destino', 'pago_em', 'fatura', 'parcela', 'parcelas']), 'text/csv');
    }
    if (act === 'csvbody') download(`medidas-${todayStr()}.csv`, csv(db.all('Medidas').sort((a, b) => a.data.localeCompare(b.data)), ['data', 'peso', 'gordura', 'cintura', 'observacao']), 'text/csv');
    if (act === 'csvrun') download(`corridas-${todayStr()}.csv`, csv(db.all('Corridas'), ['data', 'distancia_km', 'duracao_seg', 'fc_media', 'elevacao_m', 'observacao']), 'text/csv');
    if (act === 'json') download(`backup-eixo-${todayStr()}.json`, JSON.stringify(db.dump()), 'application/json');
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
