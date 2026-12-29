// Agenda: Google Agenda (lido pelo script da planilha), eventos do app, tarefas com data e vencimentos.
import * as db from './db.js';
import * as sync from './sync.js';
import * as stats from './stats.js';
import { esc, $, $$, uid, todayStr, addDays, parseDate, weekStart, fmtLong, ic, MONTHS } from './util.js';
import { toast, modal, confirmBox } from './ui.js';
import { payables, receivables, brl } from './money.js';
import { payBill, txSheet } from './finance.js';
import { findTx } from './money.js';
import { openTasks, dues, taskSheet, toggleTask, dueSheet } from './life.js';

const google = () => db.getMeta('agenda', null);

/** Eventos do Google + os criados no app que ainda não apareceram lá. */
export function events() {
  const g = google(), meus = db.all('Eventos'), porGcal = new Map(meus.filter(e => e.gcal_id).map(e => [e.gcal_id, e]));
  const apagados = new Set(db.TABLES.includes('Eventos') ? db.dump().Eventos.filter(e => e.excluido && e.gcal_id).map(e => e.gcal_id) : []);
  const doGoogle = (g?.eventos || []).filter(e => !apagados.has(e.gcal_id)).map(e => {
    const meu = porGcal.get(e.gcal_id);
    // editado no app depois da última leitura da agenda: vale o do app até a próxima
    return meu && meu.atualizado_em > g.em ? { ...e, ...meu, data_fim: meu.data, app: meu.id } : { ...e, app: meu?.id };
  });
  const lidos = new Set((g?.eventos || []).map(e => e.gcal_id));
  const soApp = meus.filter(e => !lidos.has(e.gcal_id) && !(e.gcal_id && g && e.atualizado_em < g.em && e.data >= addDays(todayStr(), -30) && e.data <= addDays(todayStr(), 119)))
    .map(e => ({ ...e, data_fim: e.data, app: e.id, pendente: !e.gcal_id }));
  return [...doGoogle, ...soApp];
}
/** Tudo que acontece num dia, em ordem de horário (dia inteiro primeiro). */
export function dayItems(date) {
  const ev = events().filter(e => e.data <= date && (e.data_fim || e.data) >= date && !(e.data < date && e.data_fim === date && e.hora_fim && e.hora_fim <= '06:00'))
    .map(e => ({ tipo: 'evento', hora: e.data === date ? e.hora || '' : '', fim: e.hora_fim || '', titulo: e.titulo, sub: [e.hora ? (e.data === date ? `${e.hora}${e.hora_fim ? ' às ' + e.hora_fim : ''}` : 'continua de ontem') : 'dia todo', e.local].filter(Boolean).join(' · '), ref: e }));
  const tk = openTasks().filter(t => t.data === date).map(t => ({ tipo: 'tarefa', hora: t.hora || '', titulo: t.titulo, sub: [t.hora, 'tarefa'].filter(Boolean).join(' · '), ref: t }));
  const vc = dues().filter(v => v.data === date).map(v => ({ tipo: 'venc', hora: '', titulo: `Vence: ${v.nome}`, sub: v.observacao || 'vencimento', ref: v }));
  const pg = [...payables(date).map(b => [b, 'vence']), ...receivables(date).map(b => [b, 'a receber'])].filter(([b]) => b.data === date)
    .map(([b, t]) => ({ tipo: 'conta', hora: '', titulo: b.nome, sub: `${brl(b.valor)} · ${t}`, ref: { id: b.fatura ? `f:${b.fatura.card.id}:${b.fatura.key}` : b.tx.id } }));
  const tr = stats.treinos().filter(t => t.data === date).map(t => ({ tipo: 'treino', hora: (t.inicio || '').slice(11, 16), titulo: t.rotina_nome || 'Treino livre', sub: t.fim ? 'treino feito' : 'treino em andamento', ref: t }));
  return [...vc, ...pg, ...ev, ...tk, ...tr].sort((a, b) => a.hora.localeCompare(b.hora));
}
const LOOK = { evento: ['calendar', 'c-agenda'], tarefa: ['check', 'c-tarefa'], venc: ['bell', 'c-venc'], conta: ['wallet', 'c-fin'], treino: ['dumbbell', 'c-treino'] };
export function itemLi(it) {
  const [icon, cls] = LOOK[it.tipo], key = it.tipo === 'evento' ? it.ref.app || 'g:' + it.ref.gcal_id : it.ref.id;
  return `<div class="li"><span class="icontile area ${cls}">${ic(icon, 'sm')}</span><button class="li-main plain" data-item="${it.tipo}|${esc(key)}"><span class="li-title">${esc(it.titulo)}</span><span class="li-sub">${esc(it.sub)}${it.ref.pendente ? ' · aguardando envio' : ''}</span></button>
    ${it.tipo === 'tarefa' ? `<button class="tick" data-tick="${it.ref.id}" aria-label="Concluir ${esc(it.titulo)}">${ic('check')}</button>` : it.tipo === 'conta' ? `<button class="btn soft sm" data-pay="${esc(it.ref.id)}">${it.sub.endsWith('receber') ? 'Recebi' : 'Pagar'}</button>` : ''}</div>`;
}
/** Abre o item tocado. Devolve true se tratou. */
export async function openItem(key, nav) {
  const i = key.indexOf('|'), tipo = key.slice(0, i), id = key.slice(i + 1);
  if (tipo === 'tarefa') await taskSheet(db.get('Tarefas', id));
  else if (tipo === 'venc') await dueSheet(db.get('Vencimentos', id));
  else if (tipo === 'conta') { if (id.startsWith('f:')) nav(`#/financas/conta/${id.split(':')[1]}/${id.split(':')[2]}`); else await txSheet(findTx(id)); }
  else if (tipo === 'treino') nav(`#/treino/${id}`);
  else if (id.startsWith('g:')) {
    const e = events().find(x => 'g:' + x.gcal_id === id); if (!e) return;
    await modal({ title: e.titulo, body: `<p>${esc(fmtLong(e.data))}${e.hora ? `, ${e.hora}${e.hora_fim ? ' às ' + e.hora_fim : ''}` : e.data_fim > e.data ? ` até ${esc(fmtLong(e.data_fim))}` : ', dia todo'}</p>${e.local ? `<p class="muted">${esc(e.local)}</p>` : ''}
      <p class="small muted">Este evento foi criado no Google Agenda. Para mudar, abra por lá.</p><a class="btn soft block" href="https://calendar.google.com/calendar/r/day/${e.data.replace(/-/g, '/')}" target="_blank" rel="noopener">Abrir no Google Agenda</a>` });
  } else { const e = events().find(x => x.app === id); if (e) await eventSheet({ ...e, id }); }
}

