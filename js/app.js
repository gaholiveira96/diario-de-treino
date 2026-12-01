// Inicialização, navegação e casca do app.
import * as db from './db.js';
import * as sync from './sync.js';
import * as V from './views.js';
import * as B from './body.js';
import { renderSession, initRestBar } from './session.js';
import * as stats from './stats.js';
import { $, $$, lsGet, debounce } from './util.js';

window.APP_VERSION = "2.1.1";

window.applyTheme = () => {
  const t = lsGet('cfg', {}).theme || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
};
window.applyTheme();

const routes = [
  [/^#?\/?$/, () => V.home, 'home'],
  [/^#\/historico(?:\?(.*))?$/, () => V.history, 'historico'],
  [/^#\/rotinas$/, () => V.routines, 'rotinas'],
  [/^#\/rotina\/(.+)$/, () => V.routineEdit, 'rotinas'],
  [/^#\/progresso$/, () => V.progress, 'progresso'],
  [/^#\/corpo$/, () => B.body, 'progresso'],
  [/^#\/exercicios$/, () => V.library, 'progresso'],
  [/^#\/exercicio\/(.+)$/, () => V.exerciseDetail, 'progresso'],
  [/^#\/corridas$/, () => V.runs, 'corridas'],
  [/^#\/corrida\/(.+)$/, () => V.runEdit, 'corridas'],
  [/^#\/treino\/(.+)$/, () => renderSession, 'treino'],
  [/^#\/ajustes$/, () => V.settings, ''],
  [/^#\/conectar\?(.*)$/, () => V.connect, ''],
];
const TOP = new Set(['#/', '#/historico', '#/rotinas', '#/progresso', '#/corpo', '#/corridas', '']);

let current = {};
const main = () => $('#main');

export function nav(hash, replace = false) {
  if (location.hash === hash) { route(); return; }
  if (replace) { location.replace(hash); route(); } else location.hash = hash;
}

function route() {
  try { current.cleanup?.(); } catch { /* */ }
  const m = main();
  m.style.animation = 'none'; void m.offsetWidth; m.style.animation = '';
  m.onclick = m.onchange = m.oninput = null;
  const hash = location.hash || '#/';
  let found = routes.find(([re]) => re.test(hash));
  if (!found) { location.replace('#/'); return; }
  const [re, getView, tab] = found;
  const arg = decodeURIComponent((hash.match(re) || [])[1] || '');
  const rawArg = (hash.match(re) || [])[1] || '';
  const params = /^#\/(historico|conectar)/.test(hash) ? Object.fromEntries(new URLSearchParams(rawArg)) : arg;
  current = getView()(m, nav, params) || {};
  $('#title').textContent = current.title || '';
  const t = current.docTitle || current.title;
  document.title = t && t !== 'Diário de Treino' ? `${t} · Diário de Treino` : 'Diário de Treino';
  $("#back").hidden = TOP.has(hash);
  document.body.classList.toggle("focus", tab === "treino");
  document.body.dataset.route = TOP.has(hash) && tab === "home" ? "home" : "";
  updateFab();
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  if (!current.keepScroll) window.scrollTo(0, 0);
  $('#top').classList.toggle('scrolled', window.scrollY > 4);
}

function syncDot(st) {
  const el = $('#syncdot');
  el.className = 'sync-dot ' + (st.state === 'syncing' ? 'busy' : st.state === 'error' ? 'err' : st.state === 'offline' ? 'off' : st.pending ? 'pend' : st.state === 'ok' ? 'ok' : 'none');
  el.title = { ok: 'Sincronizado', syncing: 'Sincronizando', error: 'Erro: ' + st.msg, offline: 'Sem internet', off: 'Planilha não configurada' }[st.state] || '';
}

async function boot() {
  await db.open();
  initRestBar();
  $('#back').onclick = () => (history.length > 1 ? history.back() : nav('#/'));
  $("#sync").onclick = () => nav("#/ajustes");
  $("#fab").onclick = () => { const a = stats.activeTreino(); if (a) nav(`#/treino/${a.id}`); else V.trainSheet(nav); };
  window.addEventListener("scroll", () => $("#top").classList.toggle("scrolled", window.scrollY > 4), { passive: true });
  window.addEventListener('hashchange', route);
  const refresh = debounce(() => {
    if (document.querySelector('dialog[open]')) return;
    current.refresh?.();
  }, 300);
  db.onChange(refresh);
  db.onChange(updateFab);
  sync.onStatus(syncDot);
  route();
  window.__booted = true;
  sync.start();
  syncDot(sync.getStatus());
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot().catch(err => {
  main().innerHTML = `<div class="card warn"><b>Não foi possível abrir o app</b><p class="small">${String(err && err.message || err)}</p></div>`;
});

function updateFab() {
  const a = stats.activeTreino();
  const fab = $('#fab');
  fab.classList.toggle('live', !!a);
  fab.setAttribute('aria-label', a ? 'Voltar ao treino em andamento' : 'Treinar');
}
