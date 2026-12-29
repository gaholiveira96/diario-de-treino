// Temporizador e cronômetro das séries isométricas (prancha etc.) e os sons do app.
import { esc, $, $$, fmtDuration, lsGet, lsSet, ic } from './util.js';
import { haptic } from './ui.js';

let audioCtx;
/** Precisa ser chamado dentro de um toque: os navegadores só liberam som assim. */
export function unlockAudio() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); } catch { /* sem áudio */ }
}
export function beep(times = [0, 0.25, 0.5], freq = 880, len = 0.18) {
  try {
    unlockAudio();
    times.forEach(t0 => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = freq; o.connect(g); g.connect(audioCtx.destination);
      const t = audioCtx.currentTime + t0;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.start(t); o.stop(t + len + 0.02);
    });
  } catch { /* sem áudio */ }
}

const PREP = 5; // segundos para se posicionar
const C = 2 * Math.PI * 104;

/**
 * Abre o temporizador em tela cheia. Resolve com os segundos feitos, ou null se cancelado.
 * timer: conta para trás e termina sozinho na meta. watch: conta para cima até tocar em parar.
 */
export function holdTimer({ title, sub = '', target }) {
  return new Promise(resolve => {
    let goal = Math.max(5, target || 30);
    let mode = lsGet('holdMode', 'timer'), phase = 'ready', t0 = 0, tick, lastBeep = null, goalHit = false, done = false;
    const dlg = document.createElement('dialog');
    dlg.className = 'hold';
    dlg.innerHTML = `
      <div class="hold-top"><div class="grow"><span class="eyebrow">${esc(sub)}</span><div class="h2">${esc(title)}</div></div>
        <button class="icon-btn soft" data-h="cancel" aria-label="Fechar sem salvar">${ic('x')}</button></div>
      <div class="seg" id="h-mode"><button data-m="timer">Temporizador</button><button data-m="watch">Cronômetro</button></div>
      <div class="hold-ring"><svg viewBox="0 0 220 220" aria-hidden="true"><circle class="track" cx="110" cy="110" r="104"/><circle class="val" cx="110" cy="110" r="104" stroke-dasharray="${C.toFixed(1)}"/></svg>
        <div class="hold-in"><span class="eyebrow" id="h-label"></span><b id="h-time"></b><span class="small muted" id="h-sub"></span></div></div>
      <div class="hold-adj" id="h-adj"><button class="btn soft" data-adj="-15">−15</button><button class="btn soft" data-adj="-5">−5</button><button class="btn soft" data-adj="5">+5</button><button class="btn soft" data-adj="15">+15</button></div>
      <button class="btn primary block hold-main" data-h="main"></button>`;
    document.body.appendChild(dlg);

    const finish = v => {
      if (done) return; done = true;
      clearInterval(tick); window.removeEventListener('hashchange', leave); if (dlg.open) dlg.close(); dlg.remove(); resolve(v);
    };
    const leave = () => finish(null); // mudou de tela por baixo do temporizador
    window.addEventListener('hashchange', leave);
    const elapsed = () => (Date.now() - t0) / 1000;
    const paint = (label, time, sub2, frac) => {
      $('#h-label', dlg).textContent = label; $('#h-time', dlg).textContent = time; $('#h-sub', dlg).textContent = sub2;
      $('.val', dlg).style.strokeDashoffset = (C * (1 - Math.max(0, Math.min(1, frac)))).toFixed(1);
    };
    const count = n => { if (n !== lastBeep) { lastBeep = n; beep([0], 660, 0.1); haptic(40); } };
    const draw = () => {
      dlg.dataset.phase = phase;
      const timer = mode === 'timer';
      $$('#h-mode button', dlg).forEach(b => b.classList.toggle('on', b.dataset.m === mode));
      $('#h-mode', dlg).style.visibility = phase === 'ready' ? '' : 'hidden';
      $('#h-adj', dlg).style.visibility = phase === 'ready' && timer ? '' : 'hidden';
      $('[data-h="main"]', dlg).textContent = phase === 'ready' ? 'Começar' : phase === 'prep' ? 'Começar já' : 'Parar e salvar';
      if (phase === 'ready') return paint(timer ? 'Meta' : 'Livre', timer ? fmtDuration(goal) : '0:00', timer ? 'termina e salva sozinho' : 'conta até você parar', timer ? 1 : 0);
      if (phase === 'prep') {
        const left = Math.ceil(PREP - elapsed());
        if (left > 0) { if (left <= 3) count(left); return paint('Prepare-se', String(left), 'fique em posição', left / PREP); }
        run(t0 + PREP * 1000);
      }
      const e = elapsed();
      if (!timer) {
        if (target && !goalHit && e >= target) { goalHit = true; beep([0, 0.2]); haptic([120, 80, 120]); }
        return paint('Segurando', fmtDuration(Math.floor(e)), target ? (goalHit ? 'passou da última marca!' : `referência: ${fmtDuration(target)}`) : '', target ? e / target : 0);
      }
      const left = Math.ceil(goal - e);
      if (left <= 0) { beep(); haptic([400, 150, 400]); return finish(goal); }
      if (left <= 3) count(left);
      paint('Segure', fmtDuration(left), `de ${fmtDuration(goal)}`, (goal - e) / goal);
    };
    const run = at => { phase = 'run'; t0 = at; lastBeep = null; beep([0], 1046, 0.35); haptic(150); };
    const stop = () => { const s = Math.floor(elapsed()); finish(s >= 1 ? s : null); };

    dlg.addEventListener('click', e => {
      const m = e.target.closest('[data-m]')?.dataset.m, adj = e.target.closest('[data-adj]')?.dataset.adj, h = e.target.closest('[data-h]')?.dataset.h;
      if (m) { mode = m; lsSet('holdMode', m); }
      if (adj) goal = Math.max(5, Math.min(3600, goal + Number(adj)));
      if (h === 'cancel') return finish(null);
      if (h === 'main') {
        unlockAudio();
        if (phase === 'ready') { phase = 'prep'; t0 = Date.now(); tick = setInterval(draw, 100); }
        else if (phase === 'prep') run(Date.now());
        else return stop();
      }
      draw();
    });
    // botão voltar do celular: durante a série, salva o que já foi feito em vez de perder
    dlg.addEventListener('cancel', e => { e.preventDefault(); if (phase === 'run') stop(); else finish(null); });
    dlg.addEventListener('close', () => finish(null));
    dlg.showModal(); draw();
  });
}