export async function eventSheet(e = {}) {
  const v = await modal({
    title: e.id ? 'Editar evento' : 'Novo evento',
    body: `<label>Título<input id="e-t" value="${esc(e.titulo || '')}" placeholder="Ex.: Dentista"></label>
      <label>Data<input type="date" id="e-d" value="${e.data || todayStr()}"></label>
      <div class="grid2"><label>Começa<input type="time" id="e-h" value="${e.hora || ''}"></label><label>Termina<input type="time" id="e-f" value="${e.hora_fim || ''}"></label></div>
      <p class="tiny muted">Sem horário, vale o dia todo.</p>
      <label>Local<input id="e-l" value="${esc(e.local || '')}" placeholder="opcional"></label>
      ${e.id ? `<button class="btn danger block" id="e-x">${ic('trash', 'sm')} Excluir</button>` : ''}`,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', cls: 'primary', value: d => ({ titulo: $('#e-t', d).value.trim(), data: $('#e-d', d).value, hora: $('#e-h', d).value, hora_fim: $('#e-f', d).value, local: $('#e-l', d).value.trim() }) }],
    onMount: (d, close) => { if (!e.titulo) setTimeout(() => $('#e-t', d).focus(), 80); $('#e-x', d)?.addEventListener('click', () => close('__del')); },
  });
  if (!v) return;
  if (v === '__del') { if (await confirmBox(`Excluir "${e.titulo}"? Ele também sai do Google Agenda.`, 'Excluir', true)) { db.remove('Eventos', e.id); toast('Evento excluído'); } return; }
  if (!v.titulo || !v.data) { toast('Informe título e data'); return eventSheet({ ...e, ...v }); }
  if (!v.hora) v.hora_fim = '';
  db.put('Eventos', { id: e.id || uid(), ...v, observacao: e.observacao || '' });
  toast(google()?.ok ? 'Evento salvo. Vai para o Google Agenda.' : 'Evento salvo no app');
}

