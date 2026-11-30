// Tela de treino: registro ao vivo série a série, edição de treinos passados e cronômetro de descanso.
import * as db from './db.js';
import * as stats from './stats.js';
import { esc, $, $$, uid, num, nowLocal, todayStr, fmtDate, fmtKg, fmtNum, fmtTon, fmtDuration, e1rm, isWork, SET_TYPES, SET_TYPE_ORDER, lsGet, lsSet, relDay } from './util.js';
import { toast, modal, confirmBox, promptBox, choose, pickExercise } from './ui.js';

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
      rest: it.descanso || null, target: it.reps || '',
      sets: Array.from({ length: Math.max(1, it.series || 3) }, () => emptySet()),
    };
  });
  db.setMeta(draftKey(t.id), { blocks });
  return t;
}

export function newPastWorkout(date) {
  return db.put('Treinos', { id: uid(), data: date || todayStr(), inicio: '', fim: '', rotina_id: '', rotina_nome: '', observacao: '' });
}

const emptySet = (tipo = 'valida') => ({ key: uid(), serieId: null, tipo, peso: null, reps: null, rpe: null, obs: '' });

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
  return { ...s, tipo: r.tipo || 'valida', peso: r.peso, reps: r.reps, rpe: r.rpe, obs: r.observacao || '' };
}

/* ---------------- cronômetro de descanso ---------------- */

