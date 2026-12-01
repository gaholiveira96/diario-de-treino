// Corpo: perfil (sexo, nascimento, altura, atividade), medidas (peso, % gordura, cintura) e metabolismo.
import * as db from './db.js';
import * as stats from './stats.js';
import * as sync from './sync.js';
import { esc, $, $$, uid, num, todayStr, addDays, parseDate, fmtDate, fmtNum, relDay, lsGet, lsSet, ic, fmtLong, WEEKDAY_SHORT } from './util.js';
import { toast, modal, confirmBox, choose, lineChart } from './ui.js';

const kcal = v => (v ? fmtNum(Math.round(v), 0) : '–');
const dec = v => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));
const ts = d => parseDate(d).getTime();

/** Alternador Treino | Corpo no topo de Progresso. */
export function progressSwitch(active) {
  return `<div class="seg switch" role="tablist">
    <a href="#/progresso" role="tab" class="${active === 'treino' ? 'on' : ''}">${ic('dumbbell', 'xs')} Treino</a>
    <a href="#/corpo" role="tab" class="${active === 'corpo' ? 'on' : ''}">${ic('body', 'xs')} Corpo</a></div>`;
}

/** Números do momento: último peso, idade, basal, gasto diário, IMC. */
export function snapshot() {
  const p = stats.profile();
  const ms = stats.medidas();
  const last = ms[ms.length - 1] || null;
  const idade = stats.ageAt(p?.nascimento);
  const sug = stats.suggestedActivity();
  const factor = p?.atividade || sug.level.f;
  const bmr = last && p ? stats.bmrMifflin({ sexo: p.sexo, peso: last.peso, altura: p.altura, idade }) : null;
  const lastFat = [...ms].reverse().find(m => m.gordura);
  const katch = lastFat ? stats.bmrKatch(lastFat.peso, lastFat.gordura) : null;
  return { p, ms, last, idade, sug, factor, bmr, tdee: bmr ? bmr * factor : null, katch, lastFat, imc: stats.imc(last?.peso, p?.altura) };
}
const profileComplete = p => !!(p && p.sexo && p.nascimento && p.altura);

function sparkline(values, w = 84, h = 30) {
  if (values.length < 2) return '';
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((v - min) / span) * (h - 6)).toFixed(1)}`);
  const lastP = pts[pts.length - 1].split(',');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts.join(' ')}"/><circle cx="${lastP[0]}" cy="${lastP[1]}" r="3"/></svg>`;
}

/** Cartão do início. */
export function homeBodyCard() {
  const s = snapshot();
  if (!s.last) {
    return `<button class="card tight link body-cta" data-act="weigh">
      <span class="row" style="gap:12px"><span class="icontile soft">${ic('scale', 'sm')}</span>
      <span class="li-main"><span class="li-title">Registre seu peso</span><span class="li-sub">E acompanhe seu metabolismo basal</span></span>${ic('plus', 'sm')}</span></button>`;
  }
  return `<section class="card tight">
    <div class="row" style="gap:12px">
      <a href="#/corpo" class="row grow" style="gap:12px;min-width:0">
        <span class="icontile soft">${ic('scale', 'sm')}</span>
        <span class="li-main"><span class="eyebrow" style="font-size:.62rem">Corpo · ${esc(relDay(s.last.data))}</span>
          <span class="display" style="font-size:1.6rem">${fmtNum(s.last.peso, 1)}<small class="muted" style="font-size:.95rem"> kg</small></span>
          <span class="li-sub">${s.bmr ? `Basal ${kcal(s.bmr)} kcal · gasto ~${kcal(s.tdee)}` : 'Complete o perfil para ver o metabolismo'}</span></span>
        ${sparkline(s.ms.slice(-12).map(m => m.peso))}
      </a>
      <button class="btn primary round sm" data-act="weigh" aria-label="Registrar peso">${ic('plus', 'sm')}</button>
    </div></section>`;
}

/* ---------------- folhas de edição ---------------- */

