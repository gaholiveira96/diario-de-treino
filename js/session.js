// Tela de treino: registro ao vivo série a série, edição de treinos passados e cronômetro de descanso.
import * as db from './db.js';
import * as stats from './stats.js';
import { esc, $, $$, uid, num, nowLocal, todayStr, fmtDate, fmtKg, fmtNum, fmtTon, fmtDuration, e1rm, isWork, SET_TYPES, SET_TYPE_ORDER, lsGet, lsSet, relDay } from './util.js';
import { ic, fmtSet, parseTempo } from './util.js';
import { holdTimer, beep, unlockAudio } from './hold.js';
import { toast, modal, confirmBox, promptBox, choose, pickExercise, haptic } from './ui.js';

const draftKey = id => 'draft:' + id;
const dec = v => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));

/* ---------------- início de treino ---------------- */

export function startWorkout(rotina) {
  const t = db.put('Treinos', {
    id: uid(), data: todayStr(), inicio: nowLocal(), fim: '',
    rotina_id: rotina?.id || '', rotina_nome: rotina?.nome || '', observacao: '',
  });
  const blocks = (rotina?.itens || []).map(it => {
    const ex = stats.exercise(it.exId);
    return {
      key: uid(), exId: it.exId, nome: ex?.nome || it.nome || 'Exercício', grupo: ex?.grupo || '',
      rest: it.descanso || null, target: it.reps || '', tempo: it.tempo || null,
      sets: Array.from({ length: Math.max(1, it.series || 3) }, () => emptySet()),
    };
  });
  db.setMeta(draftKey(t.id), { blocks });
  return t;
}

export function newPastWorkout(date) {
  return db.put('Treinos', { id: uid(), data: date || todayStr(), inicio: '', fim: '', rotina_id: '', rotina_nome: '', observacao: '' });
}

const emptySet = (tipo = 'valida') => ({ key: uid(), serieId: null, tipo, peso: null, reps: null, tempo_seg: null, rpe: null, obs: '' });

/* ---------------- layout (rascunho + séries gravadas) ---------------- */

function loadLayout(t) {
  const series = stats.seriesOf(t.id);
  const byId = new Map(series.map(s => [s.id, s]));
  let draft = db.getMeta(draftKey(t.id));
  if (!draft) {
    draft = { blocks: [] };
    for (const s of series) {
      let b = draft.blocks.find(x => x.ordem === s.ordem_exercicio && x.exId === s.exercicio_id);
      if (!b) { b = { key: uid(), ordem: s.ordem_exercicio, exId: s.exercicio_id, nome: s.exercicio_nome, grupo: s.grupo, rest: null, target: '', sets: [] }; draft.blocks.push(b); }
      b.sets.push({ key: uid(), serieId: s.id });
    }
    return draft;
  }
  // reconcilia com o que veio da planilha / outro aparelho
  const used = new Set();
  draft.blocks.forEach(b => { b.sets = b.sets.filter(s => !s.serieId || (byId.has(s.serieId) && used.add(s.serieId))); });
  for (const s of series) {
    if (used.has(s.id)) continue;
    let b = draft.blocks.find(x => x.exId === s.exercicio_id);
    if (!b) { b = { key: uid(), exId: s.exercicio_id, nome: s.exercicio_nome, grupo: s.grupo, rest: null, target: '', sets: [] }; draft.blocks.push(b); }
    b.sets.push({ key: uid(), serieId: s.id });
  }
  return draft;
}

function saveDraft(t, draft) { db.setMeta(draftKey(t.id), draft); }

/** Reescreve ordem_exercicio/ordem_serie das séries gravadas conforme o layout. */
function renumber(t, draft) {
  draft.blocks.forEach((b, bi) => {
    let si = 0;
    b.sets.forEach(s => {
      si++;
      if (!s.serieId) return;
      const rec = db.get('Series', s.serieId);
      if (rec && (rec.ordem_exercicio !== bi + 1 || rec.ordem_serie !== si || rec.exercicio_id !== b.exId)) {
        db.put('Series', { id: rec.id, ordem_exercicio: bi + 1, ordem_serie: si, exercicio_id: b.exId, exercicio_nome: b.nome, grupo: b.grupo }, { silent: true });
      }
    });
  });
}

function setValues(s) {
  if (!s.serieId) return s;
  const r = db.get('Series', s.serieId) || {};
  return { ...s, tipo: r.tipo || 'valida', peso: r.peso, reps: r.reps, tempo_seg: r.tempo_seg, rpe: r.rpe, obs: r.observacao || '' };
}

