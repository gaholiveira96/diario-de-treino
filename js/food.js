// Alimentação: diário de refeições, meta do dia ligada ao treino, pratos salvos, água e semana.
import * as db from './db.js';
import * as stats from './stats.js';
import { FOODS } from './foods.js';
import { snapshot, medidaSheet, profileSheet } from './body.js';
import { esc, $, $$, uid, num, todayStr, addDays, daysBetween, fmtDate, fmtLong, fmtNum, ic, lsGet, lsSet, WEEKDAY_SHORT, parseDate } from './util.js';
import { toast, modal, confirmBox, choose, ring, vbars, haptic } from './ui.js';

export const MEALS = [['cafe', 'Café da manhã'], ['almoco', 'Almoço'], ['lanche', 'Lanche'], ['jantar', 'Jantar'], ['ceia', 'Ceia']];
const mealName = k => MEALS.find(m => m[0] === k)?.[1] || 'Refeição';
const mealNow = () => { const h = new Date().getHours(); return h < 4 ? 'ceia' : h < 11 ? 'cafe' : h < 15 ? 'almoco' : h < 18 ? 'lanche' : h < 22 ? 'jantar' : 'ceia'; };
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const n0 = v => fmtNum(Math.round(v), 0), r1 = v => Math.round(v * 10) / 10;
const MAC = [['prot', 'Proteína', 'P'], ['carb', 'Carboidrato', 'C'], ['gord', 'Gordura', 'G']];

/* ================= contas ================= */

export const total = l => l.reduce((a, x) => ({ kcal: a.kcal + (x.kcal || 0), prot: a.prot + (x.prot || 0), carb: a.carb + (x.carb || 0), gord: a.gord + (x.gord || 0) }), { kcal: 0, prot: 0, carb: 0, gord: 0 });
export const eaten = date => db.all('Refeicoes').filter(r => r.data === date).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));

/** Calorias gastas em exercício no dia, além do que o corpo gastaria parado. */
export function exerciseKcal(date, peso) {
  const treinos = stats.treinos().filter(t => t.data === date && (t.fim || date < todayStr() || !t.inicio)).reduce((a, t) => {
    const min = t.inicio && t.fim ? (new Date(t.fim) - new Date(t.inicio)) / 60000 : 60;
    return a + 3.5 * peso * Math.min(120, Math.max(15, min || 60)) / 60;
  }, 0);
  return Math.round(treinos + db.all('Corridas').filter(c => c.data === date).reduce((a, c) => a + 0.95 * peso * (c.distancia_km || 0), 0));
}
/**
 * Meta do dia. O basal vem da aba Corpo e cobre a rotina; o treino entra à parte, só nos dias em que aconteceu.
 * Nunca fica abaixo do basal.
 */
export function target(date = todayStr()) {
  const c = db.get('MetaNutri', 'meta'); if (!c) return null;
  const s = snapshot(), peso = s.last?.peso, basal = s.katch || s.bmr;
  if (!peso || (!basal && !c.kcal_fixa)) return { falta: !peso ? 'peso' : 'perfil', c };
  const ex = c.kcal_fixa ? 0 : exerciseKcal(date, peso), base = c.kcal_fixa || basal * (c.fator || 1.4) * (1 + (c.ajuste || 0));
  const kcal = Math.round(Math.max(base + ex, c.kcal_fixa ? 0 : basal) / 10) * 10, prot = Math.round((c.prot_kg || 1.8) * peso);
  const gord = Math.round(Math.max(kcal * 0.27 / 9, 0.7 * peso)), carb = Math.max(0, Math.round((kcal - prot * 4 - gord * 9) / 4));
  return { kcal, prot, carb, gord, ex, c, peso, agua: c.agua_meta || Math.max(6, Math.round(peso * 35 / 250)) };
}