export async function medidaSheet(existing = null) {
  const last = stats.medidas().slice(-1)[0];
  const m = existing || { id: uid(), data: todayStr() };
  const res = await modal({
    title: existing ? 'Editar registro' : 'Registrar peso',
    body: `
      <label>Peso (kg)<input id="m-peso" class="big-input" inputmode="decimal" value="${dec(m.peso)}" placeholder="${last ? dec(last.peso) : '80,0'}"></label>
      <div class="grid2">
        <label>Gordura (%)<input id="m-gord" inputmode="decimal" value="${dec(m.gordura)}" placeholder="opcional"></label>
        <label>Cintura (cm)<input id="m-cint" inputmode="decimal" value="${dec(m.cintura)}" placeholder="opcional"></label>
      </div>
      <label>Data<input type="date" id="m-data" value="${esc(m.data)}" max="${todayStr()}"></label>
      <label>Observação<input id="m-obs" value="${esc(m.observacao || '')}" placeholder="Ex.: em jejum, pela manhã"></label>
      <p class="tiny muted">Dica: pese-se sempre no mesmo horário (de manhã, em jejum) para o gráfico mostrar a tendência real.</p>
      ${existing ? `<button class="btn danger block" id="m-del">${ic('trash', 'sm')} Excluir registro</button>` : ''}`,
    actions: [{ label: 'Cancelar', value: null }, {
      label: 'Salvar', cls: 'primary',
      value: d => ({ peso: num($('#m-peso', d).value), gordura: num($('#m-gord', d).value), cintura: num($('#m-cint', d).value), data: $('#m-data', d).value || todayStr(), observacao: $('#m-obs', d).value.trim() }),
    }],
    onMount: (d, close) => {
      setTimeout(() => $('#m-peso', d).focus(), 80);
      $('#m-del', d)?.addEventListener('click', () => close('__del'));
    },
  });
  if (res === '__del') {
    if (await confirmBox('Excluir este registro?', 'Excluir', true)) { db.remove('Medidas', m.id); toast('Registro excluído'); }
    return;
  }
  if (!res) return;
  if (!res.peso || res.peso < 20 || res.peso > 400) { toast('Informe um peso válido'); return medidaSheet({ ...m, ...res }); }
  if (res.gordura !== null && (res.gordura <= 2 || res.gordura >= 70)) { toast('% de gordura fora do normal — confira'); return medidaSheet({ ...m, ...res }); }
  db.put('Medidas', { id: m.id, ...res });
  toast(existing ? 'Registro atualizado' : `Peso registrado: ${fmtNum(res.peso, 1)} kg`);
  if (!existing && !profileComplete(stats.profile())) profileSheet(true);
}

export async function profileSheet(fromWeigh = false) {
  const p = stats.profile() || {};
  let sexo = p.sexo || '';
  const res = await modal({
    title: 'Seu perfil',
    body: `
      ${fromWeigh ? '<p class="small muted">Falta pouco: com estes dados o app calcula seu metabolismo basal.</p>' : ''}
      <label>Sexo biológico <span class="faint" style="font-weight:500">(entra na fórmula)</span>
        <div class="seg" id="p-sexo"><button type="button" data-s="M" class="${sexo === 'M' ? 'on' : ''}">Masculino</button><button type="button" data-s="F" class="${sexo === 'F' ? 'on' : ''}">Feminino</button></div></label>
      <div class="grid2">
        <label>Nascimento<input type="date" id="p-nasc" value="${esc(p.nascimento || '')}" max="${todayStr()}"></label>
        <label>Altura (cm)<input id="p-alt" inputmode="numeric" value="${esc(p.altura ?? '')}" placeholder="178"></label>
      </div>
      <label>Nível de atividade<select id="p-act">
        <option value="">Automático, pelo seu histórico</option>
        ${stats.ACTIVITY.map(a => `<option value="${a.f}" ${p.atividade === a.f ? 'selected' : ''}>${a.label} — ${a.sub}</option>`).join('')}
      </select></label>`,
    actions: [{ label: 'Cancelar', value: null }, {
      label: 'Salvar', cls: 'primary',
      value: d => ({ sexo, nascimento: $('#p-nasc', d).value, altura: num($('#p-alt', d).value), atividade: num($('#p-act', d).value) }),
    }],
    onMount: d => $$('#p-sexo [data-s]', d).forEach(b => { b.onclick = () => { sexo = b.dataset.s; $$('#p-sexo button', d).forEach(x => x.classList.toggle('on', x === b)); }; }),
  });
  if (!res) return;
  if (res.altura && (res.altura < 100 || res.altura > 250)) { toast('Altura em centímetros, ex.: 178'); return profileSheet(fromWeigh); }
  db.put('Perfil', { id: 'perfil', ...res });
  toast('Perfil salvo');
}

async function activitySheet() {
  const s = snapshot();
  const cur = s.p?.atividade || null;
  const pick = await choose('Nível de atividade', [
    { icon: 'zap', tile: cur ? '' : 'accent', label: 'Automático', sub: `Pelo seu histórico: ${fmtNum(s.sug.perWeek, 1)} sessões/semana → ${s.sug.level.label}`, value: 'auto' },
    ...stats.ACTIVITY.map(a => ({ html: `<span class="icontile ${cur === a.f ? 'accent' : ''} display" style="font-size:.95rem">×${String(a.f).replace('.', ',')}</span><span class="c-main"><b>${esc(a.label)}</b><small>${esc(a.sub)}</small></span>`, value: a.f })),
  ]);
  if (!pick) return;
  db.put('Perfil', { id: 'perfil', ...(s.p || {}), atividade: pick === 'auto' ? null : pick });
}