/* ---------------- cronômetro de descanso ---------------- */

let restTick;
export function initRestBar() {
  const bar = $('#rest');
  bar.addEventListener('click', e => {
    const a = e.target.closest('[data-rest]')?.dataset.rest; if (!a) return;
    const st = lsGet('rest', null); if (!st) return;
    if (a === 'skip') { lsSet('rest', null); renderRest(); return; }
    st.end += Number(a) * 1000; st.total = Math.max(5, st.total + Number(a));
    lsSet('rest', st); renderRest();
  });
  renderRest();
}
export function startRest(sec) {
  unlockAudio();
  lsSet('rest', { end: Date.now() + sec * 1000, total: sec });
  renderRest();
}
function renderRest() {
  clearInterval(restTick);
  const bar = $('#rest');
  const st = lsGet('rest', null);
  if (!st) { bar.hidden = true; document.body.classList.remove('resting'); return; }
  bar.hidden = false; document.body.classList.add('resting');
  const draw = () => {
    const left = Math.round((st.end - Date.now()) / 1000);
    if (left <= 0) {
      clearInterval(restTick);
      lsSet('rest', null);
      bar.innerHTML = `<div class="rest-done">${ic('zap')} Bora pra próxima série!</div>`;
      bar.classList.add('done');
      try { navigator.vibrate?.([400, 150, 400, 150, 400]); } catch { /* */ }
      beep();
      setTimeout(() => { bar.classList.remove('done'); renderRest(); }, 3500);
      return;
    }
    const frac = Math.max(0, Math.min(1, left / st.total));
    const C = 2 * Math.PI * 24;
    if (!bar.querySelector('.rest-ring')) {
      bar.innerHTML = `
        <div class="rest-ring"><svg viewBox="0 0 56 56"><circle class="track" cx="28" cy="28" r="24" fill="none" stroke-width="5"/>
          <circle class="val" cx="28" cy="28" r="24" fill="none" stroke-width="5" stroke-dasharray="${C.toFixed(1)}"/></svg>${ic('timer')}</div>
        <div class="rest-main"><small>Descanso</small><span class="rest-time"></span></div>
        <button class="rest-btn" data-rest="-15" aria-label="Menos 15 segundos">−15</button>
        <button class="rest-btn" data-rest="15" aria-label="Mais 15 segundos">+15</button>
        <button class="rest-btn skip" data-rest="skip">Pular</button>`;
    }
    bar.querySelector('.val').style.strokeDashoffset = (C * (1 - frac)).toFixed(1);
    bar.querySelector('.rest-time').textContent = fmtDuration(left);
  };
  bar.innerHTML = '';
  draw();
  restTick = setInterval(draw, 250);
}

/* ---------------- tela ---------------- */

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* não suportado */ }
}

