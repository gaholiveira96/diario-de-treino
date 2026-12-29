// Bloqueio por PIN deste aparelho. Protege de quem pega o celular desbloqueado; não criptografa os dados.
import * as db from './db.js';
import * as stats from './stats.js';
import { $, $$, lsGet, lsSet, ic } from './util.js';
import { toast, modal, confirmBox, haptic } from './ui.js';

const KEY = 'pin', AFTER = 3 * 60 * 1000;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function hash(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, k, 256));
}
export const hasPin = () => !!lsGet(KEY, null);

/** Teclado numérico em tela cheia. check(pin) devolve true (fecha), ou um texto de erro. */
function pad({ title, sub = '', check, cancel = false, forgot }) {
  return new Promise(resolve => {
    let v = '', busy = false, done = false;
    const d = document.createElement('dialog'); d.className = 'pinpad';
    d.innerHTML = `<div class="pin-top"><span class="icontile accent">${ic('lock')}</span><div class="h2">${title}</div><p class="small muted" id="pm" role="status">${sub}</p><div class="pin-dots">${'<i></i>'.repeat(4)}</div></div>
      <div class="pin-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-n="${n}">${n}</button>`).join('')}<button class="txt" data-x>${cancel ? 'Cancelar' : forgot ? 'Esqueci' : ''}</button><button data-n="0">0</button><button class="txt" data-b aria-label="Apagar">${ic('back')}</button></div>`;
    document.body.append(d);
    const end = r => { done = true; d.close(); d.remove(); document.removeEventListener('keydown', key); resolve(r); };
    const dots = () => $$('.pin-dots i', d).forEach((x, i) => x.classList.toggle('on', i < v.length));
    const push = async n => {
      if (busy || v.length > 3) return; v += n; haptic(8); dots();
      if (v.length < 4) return;
      busy = true; const pin = v, r = await check(pin); busy = false; v = '';
      if (r === true) return end(pin);
      $('#pm', d).textContent = r; d.classList.add('bad'); haptic(120); setTimeout(() => { d.classList.remove('bad'); dots(); }, 350);
    };
    const key = e => { if (/^\d$/.test(e.key)) push(e.key); if (e.key === 'Backspace') { v = v.slice(0, -1); dots(); } };
    d.onclick = e => { const n = e.target.closest('[data-n]'); if (n) push(n.dataset.n); if (e.target.closest('[data-b]')) { v = v.slice(0, -1); dots(); } if (e.target.closest('[data-x]')) { if (cancel) end(null); else forgot?.(end); } };
    d.addEventListener('cancel', e => { e.preventDefault(); if (cancel) end(null); });
    d.addEventListener('close', () => { if (!done) d.showModal(); }); // o botão voltar não pode pular o PIN
    document.addEventListener('keydown', key);
    d.showModal();
  });
}

let locking = null;
export function lock() {
  if (!hasPin()) { document.documentElement.classList.remove('locked'); return Promise.resolve(); }
  if (locking) return locking;
  document.documentElement.classList.add('locked');
  $$('dialog[open]:not(.pinpad)').forEach(d => d.dispatchEvent(new Event('cancel', { cancelable: true })));
  locking = pad({
    title: 'Eixo', sub: 'Digite seu PIN',
    check: async pin => {
      const s = lsGet(KEY, {}), espera = Math.ceil(((s.ate || 0) - Date.now()) / 1000);
      if (espera > 0) return `Muitas tentativas. Espere ${espera} s`;
      if (await hash(pin, s.salt) === s.hash) { lsSet(KEY, { salt: s.salt, hash: s.hash }); return true; }
      const erros = (s.erros || 0) + 1; lsSet(KEY, { ...s, erros, ate: erros >= 5 ? Date.now() + 30000 * 2 ** Math.min(6, erros - 5) : 0 });
      return erros >= 5 ? 'Muitas tentativas. Espere um pouco' : 'PIN errado';
    },
    forgot: async end => {
      const p = db.pendingCount();
      if (!(await confirmBox(`Apagar os dados deste celular e tirar o PIN? O que está na planilha volta quando você abrir de novo o link de conexão.${p ? ` Atenção: ${p} alteração(ões) ainda não foram para a planilha e serão perdidas.` : ''}`, 'Apagar e entrar', true))) return;
      // sem apagar a conexão, bastaria sincronizar para ver tudo sem o PIN
      await db.wipe(); localStorage.clear(); end(null); history.replaceState(null, '', './'); location.reload();
    },
  }).then(() => { locking = null; document.documentElement.classList.remove('locked'); });
  return locking;
}
export async function setPin() {
  const a = await pad({ title: 'Novo PIN', sub: 'Escolha 4 números', cancel: true, check: async () => true }); if (!a) return;
  const b = await pad({ title: 'Repita o PIN', sub: 'Só para confirmar', cancel: true, check: async p => p === a || 'Não é igual. Tente de novo' }); if (!b) return;
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  lsSet(KEY, { salt, hash: await hash(a, salt) }); toast('PIN ativado');
}
export async function removePin() {
  const s = lsGet(KEY, {});
  const p = await pad({ title: 'Tirar o PIN', sub: 'Digite o PIN atual', cancel: true, check: async x => (await hash(x, s.salt) === s.hash) || 'PIN errado' });
  if (p) { try { localStorage.removeItem(KEY); } catch { /* */ } toast('PIN desativado'); }
}
/** Bloqueia ao voltar depois de 3 min fora. Durante um treino não bloqueia: a mão está ocupada. */
export function watch() {
  let saiu = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saiu = Date.now();
    else if (saiu && Date.now() - saiu > AFTER && !stats.activeTreino()) lock();
  });
}