/** Aviso sobre a ligação com o Google Agenda, quando ela não está funcionando. */
function linkNote() {
  if (!sync.isConfigured()) return '';
  const g = google();
  if (g?.ok) return `<p class="tiny faint center">Google Agenda lido ${new Date(g.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>`;
  return `<a class="banner" href="#/ajustes"><span class="icontile">${ic('calendar', 'sm')}</span><span class="grow"><b>Ligue o Google Agenda</b><span class="small muted">${g && !g.ok ? 'O script ainda não tem permissão: rode a função setup e autorize.' : 'Falta atualizar o script da planilha.'}</span></span>${ic('chev', 'sm')}</a>`;
}

export function agenda(main, nav) {
  let sel = todayStr();
  const draw = () => {
    const ws = weekStart(sel), days = Array.from({ length: 7 }, (_, i) => addDays(ws, i)), today = todayStr(), items = dayItems(sel), d = parseDate(sel);
    const next = sel === today ? Array.from({ length: 6 }, (_, i) => addDays(today, i + 1)).map(x => [x, dayItems(x)]).filter(x => x[1].length) : [];
    main.innerHTML = `
      ${linkNote().startsWith('<a') ? linkNote() : ''}
      <section class="card tight">
        <div class="month-nav"><button class="icon-btn" data-wk="-7" aria-label="Semana anterior">${ic('back')}</button><button class="plain center" data-day="${today}"><span class="h2">${MONTHS[d.getMonth()]}</span><span class="tiny muted"> ${d.getFullYear()}${sel !== today ? ' · voltar para hoje' : ''}</span></button><button class="icon-btn" data-wk="7" aria-label="Próxima semana">${ic('chev')}</button></div>
        <div class="days">${days.map((x, i) => `<button data-day="${x}" class="${x === sel ? 'on' : ''} ${x === today ? 'today' : ''}" aria-pressed="${x === sel}" aria-label="${esc(fmtLong(x))}"><small>${'STQQSSD'[i]}</small>${parseDate(x).getDate()}<i class="${dayItems(x).length ? 'has' : ''}"></i></button>`).join('')}</div>
      </section>
      <div class="sec"><h2>${sel === today ? 'Hoje' : esc(fmtLong(sel))}</h2><button class="link" data-act="new">${ic('plus', 'xs')} Evento</button></div>
      ${items.length ? `<div class="list">${items.map(itemLi).join('')}</div>` : '<p class="empty">Nada marcado.</p>'}
      ${next.map(([x, l]) => `<div class="sec"><h2>${x === addDays(today, 1) ? 'Amanhã' : esc(fmtLong(x))}</h2></div><div class="list">${l.map(itemLi).join('')}</div>`).join('')}
      ${linkNote().startsWith('<p') ? linkNote() : ''}`;
  };
  main.onclick = async e => {
    const g = k => e.target.closest(`[data-${k}]`)?.dataset[k];
    if (g('wk')) sel = addDays(sel, Number(g('wk'))); else if (g('day')) sel = g('day'); else if (g('tick')) toggleTask(g('tick')); else if (g('pay')) await payBill(g('pay')); else if (g('item')) await openItem(g('item'), nav); else if (g('act') === 'new') await eventSheet({ data: sel }); else return;
    if (main.isConnected && location.hash === '#/agenda') draw();
  };
  sync.wantAgenda();
  draw();
  return { title: 'Agenda', refresh: draw };
}
