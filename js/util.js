export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const pad = n => String(n).padStart(2, '0');
export function todayStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function nowLocal(d = new Date()) { return `${todayStr(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; }
export function parseDate(s) { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return todayStr(d); }
export function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export function fmtDate(s, withWeekday = true) {
  if (!s) return '';
  const d = parseDate(s);
  const base = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  return withWeekday ? `${WEEKDAYS[d.getDay()]}, ${base}` : base;
}
export function relDay(s) {
  const n = daysBetween(s, todayStr());
  if (n === 0) return 'hoje';
  if (n === 1) return 'ontem';
  if (n < 7) return `há ${n} dias`;
  return fmtDate(s);
}
export function weekStart(s = todayStr()) { // segunda-feira
  const d = parseDate(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return todayStr(d);
}

export function fmtNum(n, dec = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return Number(n).toLocaleString('pt-BR', { maximumFractionDigits: dec });
}
export function fmtKg(n) { return n === null || n === undefined ? '–' : `${fmtNum(n, 2)} kg`; }
export function fmtTon(kg) { return kg >= 10000 ? `${fmtNum(kg / 1000, 1)} t` : `${fmtNum(kg, 0)} kg`; }

export function fmtDuration(sec) {
  if (sec === null || sec === undefined) return '–';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
export function parseDuration(str) {
  if (!str) return null;
  const parts = String(str).trim().split(':').map(Number);
  if (parts.some(n => !Number.isFinite(n))) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}
export function fmtPace(secPerKm) { return secPerKm ? `${fmtDuration(secPerKm)}/km` : '–'; }

/** 1RM estimado (Epley). Só faz sentido até ~12 reps. */
export function e1rm(peso, reps) {
  if (!peso || !reps) return null;
  if (reps === 1) return peso;
  if (reps > 12) return null;
  return peso * (1 + reps / 30);
}

/** Tempo de uma série isométrica: "45" = segundos, "1:30" = min:seg. */
export function parseTempo(str) {
  const s = String(str ?? '').trim().replace(/s$/i, '');
  const v = s.includes(':') ? parseDuration(s) : num(s);
  return v && v > 0 ? Math.round(v) : null;
}
/** Texto curto de uma série: "0:45" (tempo) ou "80×10". */
export function fmtSet(s) { return s.tempo_seg ? fmtDuration(s.tempo_seg) : `${fmtNum(s.peso ?? 0, 2)}×${s.reps ?? '–'}`; }

export const SET_TYPES = {
  valida: { short: 'V', label: 'Válida' },
  aquecimento: { short: 'A', label: 'Aquecimento' },
  drop: { short: 'D', label: 'Drop' },
  falha: { short: 'F', label: 'Até a falha' },
};
export const SET_TYPE_ORDER = ['valida', 'aquecimento', 'drop', 'falha'];
export const isWork = t => t !== 'aquecimento';

export function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function lsGet(k, def) { try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch { return def; } }
export function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } }

export function download(filename, text, type = 'text/plain') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Ícone do sprite em index.html. */
export const ic = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const WEEKDAYS_LONG = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const WEEKDAY_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
export function fmtLong(s) { const d = parseDate(s); return `${WEEKDAYS_LONG[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`; }
export function greeting(d = new Date()) { const h = d.getHours(); return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; }
