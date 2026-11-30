// Inicialização, navegação e casca do app.
import * as db from './db.js';
import * as sync from './sync.js';
import * as V from './views.js';
import { renderSession, initRestBar } from './session.js';
import { $, $$, lsGet, debounce } from './util.js';

window.APP_VERSION = '1.0.0';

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
  [/^#\/exercicios$/, () => V.library, 'progresso'],
  [/^#\/exercicio\/(.+)$/, () => V.exerciseDetail, 'progresso'],
  [/^#\/corridas$/, () => V.runs, 'corridas'],
  [/^#\/corrida\/(.+)$/, () => V.runEdit, 'corridas'],
  [/^#\/treino\/(.+)$/, () => renderSession, 'treino'],
  [/^#\/ajustes$/, () => V.settings, ''],
  [/^#\/conectar\?(.*)$/, () => V.connect, ''],
];
const TOP = new Set(['#/', '#/historico', '#/rotinas', '#/progresso', '#/corridas', '']);

let current = {};
const main = () => $('#main');

export function nav(hash, replace = false) {
  if (location.hash === hash) { route(); return; }
  if (replace) { location.replace(hash); route(); } else location.hash = hash;
}

function route() {
  try { current.cleanup?.(); } catch { /* */ }
  const m = main();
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
  document.title = current.title && current.title !== 'Diário de Treino' ? `${current.title} · Diário de Treino` : 'Diário de Treino';
  $('#back').hidden = TOP.has(hash);
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  if (!current.keepScroll) window.scrollTo(0, 0);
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
  $('#sync').onclick = () => nav('#/ajustes');
  window.addEventListener('hashchange', route);
  const refresh = debounce(() => {
    if (document.querySelector('dialog[open]')) return;
    current.refresh?.();
  }, 300);
  db.onChange(refresh);
  sync.onStatus(syncDot);
  route();
  sync.start();
  syncDot(sync.getStatus());
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot().catch(err => {
  main().innerHTML = `<div class="card warn"><b>Não foi possível abrir o app</b><p class="small">${String(err && err.message || err)}</p></div>`;
});
