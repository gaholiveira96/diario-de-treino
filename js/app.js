// Inicialização, navegação e casca do app.
import * as db from './db.js';
import * as sync from './sync.js';
import * as V from './views.js';
import * as B from './body.js';
import * as H from './home.js';
import * as L from './life.js';
import { agenda } from './agenda.js';
import { finance } from './finance.js';
import { nutrition } from './food.js';
import { review } from './review.js';
import { lock, watch } from './lock.js';
import { renderSession, initRestBar } from './session.js';
import * as stats from './stats.js';
import { $, $$, lsGet, debounce } from './util.js';

window.APP_VERSION = "3.3.1";

window.applyTheme = () => {
  const t = lsGet('cfg', {}).theme || 'dark';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  $('meta[name="theme-color"]').content = t === 'light' || (t === 'auto' && !matchMedia('(prefers-color-scheme: dark)').matches) ? '#f2f3f5' : '#0b0c0f';
};
window.applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', window.applyTheme); // no automático, a barra do celular acompanha

const routes = [
  // [rota, tela, aba de baixo, barra da área: "área/aba"]
  [/^#\/financas\/?(.*)$/, () => finance, 'areas', a => `fin/${a.split('/')[0] || 'resumo'}`],
  [/^#?\/?$/, () => H.home, 'home'],
  [/^#\/areas$/, () => H.areasView, 'areas'],
  [/^#\/comida\/?(.*)$/, () => nutrition, 'areas', a => `comida/${a || 'hoje'}`],
  [/^#\/semana\/?(.*)$/, () => review, 'areas'],
  [/^#\/agenda$/, () => agenda, 'agenda'],
  [/^#\/metas$/, () => L.goals, 'metas'],
  [/^#\/meta\/(.+)$/, () => L.goalDetail, 'metas'],
  [/^#\/tarefas$/, () => L.tasks, 'areas'],
  [/^#\/habitos$/, () => L.habits, 'areas'],
  [/^#\/vencimentos$/, () => L.dueDates, 'areas'],
  [/^#\/compras$/, () => L.shopping, 'areas'],
  [/^#\/treinos$/, () => V.train, 'areas', 'treino/treinos'],
  [/^#\/historico(?:\?(.*))?$/, () => V.history, 'areas', 'treino/historico'],
  [/^#\/rotinas$/, () => V.routines, 'areas'],
  [/^#\/rotina\/(.+)$/, () => V.routineEdit, 'areas'],
  [/^#\/progresso$/, () => V.progress, 'areas', 'treino/progresso'],
  [/^#\/corpo$/, () => B.body, 'areas', 'treino/progresso'],
  [/^#\/exercicios$/, () => V.library, 'areas'],
  [/^#\/exercicio\/(.+)$/, () => V.exerciseDetail, 'areas'],
  [/^#\/corridas$/, () => V.runs, 'areas', 'treino/corridas'],
  [/^#\/corrida\/(.+)$/, () => V.runEdit, 'areas'],
  [/^#\/treino\/(.+)$/, () => renderSession, 'treino'],
  [/^#\/ajustes$/, () => V.settings, ''],
  [/^#\/conectar\?(.*)$/, () => V.connect, ''],
];
const SUBS = {
  treino: [['treinos', '#/treinos', 'Treinar'], ['historico', '#/historico', 'Histórico'], ['progresso', '#/progresso', 'Progresso'], ['corridas', '#/corridas', 'Corridas']],
  comida: [['hoje', '#/comida', 'Hoje'], ['semana', '#/comida/semana', 'Semana'], ['meus', '#/comida/meus', 'Pratos e alimentos']],
  fin: [['resumo', '#/financas', 'Resumo'], ['lancamentos', '#/financas/lancamentos', 'Lançamentos'], ['fixas', '#/financas/fixas', 'Fixas'], ['importar', '#/financas/importar', 'Importar']],
};
/** Barra de abas dentro de uma área. Telas de detalhe (uma conta, um cartão) ficam sem ela e com o voltar normal. */
function drawSub(sub) {
  const [area, aba] = (sub || '').split('/'), itens = SUBS[area]?.some(i => i[0] === aba) ? SUBS[area] : null, el = $('#sub');
  el.hidden = !itens; if (!itens) return;
  el.innerHTML = itens.map(([k, href, nome]) => `<a href="${href}" class="${k === aba ? 'on' : ''}" ${k === aba ? 'aria-current="page"' : ''}>${nome}</a>`).join('');
  const on = el.querySelector('.on'); el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
}
const TOP = new Set(['#/', '#/agenda', '#/metas', '#/areas', '']);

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
  const [re, getView, tab, sub] = found;
  const arg = decodeURIComponent((hash.match(re) || [])[1] || '');
  const rawArg = (hash.match(re) || [])[1] || '';
  const params = /^#\/(historico|conectar)/.test(hash) ? Object.fromEntries(new URLSearchParams(rawArg)) : arg;
  current = getView()(m, nav, params) || {};
  $('#title').textContent = current.title || '';
  const t = current.docTitle || current.title;
  document.title = t && t !== 'Eixo' ? `${t} · Eixo` : 'Eixo';
  drawSub(typeof sub === 'function' ? sub(arg) : sub);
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
  // dentro do Treino, voltar sai da área em vez de repassar cada aba visitada
  $('#back').onclick = () => (!$('#sub').hidden ? nav('#/areas') : history.length > 1 ? history.back() : nav('#/'));
  $("#sync").onclick = () => nav("#/ajustes");
  $("#fab").onclick = () => H.addSheet(nav);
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
  lock(); watch();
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
  fab.setAttribute('aria-label', a ? 'Adicionar ou voltar ao treino em andamento' : 'Adicionar');
}