export function renderSession(main, nav, id) {
  const t = db.get('Treinos', id);
  if (!t) { main.innerHTML = '<p class="empty">Treino não encontrado.</p>'; return {}; }
  const live = !!t.inicio && !t.fim;
  let draft = loadLayout(t);
  const lastCache = new Map();
  const lastOf = exId => { if (!lastCache.has(exId)) lastCache.set(exId, stats.lastTime(exId, t.id)); return lastCache.get(exId); };
  const defaultRest = () => Number(lsGet('cfg', {}).rest || 90);
  let clock;

  /** O bloco é por tempo? Séries já gravadas mandam; sem nenhuma, vale o cadastro do exercício. */
  const timedOf = b => {
    const done = b.sets.filter(s => s.serieId).map(setValues);
    return done.length ? done.some(s => s.tempo_seg) : stats.isTimed(b.exId);
  };

  const suggestions = (b, si) => {
    const lt = lastOf(b.exId);
    const prevSet = si > 0 ? setValues(b.sets[si - 1]) : null;
    // compara aquecimento com aquecimento e série válida com série válida
    const warm = (setValues(b.sets[si]).tipo || 'valida') === 'aquecimento';
    const same = s => (s.tipo === 'aquecimento') === warm;
    const idx = b.sets.slice(0, si).filter(x => same(setValues(x))).length;
    const pool = (lt?.sets || []).filter(same);
    const ref = pool[idx] || pool[pool.length - 1];
    const tempo = (warm ? null : b.tempo || prevSet?.tempo_seg) || ref?.tempo_seg || null;
    if (warm) return { peso: ref?.peso ?? null, reps: ref?.reps ?? null, tempo, ref };
    const targetReps = num(String(b.target || '').split(/[-–a]/)[0]);
    return {
      peso: prevSet?.peso ?? (si > 0 ? suggestions(b, si - 1).peso : null) ?? ref?.peso ?? null,
      reps: ref?.reps ?? targetReps ?? prevSet?.reps ?? null,
      tempo, ref,
    };
  };

  const setRow = (b, s0, si) => {
    const s = setValues(s0);
    const sug = suggestions(b, si);
    const done = !!s.serieId;
    const typ = SET_TYPES[s.tipo] || SET_TYPES.valida;
    const workIdx = b.sets.slice(0, si + 1).filter(x => isWork(setValues(x).tipo)).length;
    const ref = lastOf(b.exId) ? sug.ref : null;
    const timed = timedOf(b);
    return `<div class="set ${timed ? 'timed' : ''} ${done ? 'done' : ''} t-${s.tipo}" data-b="${b.key}" data-s="${s.key}">
      <button class="tb" data-act="setmenu" aria-label="Série ${si + 1}: ${esc(typ.label)}. Opções">${s.tipo === 'valida' ? workIdx : typ.short}</button>
      <span class="prev">${ref && !!ref.tempo_seg === timed ? fmtSet(ref) : '—'}</span>
      ${timed ? `<input class="in" data-f="tempo_seg" inputmode="numeric" value="${s.tempo_seg ? fmtDuration(s.tempo_seg) : ''}" placeholder="${sug.tempo ? fmtDuration(sug.tempo) : 'seg'}" aria-label="Tempo (segundos ou min:seg)">` : `
      <input class="in" data-f="peso" inputmode="decimal" value="${dec(s.peso)}" placeholder="${sug.peso != null ? dec(sug.peso) : 'kg'}" aria-label="Peso (kg)">
      <input class="in" data-f="reps" inputmode="numeric" value="${s.reps ?? ''}" placeholder="${sug.reps ?? '–'}" aria-label="Repetições">`}
      <input class="in rpe" data-f="rpe" inputmode="decimal" value="${dec(s.rpe)}" placeholder="–" aria-label="RPE">
      ${!timed ? '' : live && !done ? `<button class="go" data-act="hold" aria-label="Abrir temporizador">${ic('play', 'sm')}</button>` : '<span></span>'}
      <button class="ck" data-act="check" aria-label="${done ? 'Desmarcar série' : 'Concluir série'}">${ic('check')}</button>
      ${s.obs ? `<div class="set-obs">${ic('note')} ${esc(s.obs)}</div>` : ''}
    </div>`;
  };

  const blockHtml = (b, bi) => {
    const lt = lastOf(b.exId);
    const best = stats.bestOf(stats.historyOf(b.exId).flatMap(h => h.sets));
    const timed = timedOf(b);
    const doneN = b.sets.filter(s => s.serieId).length;
    const complete = b.sets.length && doneN === b.sets.length;
    return `<section class="ex ${complete ? 'complete' : ''}" data-b="${b.key}">
      <div class="ex-head">
        <span class="ex-num">${complete ? ic('check', 'sm') : bi + 1}</span>
        <div class="grow"><a href="#/exercicio/${encodeURIComponent(b.exId)}" class="ex-title">${esc(b.nome)}</a>
          <div class="ex-meta">
            ${b.grupo ? `<span>${esc(b.grupo)}</span>` : ''}
            ${timed ? (b.tempo ? `<span>${ic('target')} ${fmtDuration(b.tempo)}</span>` : '') : b.target ? `<span>${ic('target')} ${esc(b.target)} reps</span>` : ''}
            <span>${ic('timer')} ${b.rest || defaultRest()}s</span>
            ${timed ? (best.tempo ? `<span>${ic('trophy')} ${fmtDuration(best.tempo)}</span>` : '') : best.e1rm ? `<span>${ic('trophy')} ${fmtNum(best.e1rm, 1)} kg</span>` : ''}
            ${lt ? `<span>${ic('history')} ${esc(relDay(lt.treino.data))}</span>` : '<span class="ink">primeira vez</span>'}
          </div></div>
        <button class="icon-btn" data-act="blockmenu" data-b="${b.key}" aria-label="Opções do exercício">${ic('more')}</button>
      </div>
      <div class="sets">
        <div class="set-head ${timed ? 'timed' : ''}"><span>Série</span><span>Anterior</span>${timed ? '<span>Tempo</span>' : '<span>kg</span><span>Reps</span>'}<span>RPE</span>${timed ? '<span></span>' : ''}<span>${doneN}/${b.sets.length}</span></div>
        ${b.sets.map((s, si) => setRow(b, s, si)).join('')}
      </div>
      <div class="ex-foot"><button class="btn dashed" data-act="addset" data-b="${b.key}">${ic('plus', 'xs')} Série</button></div>
    </section>`;
  };

  const totals = () => {
    let n = 0, vol = 0;
    stats.seriesOf(t.id).forEach(s => { if (isWork(s.tipo)) { n++; vol += (s.peso || 0) * (s.reps || 0); } });
    return { n, vol };
  };

  function render() {
    const keepY = window.scrollY;
    const cur = db.get('Treinos', id);
    const tt = totals();
    const planned = draft.blocks.reduce((a, b) => a + b.sets.length, 0);
    const doneAll = draft.blocks.reduce((a, b) => a + b.sets.filter(s => s.serieId).length, 0);
    main.innerHTML = `
      <div class="sess-head">
        <div class="row between top-a">
          <div class="grow">
            <span class="eyebrow">${live ? 'Treinando agora' : esc(fmtDate(cur.data))}</span>
            <div class="h2" style="margin-top:2px">${esc(cur.rotina_nome || 'Treino livre')}</div>
          </div>
          <button class="icon-btn soft" data-act="sessmenu" aria-label="Opções do treino">${ic('more')}</button>
        </div>
        ${live ? `<div class="sess-time" id="clock">0:00</div>` : `<label>Data do treino<input type="date" id="s-date" value="${esc(cur.data)}" max="${todayStr()}"></label>`}
        <div class="sess-stats">
          <div><b>${doneAll}<span class="muted" style="font-size:.95rem">/${planned}</span></b><small>séries</small></div>
          <div><b>${fmtTon(tt.vol)}</b><small>volume</small></div>
          <div><b>${draft.blocks.length}</b><small>exercícios</small></div>
        </div>
        ${planned ? `<div class="bar"><i style="width:${(doneAll / planned) * 100}%"></i></div>` : ''}
        ${cur.observacao ? `<div class="sess-note">${ic('note', 'xs')} ${esc(cur.observacao)}</div>` : ''}
      </div>
      ${draft.blocks.map(blockHtml).join('') || `<div class="card center"><span class="icontile soft" style="margin:0 auto">${ic('dumbbell')}</span><b>Treino vazio</b><p class="muted small">Adicione o primeiro exercício para começar a registrar.</p></div>`}
      <button class="btn dashed big block" data-act="addex">${ic('plus', 'sm')} Adicionar exercício</button>
      <div class="dock">
        <button class="btn soft" data-act="addex" aria-label="Adicionar exercício">${ic('plus', 'sm')} Exercício</button>
        ${live ? `<button class="btn primary" data-act="finish">${ic('check', 'sm')} Finalizar treino</button>` : `<button class="btn primary" data-act="close">${ic('check', 'sm')} Concluído</button>`}
      </div>`;
    window.scrollTo(0, keepY);
    if (live) tickClock();
  }

  function tickClock() {
    clearInterval(clock);
    const el = () => $('#clock', main);
    const start = new Date(t.inicio).getTime();
    const draw = () => { if (el()) el().textContent = fmtDuration((Date.now() - start) / 1000); };
    draw(); clock = setInterval(draw, 1000);
  }

  const findSet = (bk, sk) => { const b = draft.blocks.find(x => x.key === bk); return { b, s: b?.sets.find(x => x.key === sk), bi: draft.blocks.indexOf(b) }; };
  const persist = () => { renumber(t, draft); saveDraft(t, draft); };

  function commitSet(b, s, bi, row, segundos = null) {
    const si = b.sets.indexOf(s);
    if (timedOf(b)) return commitTimed(b, s, bi, si, row, segundos);
    const sug = suggestions(b, si);
    const read = f => num($(`[data-f="${f}"]`, row).value);
    const peso = read('peso') ?? sug.peso ?? null;
    const reps = read('reps') ?? sug.reps ?? null;
    if (!reps) { toast('Informe as repetições'); $('[data-f="reps"]', row).focus(); return false; }
    const cur = db.get('Treinos', id);
    const rec = db.put('Series', {
      id: uid(), treino_id: id, data: cur.data, exercicio_id: b.exId, exercicio_nome: b.nome, grupo: b.grupo,
      ordem_exercicio: bi + 1, ordem_serie: si + 1, tipo: s.tipo || 'valida', peso, reps, rpe: read('rpe'), observacao: s.obs || '',
    }, { silent: true });
    s.serieId = rec.id;
    persist();
    const v = e1rm(peso, reps);
    if (isWork(rec.tipo) && v) {
      const prev = stats.bestE1rm(b.exId, rec.id);
      if (prev > 0 && v > prev + 1e-9) { toast(`Novo recorde! 1RM est. ${fmtNum(v, 1)} kg (antes ${fmtNum(prev, 1)})`, 4000, 'pr'); haptic([30, 60, 30]); }
    }
    haptic();
    if (live) startRest(b.rest || defaultRest());
    return true;
  }

  function commitTimed(b, s, bi, si, row, segundos) {
    const tempo = segundos || parseTempo($('[data-f="tempo_seg"]', row).value) || suggestions(b, si).tempo;
    if (!tempo) { toast('Informe o tempo ou toque em ▶'); $('[data-f="tempo_seg"]', row).focus(); return false; }
    const rec = db.put('Series', {
      id: uid(), treino_id: id, data: db.get('Treinos', id).data, exercicio_id: b.exId, exercicio_nome: b.nome, grupo: b.grupo,
      ordem_exercicio: bi + 1, ordem_serie: si + 1, tipo: s.tipo || 'valida', peso: null, reps: null, tempo_seg: tempo,
      rpe: num($('[data-f="rpe"]', row).value), observacao: s.obs || '',
    }, { silent: true });
    s.serieId = rec.id;
    persist();
    const prev = stats.bestTempo(b.exId, rec.id);
    if (isWork(rec.tipo) && prev > 0 && tempo > prev) { toast(`Novo recorde! ${fmtDuration(tempo)} (antes ${fmtDuration(prev)})`, 4000, 'pr'); haptic([30, 60, 30]); }
    else if (segundos) toast(`Série salva: ${fmtDuration(tempo)}`);
    haptic();
    if (live) startRest(b.rest || defaultRest());
    return true;
  }

  async function holdSet(b, s, row) {
    const si = b.sets.indexOf(s);
    const target = parseTempo($('[data-f="tempo_seg"]', row).value) || suggestions(b, si).tempo;
    lsSet('rest', null); renderRest(); // o descanso anterior acabou: não apita no meio da série
    const seg = await holdTimer({ title: b.nome, sub: `Série ${si + 1} de ${b.sets.length}`, target });
    if (!seg) return;
    if (commitSet(b, s, draft.blocks.indexOf(b), row, seg)) render();
  }

  function uncommit(s) {
    const r = db.get('Series', s.serieId);
    if (r) { Object.assign(s, { tipo: r.tipo, peso: r.peso, reps: r.reps, tempo_seg: r.tempo_seg, rpe: r.rpe, obs: r.observacao }); db.remove('Series', r.id); }
    s.serieId = null;
    persist();
  }

  async function blockMenu(b) {
    const bi = draft.blocks.indexOf(b);
    const timed = timedOf(b), hasDone = b.sets.some(s => s.serieId);
    const opt = await choose(b.nome, [
      { icon: 'timer', label: 'Tempo de descanso', sub: `${b.rest || defaultRest()} segundos entre séries`, value: 'rest' },
      timed ? { icon: 'target', label: 'Meta de tempo', sub: b.tempo ? `Atual: ${fmtDuration(b.tempo)}` : 'Ex.: 45 ou 1:30', value: 'tempo' }
        : { icon: 'target', label: 'Meta de repetições', sub: b.target ? `Atual: ${b.target}` : 'Ex.: 8-12', value: 'target' },
      // com séries já marcadas não troca: misturaria segundos e repetições no mesmo bloco
      ...(hasDone ? [] : [timed ? { icon: 'dumbbell', label: 'Registrar por peso e repetições', sub: 'Vale para este exercício daqui em diante', value: 'mode' }
        : { icon: 'clock', label: 'Registrar por tempo', sub: 'Isométrico, com temporizador', value: 'mode' }]),
      { icon: 'swap', label: 'Trocar exercício', sub: 'Mantém as séries já feitas', value: 'swap' },
      ...(bi > 0 ? [{ icon: 'up', label: 'Mover para cima', value: 'up' }] : []),
      ...(bi < draft.blocks.length - 1 ? [{ icon: 'down', label: 'Mover para baixo', value: 'down' }] : []),
      { icon: 'trash', label: 'Remover exercício', value: 'del', cls: 'danger' },
    ]);
    if (!opt) return;
    if (opt === 'up' || opt === 'down') {
      const j = opt === 'up' ? bi - 1 : bi + 1;
      [draft.blocks[bi], draft.blocks[j]] = [draft.blocks[j], draft.blocks[bi]];
    } else if (opt === 'swap') {
      const exId = await pickExercise('Trocar por…'); if (!exId) return;
      const ex = stats.exercise(exId);
      Object.assign(b, { exId, nome: ex.nome, grupo: ex.grupo });
      lastCache.delete(exId);
    } else if (opt === 'rest') {
      const v = num(await promptBox('Descanso entre séries (segundos)', String(b.rest || defaultRest())));
      if (v) b.rest = v;
    } else if (opt === 'mode') {
      stats.setTimed(b.exId, !timed);
    } else if (opt === 'tempo') {
      const v = await promptBox('Meta de tempo (segundos ou min:seg)', b.tempo ? String(b.tempo) : '', { placeholder: '45' });
      if (v !== null) b.tempo = parseTempo(v);
    } else if (opt === 'target') {
      const v = await promptBox('Meta de repetições (ex.: 8-12)', b.target || '');
      if (v !== null) b.target = v.trim();
    } else if (opt === 'del') {
      const doneSets = b.sets.filter(s => s.serieId).length;
      if (doneSets && !(await confirmBox(`Remover ${b.nome} e ${doneSets} série(s) registrada(s)?`, 'Remover', true))) return;
      b.sets.forEach(s => s.serieId && db.remove('Series', s.serieId));
      draft.blocks.splice(bi, 1);
    }
    persist(); render();
  }

  async function setMenu(b, s) {
    const vals = setValues(s);
    const tileOf = { valida: '', aquecimento: 'warn', drop: 'run', falha: 'danger' };
    const opt = await choose(`Série ${b.sets.indexOf(s) + 1}`, [
      { sep: 'Tipo da série' },
      ...SET_TYPE_ORDER.map(k => ({
        html: `<span class="icontile ${tileOf[k]} display" style="font-size:1.05rem">${SET_TYPES[k].short}</span><span class="c-main"><b>${esc(SET_TYPES[k].label)}</b><small>${{ valida: 'Conta no volume e nos recordes', aquecimento: 'Não conta no volume', drop: 'Redução de carga logo em seguida', falha: 'Levada até não conseguir mais' }[k]}</small></span>${vals.tipo === k ? `<span class="ink">${ic('check')}</span>` : ''}`,
        value: 'type:' + k,
      })),
      { sep: 'Ações' },
      { icon: 'note', label: vals.obs ? 'Editar observação' : 'Adicionar observação', value: 'obs' },
      { icon: 'copy', label: 'Duplicar série', value: 'dup' },
      { icon: 'trash', label: 'Remover série', value: 'del', cls: 'danger' },
    ]);
    if (!opt) return;
    if (opt.startsWith('type:')) {
      const next = opt.slice(5);
      if (s.serieId) db.put('Series', { id: s.serieId, tipo: next }, { silent: true }); else s.tipo = next;
      saveDraft(t, draft); render(); return;
    }
    if (opt === 'obs') {
      const v = await promptBox('Observação da série', vals.obs || '', { multiline: true }); if (v === null) return;
      if (s.serieId) db.put('Series', { id: s.serieId, observacao: v.trim() }, { silent: true }); else s.obs = v.trim();
    } else if (opt === 'dup') {
      b.sets.splice(b.sets.indexOf(s) + 1, 0, { ...emptySet(vals.tipo), peso: vals.peso, reps: vals.reps, tempo_seg: vals.tempo_seg, rpe: vals.rpe });
    } else if (opt === 'del') {
      if (s.serieId) db.remove('Series', s.serieId);
      b.sets.splice(b.sets.indexOf(s), 1);
    }
    persist(); render();
  }

  async function sessionMenu() {
    const cur = db.get('Treinos', id);
    const opt = await choose('Treino', [
      { icon: 'edit', label: 'Nome do treino', sub: cur.rotina_nome || 'Treino livre', value: 'name' },
      { icon: 'note', label: 'Observação do treino', sub: cur.observacao || 'Como você se sentiu?', value: 'obs' },
      ...(live ? [{ icon: 'calendar', label: 'Alterar data', sub: fmtDate(cur.data), value: 'date' }] : [{ icon: 'refresh', label: 'Reabrir como em andamento', value: 'reopen' }]),
      { icon: 'trash', label: 'Excluir treino', value: 'del', cls: 'danger' },
    ]);
    if (opt === 'date') {
      const d = await modal({ title: 'Data do treino', body: `<input type="date" id="sd" value="${esc(cur.data)}" max="${todayStr()}">`,
        actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: dl => $('#sd', dl).value }] });
      if (d) { db.put('Treinos', { id, data: d }, { silent: true }); stats.seriesOf(id).forEach(s => db.put('Series', { id: s.id, data: d }, { silent: true })); render(); }
    }
    if (opt === 'name') { const v = await promptBox('Nome do treino', cur.rotina_nome || ''); if (v !== null) { db.put('Treinos', { id, rotina_nome: v.trim() }, { silent: true }); render(); } }
    if (opt === 'obs') { const v = await promptBox('Observação do treino', cur.observacao || '', { multiline: true }); if (v !== null) { db.put('Treinos', { id, observacao: v.trim() }, { silent: true }); render(); } }
    if (opt === 'reopen') { db.put('Treinos', { id, inicio: cur.inicio || nowLocal(), fim: '' }, { silent: true }); nav(`#/treino/${id}`, true); }
    if (opt === 'del' && await confirmBox('Excluir este treino e todas as séries dele?', 'Excluir', true)) {
      stats.seriesOf(id).forEach(s => db.remove('Series', s.id));
      db.remove('Treinos', id);
      db.setMeta(draftKey(id), undefined);
      toast('Treino excluído'); nav('#/');
    }
  }

  async function finish() {
    const tt = totals();
    const cur = db.get('Treinos', id);
    if (!tt.n) {
      if (await confirmBox('Nenhuma série registrada. Descartar este treino?', 'Descartar', true)) {
        db.remove('Treinos', id); db.setMeta(draftKey(id), undefined); lsSet('rest', null); renderRest(); nav('#/');
      }
      return;
    }
    const pending = draft.blocks.reduce((a, b) => a + b.sets.filter(s => !s.serieId).length, 0);
    if (!(await confirmBox(pending ? `Finalizar? ${pending} série(s) não marcada(s) serão descartadas.` : 'Finalizar treino?', 'Finalizar'))) return;
    const fim = nowLocal();
    db.put('Treinos', { id, fim });
    draft.blocks.forEach(b => { b.sets = b.sets.filter(s => s.serieId); });
    draft.blocks = draft.blocks.filter(b => b.sets.length);
    db.setMeta(draftKey(id), undefined);
    lsSet('rest', null); renderRest();
    const dur = (new Date(fim) - new Date(cur.inicio)) / 1000;
    const prs = stats.recentPRs(cur.data).filter(p => p.s.treino_id === id);
    const exN = new Set(stats.seriesOf(id).map(s => s.exercicio_id)).size;
    await modal({
      bare: true,
      body: `<div class="celebrate">
          <div class="medal">${ic(prs.length ? 'trophy' : 'check')}</div>
          <span class="eyebrow">${esc(cur.rotina_nome || 'Treino livre')}</span>
          <div class="h1">${prs.length ? `${prs.length} recorde${prs.length > 1 ? 's' : ''}!` : 'Treino concluído!'}</div>
          <p class="muted small">${prs.length ? 'Você superou sua melhor marca. Excelente sessão.' : 'Mais um na conta. Consistência é o que gera resultado.'}</p>
        </div>
        <div class="kpis two">
          <div class="kpi accent"><span class="v">${fmtDuration(dur)}</span><span class="l">duração</span></div>
          <div class="kpi"><span class="v">${fmtTon(tt.vol).replace(/ (kg|t)$/, '<small>$1</small>')}</span><span class="l">volume</span></div>
          <div class="kpi"><span class="v">${tt.n}</span><span class="l">séries válidas</span></div>
          <div class="kpi"><span class="v">${exN}</span><span class="l">exercícios</span></div>
        </div>
        ${prs.length ? `<div class="stack tight">${prs.map(p => `<div class="pr-row"><span class="icontile gold">${ic('trophy', 'sm')}</span>
          <span class="li-main"><span class="li-title">${esc(p.nome)}</span><span class="li-sub">${p.tempo ? `${fmtDuration(p.v)} segurando` : `${fmtKg(p.s.peso)} × ${p.s.reps} · 1RM est. ${fmtNum(p.v, 1)} kg`}</span></span>
          <span class="tiny ink" style="font-weight:700">+${fmtNum(p.v - p.prev, 1)}${p.tempo ? 's' : ''}</span></div>`).join('')}</div>` : ''}`,
      actions: [{ label: 'Fechar', cls: 'primary big', value: true }],
    });
    nav('#/');
  }

  main.onclick = async e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act;
    const row = el.closest('.set');
    const { b, s, bi } = row ? findSet(row.dataset.b, row.dataset.s) : { b: draft.blocks.find(x => x.key === el.dataset.b) };
    if (act === 'check' && b && s) {
      if (s.serieId) uncommit(s); else if (!commitSet(b, s, bi, row)) return;
      render();
    } else if (act === 'hold' && b && s) { holdSet(b, s, row);
    } else if (act === 'type' && s) {
      const cur = setValues(s).tipo || 'valida';
      const next = SET_TYPE_ORDER[(SET_TYPE_ORDER.indexOf(cur) + 1) % SET_TYPE_ORDER.length];
      if (s.serieId) db.put('Series', { id: s.serieId, tipo: next }, { silent: true }); else s.tipo = next;
      saveDraft(t, draft); render();
      toast(SET_TYPES[next].label, 1000);
    } else if (act === 'setmenu' && b && s) setMenu(b, s);
    else if (act === 'blockmenu' && b) blockMenu(b);
    else if (act === 'addset' && b) {
      const lastS = b.sets.length ? setValues(b.sets[b.sets.length - 1]) : null;
      b.sets.push(emptySet(lastS?.tipo === 'aquecimento' ? 'valida' : (lastS?.tipo || 'valida')));
      saveDraft(t, draft); render();
    } else if (act === 'addex') {
      const exId = await pickExercise(); if (!exId) return;
      const ex = stats.exercise(exId);
      draft.blocks.push({ key: uid(), exId, nome: ex.nome, grupo: ex.grupo, rest: null, target: '', sets: [emptySet(), emptySet(), emptySet()] });
      saveDraft(t, draft); render();
      window.scrollTo(0, document.body.scrollHeight);
    } else if (act === 'sessmenu') sessionMenu();
    else if (act === 'finish') finish();
    else if (act === 'close') { saveDraft(t, draft); nav('#/historico'); }
  };

  main.onchange = e => {
    const inp = e.target;
    if (inp.id === 's-date') {
      if (!inp.value) return;
      db.put('Treinos', { id, data: inp.value }, { silent: true });
      stats.seriesOf(id).forEach(s => db.put('Series', { id: s.id, data: inp.value }, { silent: true }));
      return;
    }
    const row = inp.closest('.set'); if (!row || !inp.dataset.f) return;
    const { s } = findSet(row.dataset.b, row.dataset.s); if (!s) return;
    const v = inp.dataset.f === 'tempo_seg' ? parseTempo(inp.value) : num(inp.value);
    if (inp.dataset.f === 'tempo_seg') {
      if (s.serieId && !v) { toast('O tempo não pode ficar vazio'); render(); return; }
      inp.value = v ? fmtDuration(v) : '';
    }
    if (s.serieId) {
      if (inp.dataset.f === 'reps' && !v) { toast('Repetições não podem ficar vazias'); render(); return; }
      db.put('Series', { id: s.serieId, [inp.dataset.f]: v }, { silent: true });
    } else { s[inp.dataset.f] = v; saveDraft(t, draft); }
  };

  render();
  if (live) keepAwake(true);
  const onVis = () => { if (document.visibilityState === 'visible' && live) keepAwake(true); };
  document.addEventListener('visibilitychange', onVis);

  return {
    title: live ? 'Treinando' : 'Editar treino',
    // atualiza quando chegam dados novos da planilha, sem atrapalhar quem está digitando
    refresh: () => { if (!db.get('Treinos', id)) { nav('#/', true); return; } if (!document.activeElement?.matches('input, textarea')) { draft = loadLayout(db.get('Treinos', id) || t); render(); } },
    cleanup: () => { clearInterval(clock); keepAwake(false); document.removeEventListener('visibilitychange', onVis); main.onclick = null; main.onchange = null; },
  };
}
