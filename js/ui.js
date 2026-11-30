// Componentes de interface compartilhados: aviso, diálogos, seletor de exercício, gráficos.
import { esc, $, $$, uid } from './util.js';
import { GROUPS, EQUIPMENT } from './exercises.js';
import * as db from './db.js';
import * as stats from './stats.js';

export function toast(msg, ms = 2600) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms);
}

/** Diálogo genérico. `body` é HTML; `onMount(dialog, close)` liga eventos. Resolve com o valor do botão. */
export function modal({ title = '', body = '', actions = [], onMount, full = false }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal' + (full ? ' full' : '');
    dlg.innerHTML = `
      <div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-x aria-label="Fechar">✕</button></div>
      <div class="modal-body">${body}</div>
      ${actions.length ? `<div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}`;
    document.body.appendChild(dlg);
    let done = false;
    const close = v => { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
    dlg.addEventListener('click', e => { if (e.target === dlg) close(null); });
    $('[data-x]', dlg).onclick = () => close(null);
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

export function promptBox(title, value = '', { multiline = false, placeholder = '' } = {}) {
  const field = multiline
    ? `<textarea id="pb" rows="4" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
    : `<input id="pb" value="${esc(value)}" placeholder="${esc(placeholder)}">`;
  return modal({
    title, body: field,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => $('#pb', d).value }],
    onMount: d => setTimeout(() => $('#pb', d).focus(), 50),
  });
}

export function choose(title, options) {
  return modal({
    title,
    body: `<div class="choice-list">${options.map((o, i) => `<button class="choice ${o.cls || ''}" data-c="${i}">${o.html || esc(o.label)}</button>`).join('')}</div>`,
    onMount: (d, close) => $$('[data-c]', d).forEach(b => { b.onclick = () => close(options[+b.dataset.c].value); }),
  });
}

/** Seletor de exercício com busca, filtro por grupo e criação de exercício próprio. */
export function pickExercise(title = 'Adicionar exercício') {
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // ordena: mais usados recentemente primeiro dentro da busca vazia
  const recent = new Map();
  stats.treinos().slice(0, 30).forEach((t, i) => stats.seriesOf(t.id).forEach(s => { if (!recent.has(s.exercicio_id)) recent.set(s.exercicio_id, i); }));
  return modal({
    title, full: true,
    body: `
      <input id="pk-q" type="search" placeholder="Buscar exercício…" autocomplete="off">
      <div class="chips scroll-x" id="pk-g"><button class="chip on" data-g="">Todos</button>${GROUPS.map(g => `<button class="chip" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div>
      <div id="pk-list" class="pick-list"></div>
      <button class="btn ghost block" id="pk-new">+ Criar exercício próprio</button>`,
    onMount: (d, close) => {
      let group = '';
      const list = $('#pk-list', d), q = $('#pk-q', d);
      const draw = () => {
        const term = norm(q.value.trim());
        let items = [...stats.exercises().values()].filter(e => (!group || e.grupo === group) && (!term || norm(e.nome).includes(term)));
        items.sort((a, b) => {
          const ra = recent.has(a.id) ? recent.get(a.id) : 999, rb = recent.has(b.id) ? recent.get(b.id) : 999;
          return term || group ? a.nome.localeCompare(b.nome) : (ra - rb) || a.nome.localeCompare(b.nome);
        });
        list.innerHTML = items.slice(0, 200).map(e => `
          <button class="pick-item" data-id="${esc(e.id)}"><span>${esc(e.nome)}${recent.has(e.id) ? ' <small class="muted">• recente</small>' : ''}</span><small>${esc(e.grupo)} · ${esc(e.equipamento || '')}</small></button>`).join('')
          || '<p class="muted center">Nada encontrado.</p>';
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
      <label>Nome<input id="ee-n" value="${esc(ex.nome || '')}"></label>
      <label>Grupo muscular<select id="ee-g">${GROUPS.map(g => `<option ${g === ex.grupo ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
      <label>Equipamento<select id="ee-e">${EQUIPMENT.map(g => `<option ${g === ex.equipamento ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label>`,
    actions: [{ label: 'Cancelar', value: null }, {
      label: 'Salvar', cls: 'primary',
      value: d => ({ nome: $('#ee-n', d).value.trim(), grupo: $('#ee-g', d).value, equipamento: $('#ee-e', d).value }),
    }],
  });
  if (!res || !res.nome) return null;
  return db.put('Exercicios', { id: ex.id || 'c-' + uid(), ...res });
}

/** Gráfico de linha simples em SVG. points = [{x: label, y: number}] */
export function lineChart(points, { height = 140, fmt = v => v } = {}) {
  if (points.length < 2) return '<p class="muted small">Registre mais sessões para ver o gráfico.</p>';
  const W = 320, H = height, P = 26;
  const ys = points.map(p => p.y);
  let min = Math.min(...ys), max = Math.max(...ys);
  if (min === max) { min -= 1; max += 1; }
  const sx = i => P + (i * (W - P * 1.5)) / (points.length - 1);
  const sy = v => H - 20 - ((v - min) * (H - 40)) / (max - min);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução">
    <line x1="${P}" x2="${W - P / 2}" y1="${sy(max)}" y2="${sy(max)}" class="grid"/>
    <line x1="${P}" x2="${W - P / 2}" y1="${sy(min)}" y2="${sy(min)}" class="grid"/>
    <text x="2" y="${sy(max) + 4}" class="axis">${esc(fmt(max))}</text>
    <text x="2" y="${sy(min) + 4}" class="axis">${esc(fmt(min))}</text>
    <path d="${path}" class="line"/>
    ${points.map((p, i) => `<circle cx="${sx(i)}" cy="${sy(p.y)}" r="${i === points.length - 1 ? 4 : 2.5}" class="dot"/>`).join('')}
    <text x="${P}" y="${H - 4}" class="axis">${esc(points[0].x)}</text>
    <text x="${W - P / 2}" y="${H - 4}" class="axis" text-anchor="end">${esc(last.x)}</text>
  </svg>`;
}

/** Barras horizontais. rows = [{label, value, text}] */
export function hbars(rows) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div class="hbars">${rows.map(r => `
    <div class="hbar"><span class="hbar-l">${esc(r.label)}</span>
      <span class="hbar-t"><span class="hbar-f" style="width:${Math.max(2, (r.value / max) * 100)}%"></span></span>
      <span class="hbar-v">${esc(r.text ?? r.value)}</span></div>`).join('')}</div>`;
}

/** Colunas verticais pequenas. rows = [{label, value, text}] */
export function vbars(rows) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div class="vbars">${rows.map(r => `
    <div class="vbar"><span class="vbar-v">${esc(r.text ?? r.value)}</span>
      <span class="vbar-t"><span class="vbar-f" style="height:${r.value ? Math.max(4, (r.value / max) * 100) : 0}%"></span></span>
      <span class="vbar-l">${esc(r.label)}</span></div>`).join('')}</div>`;
}
