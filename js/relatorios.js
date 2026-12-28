// Relatórios: dia, semana, mês (do salão) e período livre
import * as db from './db.js';
import * as M from './model.js';
import { h, icon, eur, eur0, todayIso, addIso, iso, parse, monday, today, dWeek, dShort, periodOf, shiftPeriod, periodByYM, MS } from './util.js';
import { bookingActions } from './caixa.js';
import { caixaSheet } from './fechocaixa.js';
import { go, back } from './app.js';

export function render(el, [vista = 'mes', ref]) {
  const t = todayIso();
  let a, b, tit, prevRef, nextRef, prevLbl;
  if (vista === 'dia') {
    const d = ref || t; a = b = d; tit = 'Dia · ' + (d === t ? 'hoje, ' : '') + dWeek(d).toLowerCase();
    prevRef = addIso(d, -1); nextRef = addIso(d, 1); prevLbl = 'dia anterior';
  } else if (vista === 'semana') {
    const m = iso(monday(parse(ref || t))); a = m; b = addIso(m, 6); tit = 'Semana · ' + dShort(a) + ' a ' + dShort(b);
    prevRef = addIso(m, -7); nextRef = addIso(m, 7); prevLbl = 'semana anterior';
  } else if (vista === 'livre') {
    const [x, y] = (ref || '').split('_'); a = x || t; b = y || t; tit = dShort(a) + ' a ' + dShort(b);
  } else {
    const p = ref ? periodByYM(+ref.slice(0, 4), +ref.slice(5, 7) - 1) : periodOf(today());
    a = p.a; b = p.b; tit = p.nome + ' · ' + p.txt; prevRef = shiftPeriod(p, -1).ym; nextRef = shiftPeriod(p, 1).ym; prevLbl = 'mês anterior';
  }
  const S = M.stats(a, b);
  let P = null;
  if (prevRef && vista !== 'livre') {
    let pa, pb;
    if (vista === 'dia') { pa = pb = prevRef; } else if (vista === 'semana') { pa = prevRef; pb = addIso(prevRef, 6); } else { const p = periodByYM(+prevRef.slice(0, 4), +prevRef.slice(5, 7) - 1); pa = p.a; pb = p.b; }
    P = M.stats(pa, pb);
  }
  const box = (l, v, sub) => `<div class="stat"><small>${l}</small><b>${v}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
  const servs = Object.entries(S.serv).sort((x, y) => y[1].v - x[1].v), maxV = Math.max(1, ...servs.map(x => x[1].v));
  const days = {}; S.pagas.forEach(x => { const d = M.diaPago(x); (days[d] = days[d] || []).push(x); }); S.lTips.forEach(x => (days[x.data] = days[x.data] || []));
  const tipsD = d => S.lTips.filter(x => x.data === d);
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button><header class="scr-hd"><div class="ttl"><h1>Relatórios</h1><p class="sub">${h(tit)}</p></div></header>
    <div class="seg" role="tablist">${[['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês'], ['livre', 'Datas']].map(([k, l]) => `<button role="tab" class="${vista === k ? 'on' : ''}" data-v="${k}">${l}</button>`).join('')}</div>
    ${vista === 'livre' ? `<div class="row2 range"><label>De<input type="date" data-a value="${a}"></label><label>Até<input type="date" data-b value="${b}"></label></div>`
      : `<div class="pager"><button class="icon-btn bd" data-p="${prevRef}" aria-label="Anterior">${icon('left')}</button><span>${h(tit)}</span><button class="icon-btn bd" data-p="${nextRef}" aria-label="Seguinte">${icon('right')}</button></div>`}
    <div class="stats">
      ${box('Faturação', eur0(S.fat), [S.tips ? 'com ' + eur0(S.tips) + ' de tips' : '', P ? prevLbl + ': ' + eur0(P.fat) : ''].filter(Boolean).join(' · '))}
      ${vista !== 'livre' && b >= todayIso() ? box('Faturação prevista', eur0(S.prev), 'recebido + marcações por fazer') : box('Valor médio por dia', eur0(S.medio), S.dias + (S.dias === 1 ? ' dia com trabalho' : ' dias com trabalho'))}
      ${box('Marcações concluídas', S.pagas.length, vista !== 'livre' && b >= todayIso() ? 'previstas: ' + S.nPrev : '')}
      ${box('Faltas', S.faltas.length, P ? prevLbl + ': ' + P.faltas.length : '')}
    </div>
    ${Object.keys(S.metodos).length ? `<div class="card"><h3>Como recebeste</h3>${Object.entries(S.metodos).map(([k, v]) => `<div class="li"><span>${h(k)}</span><span>${eur(v)}</span></div>`).join('')}</div>` : ''}
    <div class="card"><h3>Serviços</h3>${servs.length ? servs.map(([k, v]) => `<div class="bar-row"><div class="li sm"><span>${h(k)} <small>× ${v.n}</small></span><span>${eur(v.v)}</span></div><div class="bar"><i style="width:${v.v / maxV * 100}%"></i></div></div>`).join('') : '<p class="muted">Sem pagamentos neste período.</p>'}</div>
    <div class="card"><h3>Recebido</h3>${Object.keys(days).length ? '<p class="hint">Toca num dia para abrir a caixa.</p>' : ''}${Object.keys(days).sort().reverse().map(d => `<button class="day-hd" data-dia="${d}" aria-label="Abrir a caixa de ${h(dWeek(d))}"><span>${h(dWeek(d))}</span><span>${eur(days[d].reduce((t, x) => t + M.paidValue(x), 0) + M.somaTips(tipsD(d)))} ›</span></button>${days[d].sort((x, y) => x.inicio.localeCompare(y.inicio)).map(x => `<button class="li btnli" data-bk="${x.id}"><span>${h(M.whoName(x))}<small>${h(M.bServ(x))} · ${x.data !== d ? 'marcação de ' + h(dShort(x.data)) : x.inicio} · ${h(x.pago.metodo || '')}</small></span><span>${eur(x.pago.total)}</span></button>`).join('')}${tipsD(d).map(x => `<button class="li btnli" data-cx="${x.caixa}"><span>Tips<small>do fecho da caixa</small></span><span>${eur(x.valor)}</span></button>`).join('')}`).join('') || '<p class="muted">Nada recebido neste período.</p>'}</div>`;
  el.querySelector('[data-back]').onclick = back;
  el.querySelectorAll('[data-v]').forEach(x => (x.onclick = () => go('relatorios/' + x.dataset.v, true)));
  el.querySelectorAll('[data-p]').forEach(x => (x.onclick = () => go('relatorios/' + vista + '/' + x.dataset.p, true)));
  el.querySelectorAll('[data-bk]').forEach(x => (x.onclick = () => bookingActions(db.get('bookings', x.dataset.bk))));
  el.querySelectorAll('[data-cx]').forEach(x => (x.onclick = () => caixaSheet(x.dataset.cx)));
  el.querySelectorAll('[data-dia]').forEach(x => (x.onclick = () => caixaSheet(x.dataset.dia)));
  const ia = el.querySelector('[data-a]'), ib = el.querySelector('[data-b]');
  if (ia) { const f = () => go('relatorios/livre/' + (ia.value || a) + '_' + (ib.value || b), true); ia.onchange = f; ib.onchange = f; }
}