/* ---------- alimentos e busca ---------- */
const measures = s => (s || '').split(',').filter(Boolean).map(x => { const i = x.lastIndexOf(':'); return [x.slice(0, i), Number(x.slice(i + 1))]; });
const ALIAS = [[/^Mandioca|^Farinha de mandioca/, 'aipim macaxeira'], [/^(Mexerica|Tangerina)/, 'bergamota ponkan'], [/^Abóbora/, 'jerimum'], [/^Biscoito/, 'bolacha'], [/^Pão francês/, 'pao de sal cacetinho'], [/^Queijo mussarela/, 'mucarela mozarela'], [/^(Patinho|Alcatra|Miolo|Contra|Coxão|Maminha|Picanha|Filé mignon|Fraldinha|Músculo|Acém|Carne|Cupim|Costela|Lagarto|Paleta|Flanco)/, 'carne bovina bife boi'], [/^Refrigerante de cola/, 'coca pepsi'], [/^Refrigerante zero/, 'coca zero diet'], [/^X-burger/, 'hamburguer lanche sanduiche cheeseburger'], [/^Bisteca/, 'suina'], [/^Batata/, 'inglesa']];
const BASE = FOODS.map(([id, nome, kcal, prot, carb, gord, m, pop]) => ({ id, nome, kcal, prot, carb, gord, medidas: measures(m), pop, idx: norm(nome + ' ' + (ALIAS.find(a => a[0].test(nome))?.[1] || '')) }));
const BYID = new Map(BASE.map(f => [f.id, f]));
const own = a => ({ ...a, meu: true, pop: 1, medidas: a.porcao_g ? [[a.porcao_nome || 'porção', a.porcao_g]] : [], idx: norm(a.nome) });
export const myFoods = () => db.all('Alimentos').map(own).sort((a, b) => a.nome.localeCompare(b.nome));
export const food = id => { if (BYID.has(id)) return BYID.get(id); const a = db.getRaw('Alimentos', id); return a ? own(a) : null; };
/** O que você costuma comer nesta refeição, do mais frequente ao menos, com a última quantidade. */
export function usual(ref, n = 12) {
  const m = new Map(), desde = addDays(todayStr(), -45);
  db.all('Refeicoes').filter(r => r.data >= desde && r.alimento_id && food(r.alimento_id)).sort((a, b) => a.data.localeCompare(b.data)).forEach(r => { const x = m.get(r.alimento_id) || { n: 0 }; x.n += r.refeicao === ref ? 3 : 1; x.gramas = r.gramas; x.medida = r.medida; m.set(r.alimento_id, x); });
  return [...m].sort((a, b) => b[1].n - a[1].n).slice(0, n).map(([id, x]) => ({ ...food(id), ult: x.gramas, ultMed: x.medida }));
}
export function search(q, ref) {
  const t = norm(q).split(' ').filter(Boolean); if (!t.length) return [];
  const freq = new Map(usual(ref, 60).map((f, i) => [f.id, f]));
  return [...myFoods(), ...BASE].map(f => {
    // cada palavra precisa começar alguma palavra do alimento: "frang grel" acha "Peito de frango grelhado"
    const w = f.idx.split(' '); if (!t.every(x => w.some(y => y.startsWith(x)))) return null;
    return { f: freq.get(f.id) || f, s: (freq.has(f.id) ? 6 : 0) + (f.meu ? 4 : 0) + (f.pop ? 1 + f.pop * 2 : 0) + (w[0].startsWith(t[0]) ? 2 : 0) + (f.idx.includes(' cru') ? -2 : 0) - w.length * 0.2 };
  }).filter(Boolean).sort((a, b) => b.s - a.s).slice(0, 40).map(x => x.f);
}
const scale = (f, g) => ({ kcal: Math.round(f.kcal * g / 100), prot: r1(f.prot * g / 100), carb: r1(f.carb * g / 100), gord: r1(f.gord * g / 100) });
const defaultG = f => f.ult || f.medidas[0]?.[1] || 100;
function addItem(date, ref, x) { return db.put('Refeicoes', { id: uid(), data: date, refeicao: ref, ordem: Date.now(), ...x }, { silent: true }); }
const asItem = r => ({ alimento_id: r.alimento_id || '', nome: r.nome, gramas: r.gramas ?? null, medida: r.medida || '', kcal: r.kcal, prot: r.prot, carb: r.carb, gord: r.gord });
/** Última vez que esta refeição foi registrada antes desta data. */
export function lastMeal(date, ref) {
  const d = db.all('Refeicoes').filter(r => r.refeicao === ref && r.data < date).map(r => r.data).sort().pop();
  return d ? { data: d, itens: eaten(d).filter(r => r.refeicao === ref) } : null;
}

/* ================= folhas ================= */