/* ---------------- tela ---------------- */

export function body(main, nav) {
  let period = lsGet('bodyPeriod', 180);
  const draw = () => {
    const s = snapshot();
    const { p, ms, last } = s;
    const complete = profileComplete(p);
    const from = period ? addDays(todayStr(), -period) : '0000';
    const inP = ms.filter(m => m.data >= from);
    const ref30 = last ? stats.weightOn(addDays(last.data, -30)) : null;
    const d30 = ref30 && ref30.id !== last.id ? last.peso - ref30.peso : null;
    const pts = (list, f) => list.filter(m => f(m)).map(m => ({ x: fmtDate(m.data, false), y: f(m), t: ts(m.data) }));
    const bmrAt = m => complete ? stats.bmrMifflin({ sexo: p.sexo, peso: m.peso, altura: p.altura, idade: stats.ageAt(p.nascimento, m.data) }) : null;
    const fatPts = pts(inP, m => m.gordura), waistPts = pts(inP, m => m.cintura);
    const actLabel = p?.atividade ? stats.ACTIVITY.find(a => a.f === p.atividade)?.label : `${s.sug.level.label} (automático)`;
    const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtNum(Math.abs(v), 1)}`;

    main.innerHTML = `
      ${progressSwitch('corpo')}
      ${sync.needsScriptUpdate() ? `<a class="banner" href="#/ajustes"><span class="icontile">${ic('sheet', 'sm')}</span><span class="grow"><b>Atualize o script da planilha</b><span class="small muted">Suas medidas estão salvas no celular, mas a planilha ainda não tem a aba para elas.</span></span>${ic('chev', 'sm')}</a>` : ''}

      ${last ? `<section class="hero">
        <div class="row between"><span class="eyebrow">Peso atual · ${esc(relDay(last.data))}</span>
          <button class="icon-btn soft" data-act="profile" aria-label="Editar perfil">${ic('user', 'sm')}</button></div>
        <div class="row" style="gap:6px;align-items:baseline"><span class="display" style="font-size:4.2rem;font-weight:800;line-height:.85">${fmtNum(last.peso, 1)}</span><span class="display muted" style="font-size:1.5rem">kg</span></div>
        <div class="chips">
          ${d30 !== null ? `<span class="tag">${signed(d30)} kg em 30 dias</span>` : '<span class="tag">primeiro registro</span>'}
          ${s.imc ? `<span class="tag">IMC ${fmtNum(s.imc, 1)} · ${esc(stats.imcLabel(s.imc))}</span>` : ''}
          ${last.gordura ? `<span class="tag">${fmtNum(last.gordura, 1)}% gordura</span>` : ''}
        </div>
        <button class="btn primary big block" data-act="weigh">${ic('plus', 'sm')} Registrar peso</button>
      </section>` : `<section class="hero">
        <span class="eyebrow">Seu corpo</span>
        <div class="hero-title">Peso e metabolismo</div>
        <p class="muted small">Registre seu peso de tempos em tempos (uma vez por semana já basta). O app calcula seu metabolismo basal e mostra a evolução em gráficos.</p>
        <button class="btn primary big block" data-act="weigh">${ic('scale', 'sm')} Registrar primeiro peso</button>
      </section>`}

      <section class="card">
        <div class="card-head"><h3>Metabolismo</h3><span class="tiny muted">kcal por dia</span></div>
        ${complete && last ? `
          <div class="kpis two">
            <div class="kpi accent"><span class="v">${kcal(s.bmr)}</span><span class="l">basal, em repouso total</span></div>
            <div class="kpi"><span class="v">${kcal(s.tdee)}</span><span class="l">gasto diário estimado</span></div>
          </div>
          ${s.katch ? `<div class="pr-row"><span class="icontile">${ic('body', 'sm')}</span><span class="li-main"><span class="li-title">${kcal(s.katch)} kcal pela massa magra</span><span class="li-sub">Katch-McArdle, com ${fmtNum(s.lastFat.gordura, 1)}% de gordura (${esc(fmtDate(s.lastFat.data, false))})</span></span></div>` : ''}
          <button class="pr-row" data-act="activity" style="border:0;width:100%;text-align:left;color:inherit">
            <span class="icontile">${ic('zap', 'sm')}</span>
            <span class="li-main"><span class="li-title">Atividade: ${esc(actLabel || '')} · ×${String(s.factor).replace('.', ',')}</span><span class="li-sub">Toque para ajustar · você fez ${fmtNum(s.sug.perWeek, 1)} sessões/semana</span></span>${ic('chev', 'sm')}</button>
          <p class="tiny muted">Basal pela fórmula de Mifflin-St Jeor (peso mais recente, altura, idade e sexo). Gasto diário = basal × nível de atividade. São estimativas, com margem de uns 10%.</p>`
        : `<p class="muted small">${!last ? 'Registre seu peso e complete o perfil' : 'Complete seu perfil (sexo, nascimento e altura)'} para calcular o metabolismo basal e o gasto diário.</p>
           <button class="btn soft block" data-act="${!last ? 'weigh' : 'profile'}">${ic(!last ? 'scale' : 'user', 'sm')} ${!last ? 'Registrar peso' : 'Completar perfil'}</button>`}
      </section>

      ${ms.length ? `
      <div class="seg">${[[90, '3 meses'], [180, '6 meses'], [365, '1 ano'], [0, 'Tudo']].map(([v, l]) => `<button class="${v === period ? 'on' : ''}" data-p="${v}">${l}</button>`).join('')}</div>
      <section class="card"><div class="card-head"><h3>Peso</h3><span class="tiny muted">${inP.length >= 2 ? `${signed(inP[inP.length - 1].peso - inP[0].peso)} kg no período` : 'kg'}</span></div>
        ${lineChart(pts(inP, m => m.peso), { fmt: v => fmtNum(v, 1) })}</section>
      ${complete ? `<section class="card"><div class="card-head"><h3>Metabolismo basal</h3><span class="tiny muted">kcal/dia</span></div>
        ${lineChart(pts(inP, bmrAt), { fmt: v => fmtNum(Math.round(v), 0), color: 'warn' })}</section>` : ''}
      ${fatPts.length >= 2 ? `<section class="card"><div class="card-head"><h3>Gordura corporal</h3><span class="tiny muted">%</span></div>${lineChart(fatPts, { fmt: v => fmtNum(v, 1), color: 'run' })}</section>` : ''}
      ${waistPts.length >= 2 ? `<section class="card"><div class="card-head"><h3>Cintura</h3><span class="tiny muted">cm</span></div>${lineChart(waistPts, { fmt: v => fmtNum(v, 1), color: 'run' })}</section>` : ''}` : ''}

      <div class="sec"><h2>Perfil</h2><button class="link" data-act="profile">Editar ${ic('chev', 'xs')}</button></div>
      <div class="kpis">
        <div class="kpi"><span class="v">${s.idade ?? '–'}</span><span class="l">anos</span></div>
        <div class="kpi"><span class="v">${p?.altura ? fmtNum(p.altura, 0) : '–'}</span><span class="l">cm de altura</span></div>
        <div class="kpi"><span class="v" style="font-size:1.25rem;padding-top:4px">${p?.sexo === 'M' ? 'Masc.' : p?.sexo === 'F' ? 'Fem.' : '–'}</span><span class="l">sexo</span></div>
      </div>

      ${ms.length ? `<div class="sec"><h2>Registros</h2><span class="tiny muted">${ms.length} no total</span></div>
      <div class="list">${[...ms].reverse().slice(0, 40).map((m, i, arr) => {
        const prev = arr[i + 1];
        const diff = prev ? m.peso - prev.peso : null;
        return `<button class="li" data-m="${m.id}">
          <span class="datetile"><b>${parseDate(m.data).getDate()}</b><small>${WEEKDAY_SHORT[parseDate(m.data).getDay()]}</small></span>
          <span class="li-main"><span class="li-title">${fmtNum(m.peso, 1)} kg</span><span class="li-sub">${esc([fmtDate(m.data), m.gordura ? `${fmtNum(m.gordura, 1)}% gordura` : '', m.cintura ? `cintura ${fmtNum(m.cintura, 1)} cm` : '', m.observacao].filter(Boolean).join(' · '))}</span></span>
          <span class="li-trail">${diff !== null && Math.abs(diff) >= 0.05 ? `<span class="tiny" style="font-weight:700">${signed(diff)}</span>` : ''}${ic('chev', 'sm')}</span></button>`;
      }).join('')}</div>` : ''}`;
  };
  main.onclick = e => {
    const pBtn = e.target.closest('[data-p]');
    if (pBtn) { period = +pBtn.dataset.p; lsSet('bodyPeriod', period); draw(); return; }
    const mid = e.target.closest('[data-m]')?.dataset.m;
    if (mid) { medidaSheet(db.get('Medidas', mid)); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'weigh') medidaSheet();
    if (act === 'profile') profileSheet();
    if (act === 'activity') activitySheet();
  };
  draw();
  return { title: 'Progresso', refresh: draw };
}