let restTick, audioCtx;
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
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25, 0.5].forEach(t0 => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
      const t = audioCtx.currentTime + t0;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.start(t); o.stop(t + 0.2);
    });
  } catch { /* sem áudio */ }
}
export function startRest(sec) {
  // cria o contexto de áudio dentro do toque do usuário (exigência dos navegadores)
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); } catch { /* */ }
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
      bar.innerHTML = `<div class="rest-done">Descanso terminado 💪</div>`;
      bar.classList.add('done');
      try { navigator.vibrate?.([400, 150, 400, 150, 400]); } catch { /* */ }
      beep();
      setTimeout(() => { bar.classList.remove('done'); renderRest(); }, 3500);
      return;
    }
    const pct = Math.max(0, Math.min(100, (left / st.total) * 100));
    bar.innerHTML = `
      <div class="rest-prog" style="width:${pct}%"></div>
      <button class="rest-btn" data-rest="-15">−15</button>
      <div class="rest-time"><small>Descanso</small>${fmtDuration(left)}</div>
      <button class="rest-btn" data-rest="15">+15</button>
      <button class="rest-btn" data-rest="skip">Pular</button>`;
  };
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

  const suggestions = (b, si) => {
    const lt = lastOf(b.exId);
    const prevSet = si > 0 ? setValues(b.sets[si - 1]) : null;
    // compara aquecimento com aquecimento e série válida com série válida
    const warm = (setValues(b.sets[si]).tipo || 'valida') === 'aquecimento';
    const same = s => (s.tipo === 'aquecimento') === warm;
    const idx = b.sets.slice(0, si).filter(x => same(setValues(x))).length;
    const pool = (lt?.sets || []).filter(same);
    const ref = pool[idx] || pool[pool.length - 1];
    if (warm) return { peso: ref?.peso ?? null, reps: ref?.reps ?? null };
    const targetReps = num(String(b.target || '').split(/[-–a]/)[0]);
    return {
      peso: prevSet?.peso ?? (si > 0 ? suggestions(b, si - 1).peso : null) ?? ref?.peso ?? null,
      reps: ref?.reps ?? targetReps ?? prevSet?.reps ?? null,
    };
  };

  const setRow = (b, s0, si) => {
    const s = setValues(s0);
    const sug = suggestions(b, si);
    const done = !!s.serieId;
    const typ = SET_TYPES[s.tipo] || SET_TYPES.valida;
    return `<div class="set ${done ? 'done' : ''} t-${s.tipo}" data-b="${b.key}" data-s="${s.key}">
      <button class="set-type" data-act="type" title="${esc(typ.label)}">${s.tipo === 'valida' ? si + 1 : typ.short}</button>
      <input class="in" data-f="peso" inputmode="decimal" value="${dec(s.peso)}" placeholder="${sug.peso != null ? dec(sug.peso) : 'kg'}" aria-label="Peso (kg)">
      <input class="in" data-f="reps" inputmode="numeric" value="${s.reps ?? ''}" placeholder="${sug.reps ?? 'reps'}" aria-label="Repetições">
      <input class="in rpe" data-f="rpe" inputmode="decimal" value="${dec(s.rpe)}" placeholder="RPE" aria-label="RPE">
      <button class="set-check" data-act="check" aria-label="${done ? 'Desmarcar' : 'Concluir série'}">✓</button>
      <button class="set-more" data-act="setmenu" aria-label="Mais opções">⋯</button>
      ${s.obs ? `<div class="set-obs">📝 ${esc(s.obs)}</div>` : ''}
    </div>`;
  };

  const blockHtml = (b, bi) => {
    const lt = lastOf(b.exId);
    const best = stats.bestOf(stats.historyOf(b.exId).flatMap(h => h.sets));
    const lastTxt = lt ? lt.sets.filter(s => isWork(s.tipo)).map(s => `${fmtNum(s.peso ?? 0, 2)}×${s.reps ?? '–'}`).join(' · ') : '';
    return `<section class="card block" data-b="${b.key}">
      <div class="block-head">
        <div><a href="#/exercicio/${encodeURIComponent(b.exId)}" class="block-title">${bi + 1}. ${esc(b.nome)}</a>
          <div class="muted small">${esc(b.grupo || '')}${b.target ? ` · meta ${esc(b.target)} reps` : ''}${best.e1rm ? ` · 1RM est. ${fmtNum(best.e1rm, 1)} kg` : ''}</div></div>
        <button class="icon-btn" data-act="blockmenu" data-b="${b.key}" aria-label="Opções do exercício">⋯</button>
      </div>
      ${lt ? `<div class="last">Última vez (${esc(relDay(lt.treino.data))}): ${esc(lastTxt || '—')}</div>` : '<div class="last">Primeira vez neste exercício</div>'}
      <div class="set-head"><span>Série</span><span>kg</span><span>reps</span><span>RPE</span><span></span><span></span></div>
      ${b.sets.map((s, si) => setRow(b, s, si)).join('')}
      <button class="btn ghost small block" data-act="addset" data-b="${b.key}">+ Série</button>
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
    main.innerHTML = `
      <div class="session-head card">
        <div class="row between">
          <div>
            <div class="h2">${esc(cur.rotina_nome || 'Treino livre')}</div>
            <div class="muted small">${live ? `Em andamento · <span id="clock"></span>` : esc(fmtDate(cur.data))}</div>
          </div>
          <button class="icon-btn" data-act="sessmenu" aria-label="Opções do treino">⋯</button>
        </div>
        <div class="row gap">
          <label class="grow">Data<input type="date" id="s-date" value="${esc(cur.data)}"></label>
          <div class="stat-mini"><b>${tt.n}</b><small>séries</small></div>
          <div class="stat-mini"><b>${fmtTon(tt.vol)}</b><small>volume</small></div>
        </div>
        ${cur.observacao ? `<div class="set-obs">📝 ${esc(cur.observacao)}</div>` : ''}
      </div>
      ${draft.blocks.map(blockHtml).join('') || '<p class="empty">Nenhum exercício ainda. Adicione o primeiro abaixo.</p>'}
      <button class="btn block" data-act="addex">+ Adicionar exercício</button>
      ${live ? '<button class="btn primary block big" data-act="finish">Finalizar treino</button>' : '<button class="btn primary block" data-act="close">Concluído</button>'}
      <div class="spacer"></div>`;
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

  function commitSet(b, s, bi, row) {
    const si = b.sets.indexOf(s);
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
      if (prev > 0 && v > prev + 1e-9) toast(`🏆 Recorde! 1RM est. ${fmtNum(v, 1)} kg (antes ${fmtNum(prev, 1)})`, 4000);
    }
    if (live) startRest(b.rest || defaultRest());
    return true;
  }

  function uncommit(s) {
    const r = db.get('Series', s.serieId);
    if (r) { Object.assign(s, { tipo: r.tipo, peso: r.peso, reps: r.reps, rpe: r.rpe, obs: r.observacao }); db.remove('Series', r.id); }
    s.serieId = null;
    persist();
  }

  async function blockMenu(b) {
    const bi = draft.blocks.indexOf(b);
    const opt = await choose(b.nome, [
      ...(bi > 0 ? [{ label: '↑ Mover para cima', value: 'up' }] : []),
      ...(bi < draft.blocks.length - 1 ? [{ label: '↓ Mover para baixo', value: 'down' }] : []),
      { label: '⇄ Trocar exercício', value: 'swap' },
      { label: `⏱ Descanso (${b.rest || defaultRest()} s)`, value: 'rest' },
      { label: '🎯 Meta de repetições', value: 'target' },
      { label: '🗑 Remover exercício', value: 'del', cls: 'danger' },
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
    const opt = await choose('Série', [
      { label: '📝 Observação', value: 'obs' },
      { label: '⧉ Duplicar série', value: 'dup' },
      { label: '🗑 Remover série', value: 'del', cls: 'danger' },
    ]);
    if (!opt) return;
    const vals = setValues(s);
    if (opt === 'obs') {
      const v = await promptBox('Observação da série', vals.obs || '', { multiline: true }); if (v === null) return;
      if (s.serieId) db.put('Series', { id: s.serieId, observacao: v.trim() }, { silent: true }); else s.obs = v.trim();
    } else if (opt === 'dup') {
      b.sets.splice(b.sets.indexOf(s) + 1, 0, { ...emptySet(vals.tipo), peso: vals.peso, reps: vals.reps, rpe: vals.rpe });
    } else if (opt === 'del') {
      if (s.serieId) db.remove('Series', s.serieId);
      b.sets.splice(b.sets.indexOf(s), 1);
    }
    persist(); render();
  }

  async function sessionMenu() {
    const cur = db.get('Treinos', id);
    const opt = await choose('Treino', [
      { label: '✏️ Nome do treino', value: 'name' },
      { label: '📝 Observação do treino', value: 'obs' },
      ...(live ? [] : [{ label: '↺ Reabrir como em andamento', value: 'reopen' }]),
      { label: '🗑 Excluir treino', value: 'del', cls: 'danger' },
    ]);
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
    await modal({
      title: 'Treino concluído 🎉',
      body: `<div class="grid3">
        <div class="stat"><b>${fmtDuration(dur)}</b><small>duração</small></div>
        <div class="stat"><b>${tt.n}</b><small>séries</small></div>
        <div class="stat"><b>${fmtTon(tt.vol)}</b><small>volume</small></div></div>
        ${prs.length ? `<h3>Recordes</h3><ul class="plain">${prs.map(p => `<li>🏆 ${esc(p.nome)} — ${fmtKg(p.s.peso)} × ${p.s.reps} (1RM est. ${fmtNum(p.v, 1)})</li>`).join('')}</ul>` : ''}`,
      actions: [{ label: 'Fechar', cls: 'primary', value: true }],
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
    const v = num(inp.value);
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
    refresh: () => { if (!document.activeElement?.matches('input, textarea')) { draft = loadLayout(db.get('Treinos', id) || t); render(); } },
    cleanup: () => { clearInterval(clock); keepAwake(false); document.removeEventListener('visibilitychange', onVis); main.onclick = null; main.onchange = null; },
  };
}