const macTxt = x => `P ${n0(x.prot)} · C ${n0(x.carb)} · G ${n0(x.gord)}`;
/** Quantidade: medida caseira ou gramas, com o resultado ao vivo. */
async function qtySheet(f, { g = defaultG(f), med = f.ultMed || '', del = false } = {}) {
  const opts = [...f.medidas]; let sel = opts.findIndex(m => m[0] === med.replace(/^[\d.,½]+ × /, '')); if (sel < 0) sel = opts.findIndex(m => g % m[1] === 0 && g / m[1] <= 4);
  return modal({
    title: f.nome,
    body: `${opts.length ? `<div class="chips">${opts.map((m, i) => `<button type="button" class="chip ${i === sel ? 'on' : ''}" data-m="${i}">${esc(m[0])} (${m[1]} g)</button>`).join('')}<button type="button" class="chip ${sel < 0 ? 'on' : ''}" data-m="-1">gramas</button></div>` : ''}
      <div class="stepper"><button type="button" class="btn soft round" data-s="-1" aria-label="Menos">−</button><label class="grow"><span id="q-l" class="center"></span><input id="q-v" class="big-input center" inputmode="decimal"></label><button type="button" class="btn soft round" data-s="1" aria-label="Mais">+</button></div>
      <div class="kpis four" id="q-r" aria-live="polite"></div>${del ? `<button class="btn danger block" data-del>${ic('trash', 'sm')} Tirar</button>` : ''}`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => { const v = num($('#q-v', d).value); if (!(v > 0)) return null; const m = opts[sel]; return { gramas: r1(m ? v * m[1] : v), medida: m ? `${fmtNum(v, 2)} × ${m[0]}` : '' }; } }],
    onMount: (d, close) => {
      const inp = $('#q-v', d), put = v => { inp.value = String(Math.round(v * 100) / 100).replace('.', ','); };
      const gr = () => (num(inp.value) || 0) * (opts[sel]?.[1] || 1);
      const paint = () => { const x = scale(f, gr()); $('#q-l', d).textContent = sel >= 0 ? `Quantas? ${n0(gr())} g` : 'Gramas ou ml'; $('#q-r', d).innerHTML = [['kcal', n0(x.kcal)], ['proteína', fmtNum(x.prot, 1)], ['carbo', fmtNum(x.carb, 1)], ['gordura', fmtNum(x.gord, 1)]].map(([l, v]) => `<div class="kpi"><span class="v money">${v}</span><span class="l">${l}</span></div>`).join(''); };
      put(sel >= 0 ? g / opts[sel][1] : g); paint(); inp.oninput = paint;
      $$('[data-m]', d).forEach(b => { b.onclick = () => { const a = gr(); sel = +b.dataset.m; $$('[data-m]', d).forEach(x => x.classList.toggle('on', x === b)); put(sel >= 0 ? Math.max(0.5, Math.round(a / opts[sel][1] * 2) / 2) : a || 100); paint(); }; });
      $$('[data-s]', d).forEach(b => { b.onclick = () => { const st = sel >= 0 ? 0.5 : 10; put(Math.max(st, (num(inp.value) || 0) + st * b.dataset.s)); paint(); haptic(8); }; });
      $('[data-del]', d)?.addEventListener('click', () => close('__del'));
    },
  });
}
/** Cadastro de alimento próprio. Os valores podem ser os da porção do rótulo; viram "por 100 g". */
export async function foodForm(f = {}) {
  const por = f.por || 100, dec = v => (v === null || v === undefined || v === '' ? '' : String(r1(v * (f.id || f.per100 ? por / 100 : 1))).replace('.', ','));
  const v = await modal({
    title: f.id ? 'Editar alimento' : 'Novo alimento',
    body: `${f.aviso ? `<p class="small muted">${f.aviso}</p>` : ''}<label>Nome<input id="o-nome" value="${esc(f.nome || '')}" placeholder="Ex.: Iogurte da marca tal"></label>
      <label>Os valores abaixo são para quantos gramas ou ml?<input id="o-por" inputmode="decimal" value="${String(por).replace('.', ',')}"></label>
      <div class="grid2"><label>Calorias (kcal)<input id="o-kcal" inputmode="decimal" value="${dec(f.kcal)}"></label><label>Proteína (g)<input id="o-prot" inputmode="decimal" value="${dec(f.prot)}"></label><label>Carboidrato (g)<input id="o-carb" inputmode="decimal" value="${dec(f.carb)}"></label><label>Gordura total (g)<input id="o-gord" inputmode="decimal" value="${dec(f.gord)}"></label></div>
      <div class="grid2"><label>Porção usual<input id="o-pn" value="${esc(f.porcao_nome || '')}" placeholder="pote, fatia"></label><label>Peso da porção (g)<input id="o-pg" inputmode="decimal" value="${f.porcao_g ? String(f.porcao_g).replace('.', ',') : ''}" placeholder="opcional"></label></div>
      ${f.id ? `<button class="btn danger block" data-del>${ic('trash', 'sm')} Excluir</button>` : ''}`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => Object.fromEntries(['nome', 'por', 'kcal', 'prot', 'carb', 'gord', 'pn', 'pg'].map(k => [k, /nome|pn/.test(k) ? $('#o-' + k, d).value.trim() : num($('#o-' + k, d).value)])) }],
    onMount: (d, close) => $('[data-del]', d)?.addEventListener('click', () => close('__del')),
  });
  if (!v) return null;
  if (v === '__del') { db.remove('Alimentos', f.id); toast('Alimento excluído. O que já foi registrado continua.'); return null; }
  const erro = !v.nome ? 'Dê um nome' : !(v.por > 0) ? 'Informe para quantos gramas' : v.kcal === null ? 'Informe as calorias' : (v.prot || 0) + (v.carb || 0) + (v.gord || 0) > v.por * 1.05 ? 'Os macros somam mais que o peso. Confira.' : '';
  if (erro) { toast(erro, 3500); return foodForm({ ...f, id: f.id, per100: false, nome: v.nome, por: v.por || 100, kcal: f.id ? v.kcal * 100 / v.por : v.kcal, prot: f.id ? v.prot * 100 / v.por : v.prot, carb: f.id ? v.carb * 100 / v.por : v.carb, gord: f.id ? v.gord * 100 / v.por : v.gord, porcao_nome: v.pn, porcao_g: v.pg }); }
  const k = 100 / v.por, p = x => Math.round((x || 0) * k * 100) / 100;
  const row = db.put('Alimentos', { id: f.id || uid(), nome: v.nome, kcal: p(v.kcal), prot: p(v.prot), carb: p(v.carb), gord: p(v.gord), porcao_nome: v.pn, porcao_g: v.pg || (v.por !== 100 ? v.por : null), codigo: f.codigo || '' });
  toast('Alimento salvo'); return own(row);
}

