// Componentes de interface compartilhados: aviso, folhas inferiores, seletor de exercício, gráficos.
import { esc, $, $$, uid, ic } from './util.js';
import { GROUPS, EQUIPMENT } from './exercises.js';
import * as db from './db.js';
import * as stats from './stats.js';

export function toast(msg, ms = 2600, cls = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + cls; el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 350); }, ms);
}

export const haptic = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* */ } };

/** Folha inferior genérica. `body` é HTML; `onMount(dialog, close)` liga eventos. Resolve com o valor do botão. */
export function modal({ title = '', body = '', actions = [], onMount, full = false, bare = false }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal' + (full ? ' full' : '');
    dlg.innerHTML = `
      <div class="sheet-handle"></div>
      ${bare ? '' : `<div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-x aria-label="Fechar">${ic('x')}</button></div>`}
      <div class="modal-body">${body}</div>
      ${actions.length ? `<div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.cls || 'soft'}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}`;
    document.body.appendChild(dlg);
    let done = false;
    const close = v => { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
    dlg.addEventListener('click', e => { if (e.target === dlg) close(null); });
    $('[data-x]', dlg)?.addEventListener('click', () => close(null));
    $$('.modal-actions [data-i]', dlg).forEach(b => {
      b.onclick = () => { const a = actions[+b.dataset.i]; close(typeof a.value === 'function' ? a.value(dlg) : a.value); };
    });
    dlg.showModal();
    onMount?.(dlg, close);
  });
}

export function confirmBox(msg, okLabel = 'Confirmar', danger = false) {
  return modal({ title: msg, actions: [{ label: 'Cancelar', value: false }, { label: okLabel, cls: danger ? 'danger' : 'primary', value: true }] }).then(Boolean);
}

export function promptBox(title, value = '', { multiline = false, placeholder = '', inputmode = '' } = {}) {
  const field = multiline
    ? `<textarea id="pb" rows="4" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
    : `<input id="pb" value="${esc(value)}" placeholder="${esc(placeholder)}" ${inputmode ? `inputmode="${inputmode}"` : ''}>`;
  return modal({
    title, body: field,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => $('#pb', d).value }],
    onMount: d => setTimeout(() => $('#pb', d).focus(), 80),
  });
}

/** Lista de opções. Cada opção: {label, sub, icon, tile, cls, value} ou {sep: 'Título'}. */
export function choiceHtml(o, i) {
  if (o.sep) return `<div class="choice-sep">${esc(o.sep)}</div>`;
  if (o.html) return `<button class="choice ${o.cls || ''}" data-c="${i}">${o.html}</button>`;
  return `<button class="choice ${o.cls || ''}" data-c="${i}">
    ${o.icon ? `<span class="icontile ${o.tile || ''}">${ic(o.icon, 'sm')}</span>` : ''}
    <span class="c-main"><b>${esc(o.label)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span>
    ${o.trail || ''}</button>`;
}
export function choose(title, options) {
  return modal({
    title,
    body: `<div class="choice-list">${options.map(choiceHtml).join('')}</div>`,
    onMount: (d, close) => $$('[data-c]', d).forEach(b => { b.onclick = () => close(options[+b.dataset.c].value); }),
  });
}