/* ---------- código de barras ---------- */
/** Lê pela câmera quando o navegador sabe (Chrome no Android); senão, ou se falhar, dá para digitar. */
async function readCode() {
  let stream, vivo = true;
  const code = await modal({
    title: 'Código de barras',
    body: `<video id="cam" class="cam" playsinline muted hidden></video><p class="small muted" id="cam-m">${'BarcodeDetector' in window ? 'Abrindo a câmera…' : 'Este navegador não lê pela câmera. Digite os números abaixo das barras.'}</p><input id="cod" inputmode="numeric" placeholder="7891000100103" autocomplete="off">`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Buscar', cls: 'primary', value: d => $('#cod', d).value.replace(/\D/g, '') }],
    onMount: async (d, close) => {
      if (!('BarcodeDetector' in window)) return;
      try {
        const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!vivo) return stream.getTracks().forEach(t => t.stop());
        const v = $('#cam', d); v.srcObject = stream; v.hidden = false; await v.play(); $('#cam-m', d).textContent = 'Aponte para o código do produto.';
        const loop = async () => { if (!vivo) return; try { const r = await det.detect(v); if (r[0]) { haptic(60); return close(r[0].rawValue); } } catch { /* quadro ruim: tenta o próximo */ } setTimeout(loop, 180); };
        loop();
      } catch { const m = $('#cam-m', d); if (m) m.textContent = 'Não consegui abrir a câmera. Digite o número.'; }
    },
  });
  vivo = false; stream?.getTracks().forEach(t => t.stop());
  return code;
}
/** Procura nos seus alimentos e depois na Open Food Facts. Só o número do código sai do celular. */
export async function byCode(code) {
  const meu = db.all('Alimentos').find(a => a.codigo === code); if (meu) return own(meu);
  let p = null, rede = true;
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_pt,brands,nutriments,serving_quantity`);
    if (r.ok) p = (await r.json()).product; else if (r.status !== 404) rede = false;
  } catch { rede = false; }
  const n = p?.nutriments || {}, kcal = n['energy-kcal_100g'] ?? (n['energy_100g'] ? n['energy_100g'] / 4.184 : null), marca = (p?.brands || '').split(',')[0].trim(), nome = p?.product_name_pt || p?.product_name || '';
  const g = Number(p?.serving_quantity) || null;
  return foodForm({ codigo: code, per100: true, nome: [nome, marca && !norm(nome).includes(norm(marca)) ? marca : ''].filter(Boolean).join(' '), kcal, prot: n.proteins_100g, carb: n.carbohydrates_100g, gord: n.fat_100g, porcao_g: g, porcao_nome: g ? 'porção' : '',
    aviso: kcal != null ? 'Encontrado em uma base feita por voluntários. Compare com o rótulo antes de salvar.' : rede ? 'Este produto não está na base. Copie do rótulo uma vez; depois é só ler o código.' : 'Sem conexão com a base agora. Copie do rótulo.' });
}
async function quickKcal() {
  const v = await modal({ title: 'Só as calorias', body: `<p class="small muted">Para quando comer fora e não souber os detalhes.</p><label>O que foi<input id="k-n" placeholder="Ex.: Rodízio"></label><label>Calorias<input id="k-k" class="big-input" inputmode="numeric" placeholder="900"></label><div class="grid3"><label>Proteína<input id="k-p" inputmode="decimal" placeholder="g"></label><label>Carbo<input id="k-c" inputmode="decimal" placeholder="g"></label><label>Gordura<input id="k-g" inputmode="decimal" placeholder="g"></label></div>`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => ({ nome: $('#k-n', d).value.trim() || 'Refeição', kcal: num($('#k-k', d).value), prot: num($('#k-p', d).value) || 0, carb: num($('#k-c', d).value) || 0, gord: num($('#k-g', d).value) || 0 }) }] });
  if (!v) return null; if (!(v.kcal > 0)) { toast('Informe as calorias'); return null; }
  return { alimento_id: '', gramas: null, medida: '', ...v };
}

/** Adicionar vários alimentos seguidos à mesma refeição. */
export async function addFood(date = todayStr(), ref = mealNow()) {
  let postos = 0;
  for (;;) {
    const li = f => `<button class="pick-item" data-f="${f.id}"><span class="c-main"><span>${esc(f.nome)}</span><small>${n0(scale(f, defaultG(f)).kcal)} kcal · ${esc(f.ultMed || (f.medidas[0] ? '1 ' + f.medidas[0][0] : '100 g'))}</small></span>${ic('plus', 'sm')}</button>`;
    const pratos = db.all('Pratos').sort((a, b) => a.nome.localeCompare(b.nome)), comuns = usual(ref);
    const ini = `${pratos.length ? `<div class="choice-sep">Seus pratos</div>${pratos.map(p => `<button class="pick-item" data-p="${p.id}"><span class="c-main"><span>${esc(p.nome)}</span><small>${n0(total(p.itens || []).kcal)} kcal · ${(p.itens || []).length} itens</small></span>${ic('plus', 'sm')}</button>`).join('')}` : ''}
      <div class="choice-sep">${comuns.length ? 'Você costuma comer' : 'Comuns'}</div>${(comuns.length ? comuns : BASE.filter(f => f.pop).slice(0, 25)).map(li).join('')}`;
    const pick = await modal({
      title: mealName(ref), full: true,
      body: `<div class="searchbox">${ic('search')}<input id="ff" type="search" placeholder="Buscar: arroz, frango grelhado" autocomplete="off"></div>
        <div class="row"><button class="btn soft sm grow" data-v="cod">${ic('barcode', 'sm')} Código</button><button class="btn soft sm grow" data-v="new">${ic('plus', 'sm')} Criar</button><button class="btn soft sm grow" data-v="kcal">Só kcal</button></div>
        <div class="pick-list" id="fr">${ini}</div>${postos ? `<button class="btn primary block" data-v="ok">Pronto, ${postos} ${postos === 1 ? 'item' : 'itens'}</button>` : ''}`,
      onMount: (d, close) => {
        const q = $('#ff', d), box = $('#fr', d);
        q.oninput = () => { const r = search(q.value, ref); box.innerHTML = q.value.trim() ? (r.map(li).join('') || `<p class="empty">Não achei. Toque em Criar para cadastrar.</p>`) : ini; box.scrollTop = 0; };
        d.addEventListener('click', e => { const b = e.target.closest('[data-f],[data-p],[data-v]'); if (b) close(b.dataset.f ? 'f:' + b.dataset.f : b.dataset.p ? 'p:' + b.dataset.p : b.dataset.v === 'new' ? 'new:' + q.value.trim() : b.dataset.v); });
        if (matchMedia('(hover: hover)').matches) q.focus();
      },
    });
    if (!pick || pick === 'ok') break;
    let f = null;
    if (pick === 'kcal') { const x = await quickKcal(); if (x) { addItem(date, ref, x); postos++; } continue; }
    if (pick.startsWith('p:')) { const n = await addDish(date, ref, db.get('Pratos', pick.slice(2))); if (n) postos += n; continue; }
    if (pick === 'cod') { const c = await readCode(); if (c && c.length >= 8) f = await byCode(c); else if (c) toast('O código tem de 8 a 13 números'); }
    else if (pick.startsWith('new:')) f = await foodForm({ nome: pick.slice(4) });
    else { const id = pick.slice(2); f = usual(ref, 60).find(x => x.id === id) || food(id); }
    if (!f) continue;
    const q = await qtySheet(f); if (!q) continue;
    addItem(date, ref, { alimento_id: f.id, nome: f.nome, ...q, ...scale(f, q.gramas) }); postos++; haptic(); toast(`${f.nome} em ${mealName(ref)}`, 1300);
  }
  if (postos) db.emit('Refeicoes');
  return postos;
}
async function addDish(date, ref, p) {
  const v = await choose(p.nome, [[1, 'Inteiro'], [0.5, 'Metade'], [1.5, 'Um e meio'], [2, 'Dobro']].map(([k, l]) => ({ label: l, sub: `${n0(total(p.itens).kcal * k)} kcal`, value: k }))); if (!v) return 0;
  p.itens.forEach((x, i) => addItem(date, ref, { ...x, ordem: Date.now() + i, gramas: x.gramas ? r1(x.gramas * v) : null, medida: v === 1 ? x.medida : '', kcal: Math.round(x.kcal * v), prot: r1(x.prot * v), carb: r1(x.carb * v), gord: r1(x.gord * v) }));
  toast(`${p.nome} em ${mealName(ref)}`); return p.itens.length;
}
async function mealMenu(date, ref) {
  const itens = eaten(date).filter(r => r.refeicao === ref), ult = lastMeal(date, ref);
  const v = await choose(mealName(ref), [
    { icon: 'plus', label: 'Adicionar alimento', value: 'add' },
    ...(ult ? [{ icon: 'repeat', label: 'Repetir a última', sub: `${fmtDate(ult.data)} · ${n0(total(ult.itens).kcal)} kcal`, value: 'rep' }] : []),
    ...(itens.length ? [{ icon: 'copy', label: 'Salvar como prato', sub: 'Para lançar tudo com um toque', value: 'dish' }, ...(date !== todayStr() ? [{ icon: 'calendar', label: 'Copiar para hoje', value: 'today' }] : []), { icon: 'trash', label: 'Limpar refeição', value: 'del', cls: 'danger' }] : []),
  ]);
  if (v === 'add') await addFood(date, ref);
  if (v === 'rep') repeat(date, ref);
  if (v === 'today') { itens.forEach((r, i) => addItem(todayStr(), ref, { ...asItem(r), ordem: Date.now() + i })); toast('Copiado para hoje'); }
  if (v === 'del' && await confirmBox(`Tirar os ${itens.length} itens de ${mealName(ref)}?`, 'Limpar', true)) itens.forEach(r => db.remove('Refeicoes', r.id));
  if (v === 'dish') { const nome = await modal({ title: 'Salvar como prato', body: '<label>Nome<input id="dn" placeholder="Ex.: Café de sempre"></label>', actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => $('#dn', d).value.trim() }], onMount: d => setTimeout(() => $('#dn', d).focus(), 80) }); if (nome) { db.put('Pratos', { id: uid(), nome, itens: itens.map(asItem) }); toast('Prato salvo'); } }
}
function repeat(date, ref) { const u = lastMeal(date, ref); if (!u) return; u.itens.forEach((r, i) => addItem(date, ref, { ...asItem(r), ordem: Date.now() + i })); haptic(); toast(`${mealName(ref)} repetido`); db.emit('Refeicoes'); }

export async function targetSheet() {
  const s = snapshot();
  if (!s.last) { toast('Primeiro, registre seu peso'); await medidaSheet(); if (!snapshot().last) return; }
  if (!snapshot().bmr) { await profileSheet(true); if (!snapshot().bmr) return; }
  const c = db.get('MetaNutri', 'meta') || { objetivo: 'manter', fator: 1.4, prot_kg: 1.8 }, S = snapshot(), magro = S.imc && S.imc < 18.5;
  const AJ = { perder: [[-0.1, 'Devagar'], [-0.15, 'Moderado'], [-0.2, 'Rápido']], manter: [[0, '']], ganhar: [[0.05, 'Devagar'], [0.1, 'Moderado']] };
  let obj = magro && c.objetivo === 'perder' ? 'manter' : c.objetivo, aj = c.ajuste || 0;
  const v = await modal({
    title: 'Sua meta', body: `<label>Objetivo<div class="seg">${[['perder', 'Perder gordura'], ['manter', 'Manter'], ['ganhar', 'Ganhar massa']].map(([k, l]) => `<button type="button" data-o="${k}">${l}</button>`).join('')}</div></label>
      <label id="n-rl">Ritmo<div class="seg" id="n-r"></div></label><p class="small warn-ink" id="n-w" hidden></p>
      <label>Seu dia, fora o treino<select id="n-f">${[[1.3, 'Sentado quase o tempo todo'], [1.4, 'Sentado, mas ando um pouco'], [1.55, 'Em pé ou andando bastante'], [1.7, 'Trabalho físico']].map(([k, l]) => `<option value="${k}" ${k === (c.fator || 1.4) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="grid2"><label>Proteína por kg<select id="n-p">${[1.4, 1.6, 1.8, 2, 2.2].map(k => `<option value="${k}" ${k === (c.prot_kg || 1.8) ? 'selected' : ''}>${String(k).replace('.', ',')} g</option>`).join('')}</select></label><label>Água (copos de 250 ml)<input id="n-a" inputmode="numeric" value="${c.agua_meta || Math.max(6, Math.round(S.last.peso * 35 / 250))}"></label></div>
      <label>Calorias fixas<input id="n-k" inputmode="numeric" value="${c.kcal_fixa || ''}" placeholder="deixe vazio para calcular"></label>
      <p class="small muted">Se um nutricionista já definiu suas calorias, use o campo acima. Sem isso, o cálculo é uma estimativa.</p>`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => ({ objetivo: obj, ajuste: aj, fator: +$('#n-f', d).value, prot_kg: +$('#n-p', d).value, agua_meta: Math.min(30, Math.max(1, num($('#n-a', d).value) || 8)), kcal_fixa: num($('#n-k', d).value) || null }) }],
    onMount: d => {
      const paint = () => {
        $$('[data-o]', d).forEach(b => b.classList.toggle('on', b.dataset.o === obj)); $('#n-rl', d).hidden = obj === 'manter';
        if (!AJ[obj].some(x => x[0] === aj)) aj = AJ[obj][obj === 'manter' ? 0 : 1][0];
        $('#n-r', d).innerHTML = AJ[obj].map(([k, l]) => `<button type="button" data-j="${k}" class="${k === aj ? 'on' : ''}">${l}</button>`).join('');
      };
      d.addEventListener('click', e => {
        const o = e.target.closest('[data-o]')?.dataset.o, j = e.target.closest('[data-j]')?.dataset.j, w = $('#n-w', d);
        if (o) { w.hidden = true; if (o === 'perder' && magro) { w.hidden = false; w.textContent = 'Seu peso está abaixo da faixa saudável para sua altura, então o app não calcula uma dieta para emagrecer. Vale conversar com um profissional.'; } else obj = o; paint(); }
        if (j) { aj = +j; paint(); }
      }); paint();
    },
  });
  if (!v) return;
  if (v.kcal_fixa && v.kcal_fixa < 1000) { toast('Menos de 1.000 kcal só com acompanhamento profissional', 4000); return targetSheet(); }
  db.put('MetaNutri', { id: 'meta', ...v }); toast('Meta salva');
}

/* ================= telas ================= */

const bar = (v, t) => `<span class="bar"><i style="width:${t ? Math.max(0, Math.min(100, v / t * 100)) : 0}%"></i></span>`;
const setup = t => `<section class="hero"><span class="eyebrow">${t?.falta ? 'Falta um dado' : 'Começo'}</span><span class="hero-title">${t?.falta === 'peso' ? 'Qual é o seu peso hoje?' : t?.falta ? 'Complete seu perfil' : 'Quanto comer hoje?'}</span><p class="muted small">${t?.falta ? 'O cálculo usa peso, altura, idade e sexo da aba Corpo.' : 'Diga seu objetivo. O app usa seu metabolismo e aumenta a meta nos dias de treino.'}</p><button class="btn primary big block" data-act="meta">${ic('target', 'sm')} Definir meta</button></section>`;
const water = date => db.get('Agua', date)?.copos || 0;

function hoje(date) {
  const l = eaten(date), t = target(date), T = total(l), ok = t && !t.falta, resta = ok ? t.kcal - T.kcal : 0, isT = date === todayStr(), a = water(date), am = ok ? t.agua : 8;
  const treinaHoje = ok && isT && !t.ex && !t.c.kcal_fixa && stats.nextRoutine();
  return `<div class="month-nav"><button class="icon-btn" data-dia="-1" aria-label="Dia anterior">${ic('back')}</button><button class="plain center" data-dia="0"><span class="h2">${isT ? 'Hoje' : date === addDays(todayStr(), -1) ? 'Ontem' : esc(fmtDate(date))}</span></button><button class="icon-btn" data-dia="1" aria-label="Próximo dia" ${isT ? 'disabled style="opacity:.25"' : ''}>${ic('chev')}</button></div>
    ${!ok ? setup(t) : `<section class="card c-comida"><div class="weekcard">${ring(T.kcal, t.kcal, { size: 118, stroke: 11, inner: `<div class="ring-in"><b>${n0(Math.abs(resta))}</b><span class="tiny muted">${resta >= 0 ? 'restam' : 'a mais'}</span></div>` })}
        <div class="stack tight"><span class="small muted">${n0(T.kcal)} de ${n0(t.kcal)} kcal</span>${MAC.map(([k, n]) => `<div class="mac"><span class="row between small"><span>${n}</span><b class="num">${n0(T[k])}<span class="muted"> / ${t[k]} g</span></b></span>${bar(T[k], t[k])}</div>`).join('')}</div></div>
        <div class="row between small muted"><span>${t.ex ? `Inclui ${n0(t.ex)} kcal do ${stats.treinos().some(x => x.data === date) ? 'treino' : 'corrida'} de ${isT ? 'hoje' : 'então'}` : treinaHoje ? `Sobe cerca de ${n0(3.5 * t.peso)} kcal quando você treinar` : t.c.kcal_fixa ? 'Calorias fixas' : 'Dia sem treino'}</span><button class="link-btn small" data-act="meta">Meta</button></div></section>`}
    <section class="card tight"><div class="row between"><div><b>Água</b><div class="small muted">${a} de ${am} copos</div></div><div class="row"><button class="btn soft round sm" data-agua="-1" aria-label="Tirar um copo" ${a ? '' : 'disabled'}>−</button><button class="btn soft round sm" data-agua="1" aria-label="Mais um copo">+</button></div></div><span class="bar water"><i style="width:${Math.min(100, a / am * 100)}%"></i></span></section>
    ${MEALS.filter(([k]) => k !== 'ceia' || l.some(r => r.refeicao === 'ceia') || (isT && mealNow() === 'ceia')).map(([k, n]) => {
      const it = l.filter(r => r.refeicao === k), u = it.length ? null : lastMeal(date, k), tt = total(it);
      return `<section class="meal"><div class="sec"><h2>${n}</h2><span class="row" style="gap:2px">${it.length ? `<span class="small muted">${n0(tt.kcal)} kcal</span>` : ''}<button class="icon-btn" data-menu="${k}" aria-label="Opções de ${n}">${ic('more', 'sm')}</button></span></div>
        <div class="list">${it.map(r => `<button class="li" data-item="${r.id}"><span class="li-main"><span class="li-title">${esc(r.nome)}</span><span class="li-sub">${esc([r.medida || (r.gramas ? `${fmtNum(r.gramas, 0)} g` : ''), macTxt(r)].filter(Boolean).join(' · '))}</span></span><span class="li-val" style="font-size:1.1rem">${n0(r.kcal)}</span></button>`).join('')}
          ${u ? `<button class="li" data-rep="${k}"><span class="icontile">${ic('repeat', 'sm')}</span><span class="li-main"><span class="li-title">Repetir ${u.data === addDays(date, -1) ? 'ontem' : fmtDate(u.data)}</span><span class="li-sub">${esc(u.itens.map(x => x.nome).join(', '))} · ${n0(total(u.itens).kcal)} kcal</span></span></button>` : ''}
          <button class="li slim" data-add="${k}"><span class="ink row">${ic('plus', 'sm')} Adicionar</span></button></div></section>`; }).join('')}`;
}
function semana() {
  const today = todayStr(), d = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map(x => ({ x, t: target(x), T: total(eaten(x)), n: eaten(x).length })), com = d.filter(x => x.n), full = com.filter(x => x.x !== today), base = full.length ? full : com;
  if (!com.length) return '<p class="empty">Registre um dia e a semana aparece aqui.</p>';
  const med = k => base.reduce((a, x) => a + x.T[k], 0) / base.length, tm = k => { const l = base.filter(x => x.t && !x.t.falta); return l.length ? l.reduce((a, x) => a + x.t[k], 0) / l.length : 0; };
  const dentro = base.filter(x => x.t && !x.t.falta && Math.abs(x.T.kcal - x.t.kcal) <= x.t.kcal * 0.1).length, prot = base.filter(x => x.t && !x.t.falta && x.T.prot >= x.t.prot * 0.9).length;
  const ms = db.all('Medidas').filter(m => m.peso && m.data >= addDays(today, -35)).sort((a, b) => a.data.localeCompare(b.data)), a = ms[0], z = ms[ms.length - 1], dias = a && z ? daysBetween(a.data, z.data) : 0, kg = dias >= 14 ? (z.peso - a.peso) / dias * 7 : null, o = db.get('MetaNutri', 'meta')?.objetivo;
  const leitura = kg === null ? 'Com dois pesos separados por 14 dias ou mais, o app compara sua alimentação com a balança.'
    : `Seu peso ${Math.abs(kg) < 0.05 ? 'está estável' : `${kg < 0 ? 'caiu' : 'subiu'} ${fmtNum(Math.abs(kg), 1)} kg por semana`} nos últimos ${dias} dias. ${o === 'perder' ? (kg > -0.1 ? 'Para perder gordura, confira se está registrando tudo; se estiver, escolha um ritmo mais rápido na meta.' : kg < -1 ? 'Está rápido demais: um ritmo mais lento preserva os músculos.' : 'Está no caminho.') : o === 'ganhar' ? (kg < 0.05 ? 'Para ganhar massa, falta comer um pouco mais.' : kg > 0.6 ? 'Está subindo rápido: parte disso tende a ser gordura.' : 'Está no caminho.') : Math.abs(kg) > 0.3 ? 'Para manter, ajuste um pouco as calorias.' : 'Está no caminho.'}`;
  return `<section class="card c-comida"><div class="card-head"><h3>Calorias por dia</h3><span class="tiny muted">${base.length} dia(s) na média</span></div>${vbars(d.map(x => ({ label: WEEKDAY_SHORT[parseDate(x.x).getDay()][0], value: x.T.kcal, text: x.T.kcal ? fmtNum(x.T.kcal / 1000, 1) : '' })))}<p class="small muted">Em mil kcal. Média ${n0(med('kcal'))}${tm('kcal') ? `, meta média ${n0(tm('kcal'))}` : ''}.</p></section>
    <div class="kpis">${MAC.map(([k, n]) => `<div class="kpi"><span class="v money">${n0(med(k))}<small>g</small></span><span class="l">${n.toLowerCase()}${tm(k) ? `, meta ${n0(tm(k))}` : ''}</span></div>`).join('')}</div>
    ${tm('kcal') ? `<div class="kpis two"><div class="kpi"><span class="v">${dentro}<small>/${base.length}</small></span><span class="l">dias perto da meta</span></div><div class="kpi"><span class="v">${prot}<small>/${base.length}</small></span><span class="l">dias com proteína em dia</span></div></div>` : ''}
    <section class="card"><h3>E na balança?</h3><p class="small muted">${leitura}</p><a class="btn soft block" href="#/corpo">Ver meu peso</a></section>`;
}
function meus() {
  const p = db.all('Pratos').sort((a, b) => a.nome.localeCompare(b.nome)), f = myFoods();
  return `<div class="sec"><h2>Pratos</h2></div>${p.length ? `<div class="list">${p.map(x => `<button class="li" data-prato="${x.id}"><span class="li-main"><span class="li-title">${esc(x.nome)}</span><span class="li-sub">${esc((x.itens || []).map(i => i.nome).join(', '))}</span></span><span class="li-val" style="font-size:1.1rem">${n0(total(x.itens || []).kcal)}</span></button>`).join('')}</div>` : '<p class="empty">Monte uma refeição em Hoje, toque em ⋯ e em "Salvar como prato".</p>'}
    <div class="sec"><h2>Seus alimentos</h2><button class="link" data-act="food">${ic('plus', 'xs')} Alimento</button></div>${f.length ? `<div class="list">${f.map(x => `<button class="li" data-food="${x.id}"><span class="li-main"><span class="li-title">${esc(x.nome)}</span><span class="li-sub">${n0(x.kcal)} kcal · ${macTxt(x)} em 100 g</span></span><span class="li-trail">${ic('chev', 'sm')}</span></button>`).join('')}</div>` : '<p class="empty">Cadastre pelo rótulo ou pelo código de barras.</p>'}
    <p class="tiny faint center">Base: Tabela TACO (NEPA/UNICAMP) e valores médios de rótulo. Medidas caseiras são aproximadas. Produtos por código: Open Food Facts.</p>`;
}