const initials = s => String(s || '?').split(/\s+/).filter(w => w.length > 2 || /^[A-Z]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

/** Seletor de exercício com busca, filtro por grupo e criação de exercício próprio. */
export function pickExercise(title = 'Adicionar exercício') {
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const recent = new Map();
  stats.treinos().slice(0, 30).forEach((t, i) => stats.seriesOf(t.id).forEach(s => { if (!recent.has(s.exercicio_id)) recent.set(s.exercicio_id, i); }));
  return modal({
    title, full: true,
    body: `
      <div class="searchbox">${ic('search')}<input id="pk-q" type="search" placeholder="Buscar exercício" autocomplete="off"></div>
      <div class="chips scroll-x" id="pk-g"><button class="chip on" data-g="">Todos</button>${GROUPS.map(g => `<button class="chip" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div>
      <div id="pk-list" class="pick-list"></div>
      <button class="btn dashed block" id="pk-new">${ic('plus', 'sm')} Criar exercício próprio</button>`,
    onMount: (d, close) => {
      let group = '';
      const list = $('#pk-list', d), q = $('#pk-q', d);
      const draw = () => {
        const term = norm(q.value.trim());
        const items = [...stats.exercises().values()].filter(e => (!group || e.grupo === group) && (!term || norm(e.nome).includes(term)));
        items.sort((a, b) => {
          const ra = recent.has(a.id) ? recent.get(a.id) : 999, rb = recent.has(b.id) ? recent.get(b.id) : 999;
          return term || group ? a.nome.localeCompare(b.nome) : (ra - rb) || a.nome.localeCompare(b.nome);
        });
        list.innerHTML = items.slice(0, 200).map(e => `
          <button class="pick-item" data-id="${esc(e.id)}">
            <span class="icontile ${recent.has(e.id) ? 'soft' : ''}">${esc(initials(e.nome))}</span>
            <span class="c-main"><span>${esc(e.nome)}</span><small>${esc(e.grupo)} · ${esc(e.equipamento || '')}${e.por_tempo ? ' · por tempo' : ''}${recent.has(e.id) ? ' · recente' : ''}</small></span>
          </button>`).join('') || '<p class="empty">Nada encontrado.</p>';
      };
      q.oninput = draw;
      $$('#pk-g .chip', d).forEach(c => { c.onclick = () => { $$('#pk-g .chip', d).forEach(x => x.classList.remove('on')); c.classList.add('on'); group = c.dataset.g; draw(); }; });
      list.onclick = e => { const b = e.target.closest('[data-id]'); if (b) close(b.dataset.id); };
      $('#pk-new', d).onclick = async () => {
        const ex = await editExercise({ nome: q.value.trim(), grupo: group || 'Peito', equipamento: 'Halter' });
        if (ex) close(ex.id);
      };
      draw();
    },
  });
}

export async function editExercise(ex) {
  const isNew = !ex.id;
  const res = await modal({
    title: isNew ? 'Novo exercício' : 'Editar exercício',
    body: `
      <label>Nome<input id="ee-n" value="${esc(ex.nome || '')}" placeholder="Ex.: Supino inclinado no cabo"></label>
      <div class="grid2">
        <label>Grupo muscular<select id="ee-g">${GROUPS.map(g => `<option ${g === ex.grupo ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
        <label>Equipamento<select id="ee-e">${EQUIPMENT.map(g => `<option ${g === ex.equipamento ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
      </div>
      <label>Como registrar<select id="ee-t"><option value="0">Peso e repetições</option><option value="1" ${ex.por_tempo ? 'selected' : ''}>Tempo (isométrico, com temporizador)</option></select></label>`,
    actions: [{ label: 'Cancelar', value: null }, {
      label: 'Salvar', cls: 'primary',
      value: d => ({ nome: $('#ee-n', d).value.trim(), grupo: $('#ee-g', d).value, equipamento: $('#ee-e', d).value, por_tempo: $('#ee-t', d).value === '1' }),
    }],
  });
  if (!res || !res.nome) return null;
  return db.put('Exercicios', { id: ex.id || 'c-' + uid(), ...res });
}

/** Anel de progresso em SVG. */
export function ring(value, max, { size = 86, stroke = 9, cls = '', inner = '' } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const pct = max ? Math.min(1, value / max) : 0;
  return `<div class="ring ${cls}" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 ${size} ${size}"><circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
    <circle class="val" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - pct)).toFixed(1)}"/></svg>
    ${inner}</div>`;
}

let chartId = 0;
/** Gráfico de linha com área em SVG. points = [{x: label, y: number}] */
export function lineChart(points, { height = 150, fmt = v => v, color = "accent" } = {}) {
  if (points.length < 2) return '<p class="muted small">Registre mais sessões para ver a evolução.</p>';
  const id = 'g' + (++chartId);
  const W = 320, H = height, L = 30, R = 10, T = 18, B = 22;
  const ys = points.map(p => p.y);
  let min = Math.min(...ys), max = Math.max(...ys);
  const pad = (max - min) * 0.15 || 1; min -= pad; max += pad;
  // com `t` (timestamp) o eixo X respeita a distância entre as datas
  const ts = points.every(p => p.t !== undefined) ? points.map(p => p.t) : null;
  const t0 = ts ? ts[0] : 0, tSpan = ts ? (ts[ts.length - 1] - t0) || 1 : 1;
  const sx = i => L + ((ts ? (ts[i] - t0) / tSpan : i / (points.length - 1)) * (W - L - R));
  const sy = v => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const pts = points.map((p, i) => [sx(i), sy(p.y)]);
  // curva suave (Catmull-Rom → Bézier)
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  const area = `${d} L${last[0].toFixed(1)},${H - B} L${pts[0][0].toFixed(1)},${H - B} Z`;
  const hi = Math.max(...ys), lo = Math.min(...ys);
  return `<svg class="chart ${color}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução">
    <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--${color})" stop-opacity=".35"/><stop offset="1" stop-color="var(--${color})" stop-opacity="0"/></linearGradient></defs>
    <line x1="${L}" x2="${W - R}" y1="${sy(hi)}" y2="${sy(hi)}" class="grid"/>
    <line x1="${L}" x2="${W - R}" y1="${sy(lo)}" y2="${sy(lo)}" class="grid"/>
    <text x="0" y="${sy(hi) + 3.5}" class="axis">${esc(fmt(hi))}</text>
    <text x="0" y="${sy(lo) + 3.5}" class="axis">${esc(fmt(lo))}</text>
    <path d="${area}" class="area" fill="url(#${id})"/>
    <path d="${d}" class="line"/>
    ${pts.map((p, i) => i === pts.length - 1 ? '' : `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6" class="dot"/>`).join('')}
    <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="5.5" class="dot last"/>
    <text x="${last[0].toFixed(1)}" y="${(last[1] - 10).toFixed(1)}" class="tip" text-anchor="end">${esc(fmt(points[points.length - 1].y))}</text>
    <text x="${L}" y="${H - 4}" class="axis">${esc(points[0].x)}</text>
    <text x="${W - R}" y="${H - 4}" class="axis" text-anchor="end">${esc(points[points.length - 1].x)}</text>
  </svg>`;
}

/** Barras horizontais. rows = [{label, value, text, sub}] */
export function hbars(rows) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div class="hbars">${rows.map(r => `
    <div class="hbar"><span class="hbar-l">${esc(r.label)}</span>
      <span class="hbar-t"><span class="hbar-f" style="width:${Math.max(3, (r.value / max) * 100)}%"></span></span>
      <span class="hbar-v"><b>${esc(r.text ?? r.value)}</b>${r.sub ? ` <span class="tiny">${esc(r.sub)}</span>` : ''}</span></div>`).join('')}</div>`;
}

/** Colunas verticais. rows = [{label, value, text}]; a última é destacada como atual. */
export function vbars(rows, cls = '') {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div class="vbars ${cls}">${rows.map((r, i) => `
    <div class="vbar ${i === rows.length - 1 ? 'cur' : ''}"><span class="vbar-v">${r.value ? esc(r.text ?? r.value) : ''}</span>
      <span class="vbar-t"><span class="vbar-f" style="height:${r.value ? Math.max(6, (r.value / max) * 100) : 0}%"></span></span>
      <span class="vbar-l">${esc(r.label)}</span></div>`).join('')}</div>`;
}