export function nutrition(main, nav, arg = '') {
  let date = todayStr();
  const T = { '': [() => hoje(date), 'Alimentação'], semana: [semana, 'Alimentação'], meus: [meus, 'Alimentação'] }, [view, title] = T[arg] || T[''];
  const draw = () => { main.innerHTML = view(); };
  main.onclick = async e => {
    const g = k => e.target.closest(`[data-${k}]`)?.dataset[k], act = g('act');
    if (g('dia')) { date = g('dia') === '0' ? todayStr() : addDays(date, +g('dia')); if (date > todayStr()) date = todayStr(); }
    else if (g('agua')) { db.put('Agua', { id: date, data: date, copos: Math.max(0, water(date) + +g('agua')) }, { silent: true }); haptic(8); }
    else if (g('add')) await addFood(date, g('add'));
    else if (g('rep')) repeat(date, g('rep'));
    else if (g('menu')) await mealMenu(date, g('menu'));
    else if (g('item')) {
      const r = db.get('Refeicoes', g('item')), f = r.alimento_id && food(r.alimento_id);
      if (!f) { if (await confirmBox(`Tirar "${r.nome}"?`, 'Tirar', true)) db.remove('Refeicoes', r.id); }
      else { const q = await qtySheet(f, { g: r.gramas, med: r.medida || '', del: true }); if (q === '__del') db.remove('Refeicoes', r.id); else if (q) db.put('Refeicoes', { id: r.id, ...q, ...scale(f, q.gramas) }, { silent: true }); }
    } else if (g('prato')) { const p = db.get('Pratos', g('prato')); const v = await choose(p.nome, [{ icon: 'plus', label: `Comer agora`, sub: mealName(mealNow()), value: 'add' }, { icon: 'trash', label: 'Excluir prato', value: 'del', cls: 'danger' }]); if (v === 'add') { if (await addDish(todayStr(), mealNow(), p)) db.emit('Refeicoes'); } if (v === 'del') db.remove('Pratos', p.id); }
    else if (g('food')) await foodForm(db.get('Alimentos', g('food')));
    else if (act === 'meta') await targetSheet(); else if (act === 'food') await foodForm();
    else return;
    if (location.hash.replace(/^#\/comida\/?/, '') === arg) draw();
  };
  draw();
  return { title, refresh: draw };
}

export function foodTile() {
  const l = eaten(todayStr()), T = total(l), t = target();
  if (!t || t.falta) return { v: l.length ? n0(T.kcal) : '–', sub: l.length ? 'kcal hoje · defina sua meta' : 'defina sua meta', pct: null };
  const r = t.kcal - T.kcal;
  return { v: `${n0(Math.abs(r))}<small>kcal</small>`, sub: `${r >= 0 ? 'restantes' : 'acima da meta'} · proteína ${n0(T.prot)} de ${t.prot} g`, pct: T.kcal / t.kcal * 100 };
}
