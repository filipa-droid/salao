// Agenda: vista diária e semanal
import * as db from './db.js';
import * as M from './model.js';
import { h, icon, iso, parse, today, todayIso, addIso, monday, dWeek, dShort, MS, WD, toMin, toHM, eur0, $, $$, toast } from './util.js';
import { bookingForm, blockForm, blockActions } from './marcacao.js';
import { bookingActions } from './caixa.js';
import { go } from './app.js';
import { caixaSheet, fechada } from './fechocaixa.js';
import { esperaSheet, cabemNoDia } from './espera.js';
import { lembretesSheet, avisoN } from './lembretes.js';

// Píxeis por hora: calculados para o horário de trabalho caber inteiro no ecrã ao abrir
function fitPx(sc, pad, abre, fecha, min, max) { const hrs = Math.max(1, fecha - abre); return Math.max(min, Math.min(max, (sc.clientHeight - pad) / hrs)); }

export function render(el, [vista = 'dia', dIso]) {
  const d = dIso && /^\d{4}-\d{2}-\d{2}$/.test(dIso) ? dIso : todayIso();
  if (vista === 'semana') return renderWeek(el, d);
  return renderDay(el, d);
}

// A agenda mostra sempre as 24 horas; o horário de trabalho só sombreia o resto e decide onde a agenda abre
// vIni..vFim: o que se vê ao abrir (do início do horário até uma hora depois do fim: 09:00–21:00), alargado para caberem as marcações desses dias
// hours(dias): sombreado do horário do 1.º dia; a janela que se vê ao abrir cobre o horário de todos os dias pedidos
function hours(dias) {
  const hs = dias.map(M.horario), ab = hs.filter(x => x.aberto), s = db.settings();
  const vIni = ab.length ? Math.floor(Math.min(...ab.map(x => x.ini)) / 60) : s.horaIni, vFim = ab.length ? Math.min(24, Math.ceil(Math.max(...ab.map(x => x.fim)) / 60) + 1) : Math.min(24, s.horaFim + 1);
  const h0 = hs[0];
  // marcações fora do horário (ex.: 08:45 com o salão a abrir às 09:00): a janela alarga para se verem inteiras
  const bk = dias.flatMap(d => M.agendaDay(d).filter(b => M.active(b) && !b.oculta));
  const bIni = bk.length ? Math.floor(Math.min(...bk.map(b => toMin(b.inicio))) / 60) : 24, bFim = bk.length ? Math.ceil(Math.max(...bk.map(M.bEnd)) / 60) : 0;
  return { ini: 0, fim: 24, abre: h0.aberto ? h0.ini / 60 : 24, fecha: h0.aberto ? h0.fim / 60 : 24, vIni: Math.min(vIni, bIni), vFim: Math.min(24, Math.max(vFim, bFim)) };
}
const offHtml = (abre, fecha, px, pad) => (abre > 0 ? `<div class="off" style="top:${pad}px;height:${abre * px}px"></div>` : '') + (fecha < 24 ? `<div class="off" style="top:${fecha * px + pad}px;height:${(24 - fecha) * px}px"></div>` : '');

function topBar(vista, d) {
  const t = todayIso();
  const isNow = vista === 'dia' ? d === t : iso(monday(parse(d))) === iso(monday(today()));
  return `<div class="seg" role="tablist"><button role="tab" class="${vista === 'semana' ? 'on' : ''}" data-v="semana">Semanal</button><button role="tab" class="${vista === 'dia' ? 'on' : ''}" data-v="dia">Diária</button></div>
  <div class="nav-arrows"><button class="btn sm${isNow ? ' hoje-on' : ''}" data-today>Hoje</button><label class="icon-btn bd cal-bt" aria-label="Abrir calendário">${icon('agenda', 20)}<input type="date" class="dnative" data-pick2 value="${d}" aria-label="Escolher dia no calendário"></label>${espBt(vista, d)}${lembBt()}<button class="icon-btn bd" data-prev aria-label="${vista === 'dia' ? 'Dia anterior' : 'Semana anterior'}">${icon('left')}</button><button class="icon-btn bd" data-next aria-label="${vista === 'dia' ? 'Dia seguinte' : 'Semana seguinte'}">${icon('right')}</button></div>`;
}

// lista de espera: na diária conta quem pode nesse dia; na semanal, no dia da caixa (hoje, se for esta semana)
function espBt(vista, d) {
  const n = cabemNoDia(vista === 'dia' ? d : cxDia(d)).length; // só quem cabe mesmo nesse dia
  return `<button class="icon-btn bd esp-bt" data-espera aria-label="Lista de espera${n ? ': ' + n : ''}" title="Lista de espera">${icon('espera', 22)}${n ? `<i class="esp-n">${n}</i>` : ''}</button>`;
}

// lembretes por WhatsApp: a partir das 08:00 mostra quantas clientes de amanhã faltam lembrar
function lembBt() {
  const n = avisoN();
  return `<button class="icon-btn bd esp-bt lemb-bt" data-lemb aria-label="Lembretes de amanhã${n ? ': faltam ' + n : ''}" title="Lembretes por WhatsApp">${icon('bell', 21)}${n ? `<i class="esp-n lemb-n">${n}</i>` : ''}</button>`;
}

function wireTop(el, vista, d) {
  el.querySelector('[data-lemb]').onclick = () => lembretesSheet();
  el.querySelector('[data-espera]').onclick = () => esperaSheet(vista === 'dia' ? d : cxDia(d));
  el.querySelector('[data-v="semana"]').onclick = () => go('agenda/semana/' + d, true);
  el.querySelector('[data-v="dia"]').onclick = () => go('agenda/dia/' + d, true);
  const step = vista === 'dia' ? 1 : 7;
  el.querySelector('[data-prev]').onclick = () => go(`agenda/${vista}/${addIso(d, -step)}`, true);
  el.querySelector('[data-next]').onclick = () => go(`agenda/${vista}/${addIso(d, step)}`, true);
  const tb = el.querySelector('[data-today]'); if (tb) tb.onclick = () => go(`agenda/${vista}/${todayIso()}`, true);
  el.querySelector('[data-new]').onclick = () => newMenu(d);
  const cl = el.querySelector('[data-colar]'); if (cl) cl.onclick = () => colarEm(d);
  const cx = el.querySelector('[data-clipx]'); if (cx) cx.onclick = () => { M.clip.v = null; go(location.hash.slice(2), true); };
  el.querySelector('[data-caixa]').onclick = () => caixaSheet(cxDia(d), () => go(location.hash.slice(2), true));
  el.querySelectorAll('[data-pick],[data-pick2]').forEach(pick => (pick.onchange = () => pick.value && go(`agenda/${vista}/${pick.value}`, true)));
}

// bloqueios que tapam o dia de trabalho todo (ex.: feriados): o nome aparece no topo do dia
const diaTodo = d => { const hr = M.horario(d); return M.dayBlocks(d).filter(k => toMin(k.inicio) <= (hr.aberto ? hr.ini : 0) && toMin(k.fim) >= (hr.aberto ? hr.fim : 24 * 60)); };
// dia da caixa: na semana, hoje se estiver nessa semana, senão o dia escolhido
const cxDia = d => { const t = todayIso(), m = iso(monday(parse(d))); return t >= m && t <= addIso(m, 6) ? t : d; };
// barra de colar: aparece depois de tocares em Copiar numa marcação ou bloqueio
// cor por cima do estado: amarelo = 1ª vez da cliente, azul bebé = ainda com serviço da Zappy (faltas ficam a vermelho)
// p: pessoa do bloco (numa marcação com mãe e filha, só fica a amarelo quem vem pela 1.ª vez)
const corExtra = (b, st, p) => st === 'falta' || st === 'desm' ? '' : M.eNova(b, p) ? ' nova' : M.bZappy(b) ? ' zap' : '';
function clipBar(vista) {
  const c = M.clip.v; if (!c) return '';
  const o = c.o, txt = c.tipo === 'bk' ? M.whoName(o) + ' · ' + M.bServ(o) + ' · ' + o.inicio : 'Bloqueio' + (o.motivo ? ' · ' + o.motivo : '') + ' · ' + o.inicio + '–' + o.fim;
  return `<div class="clipbar"><span><b>Copiado:</b> ${h(txt)}${vista === 'semana' ? '<small>Toca num dia da semana para colar</small>' : ''}</span>${vista === 'dia' ? '<button class="btn sm primary" data-colar>Colar neste dia</button>' : ''}<button class="icon-btn sm" data-clipx aria-label="Deixar de copiar">${icon('x', 16)}</button></div>`;
}
async function colarEm(dia) { const n = await M.colar(dia); if (n) { toast('Colado em ' + dWeek(dia)); go(location.hash.slice(2), true); } }
function newMenu(d, hm) {
  bookingForm({ data: d, inicio: hm });
}

// ---------- Diária ----------
const nAt = L => L.filter(b => !M.isDesm(b)).length; // as desmarcadas veem-se mas não contam
let verOcultas = false; // «N faltas escondidas»: tocar mostra-as por momentos
// Vista do dia: textos de uma marcação: fórmula da ficha (não para um familiar sem ficha) e notas da marcação, sem repetir.
// As observações da ficha não aparecem na agenda (pedido da dona)
function textos(pt) {
  const c = pt.cli, s = x => String(x || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const L = [c && !pt.fam ? c.formula : '', pt.um ? M.notasUteis(pt.b.notas) : ''].filter(x => s(x));
  return L.filter((x, i) => !L.some((y, k) => k !== i && s(y).includes(s(x)) && (s(y) !== s(x) || k < i)));
}
// Ocupam as linhas de que precisam, até ao fundo do bloco. Se faltar espaço, nome e serviço passam para a mesma linha (.junta);
// se mesmo assim não couberem, acabam numa linha inteira com «…».
function linhasNotas(g) {
  const L = [...g.querySelectorAll('.bk:not(.sm)')].map(k => ({ k, is: [...k.querySelectorAll('i')] })).filter(x => x.is.length);
  L.forEach(x => { x.k.classList.remove('junta'); x.is.forEach(i => { i.style.webkitLineClamp = ''; i.hidden = false; }); });
  const R = L.map(({ k, is }) => { // primeiro mede tudo, só depois escreve
    const cs = getComputedStyle(k), lh = parseFloat(getComputedStyle(is[0]).lineHeight) || 13;
    const fundo = k.querySelector('em') ? 14 : 0; // «✓ Pago» no canto de baixo
    const alto = k.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), hb = k.querySelector('b').offsetHeight, hs = k.querySelector('span').offsetHeight;
    const pede = is.map(i => Math.max(1, Math.round(i.offsetHeight / lh))), total = pede.reduce((t, n) => t + n * lh + 1, 0);
    let livre = alto - hb - hs - 1; const junta = total + fundo > livre + 0.5;
    if (junta) livre = alto - Math.max(hb, hs);
    if (total > livre - fundo && livre - fundo >= is.length * (lh + 1)) livre -= fundo;
    const ls = is.map((i, n) => { const cabe = m => Math.floor((livre - m * (lh + 1) - 1 + 0.5) / lh), c = Math.max(0, Math.min(pede[n], Math.max(n ? 0 : Math.min(1, cabe(0)), cabe(is.length - 1 - n)))); if (c) livre -= c * lh + 1; return { i, c, pede: pede[n] }; });
    return { k, junta, ls };
  });
  R.forEach(({ k, junta, ls }) => { k.classList.toggle('junta', junta); ls.forEach(({ i, c, pede }) => { if (!c) i.hidden = true; else if (c < pede) i.style.webkitLineClamp = c; }); });
}
function renderDay(el, d) {
  const { ini, fim, abre, fecha, vIni, vFim } = hours([d]);
  const todas = M.agendaDay(d), esc = todas.filter(b => b.oculta), list = verOcultas ? todas : todas.filter(b => !b.oculta);
  const blocks = M.dayBlocks(d);
  const tips = M.somaTips(M.tipsDe(d)), rec = M.pagasEm(d).reduce((t, b) => t + M.paidValue(b), 0) + tips;
  const notas = db.all('notes').filter(n => n.data === d && !n.feita).length;
  el.innerHTML = `<header class="scr-hd">
    <div class="ttl"><label class="date-pick"><h1>${h(dWeek(d))}</h1><input type="date" data-pick value="${d}" aria-label="Escolher dia"></label>
    <p class="sub">${diaTodo(d).map(k => `<b class="fer">${h(k.motivo || 'Bloqueado')}</b> · `).join('')}${M.horario(d).aberto ? '' : 'Dia fechado · '}${nAt(list)} ${nAt(list) === 1 ? 'marcação' : 'marcações'}${rec ? ' · recebido ' + eur0(rec) + (tips ? ' (' + eur0(tips) + ' de tips)' : '') : ''}${notas ? ` · <a href="#/notas">${notas} ${notas === 1 ? 'nota' : 'notas'}</a>` : ''}${esc.length ? ` · <button class="link" data-ocultas>${verOcultas ? 'tornar a esconder' : esc.length + (esc.length === 1 ? ' escondida' : ' escondidas')}</button>` : ''}</p></div>
    <span class="hd-btns"><button class="btn add cx-btn${fechada(cxDia(d)) ? ' on' : ''}" data-caixa aria-label="Caixa" title="Caixa">${icon('caixa', 24)}</button><button class="btn primary add" data-new aria-label="Nova marcação">${icon('plus', 20)}</button></span></header>
    <div class="ag-bar">${topBar('dia', d)}</div>${clipBar('dia')}
    <div class="legend"><span class="lg marcada">Marcação</span><span class="lg paga">Paga</span><span class="lg pre">Pré</span><span class="lg falta">Falta</span>${list.some(M.isDesm) ? '<span class="lg desm">Desmarcou</span>' : ''}${list.some(x => M.eNova(x)) ? '<span class="lg nova">1ª vez</span>' : ''}${list.some(M.bZappy) ? '<span class="lg zap">Serviço Zappy</span>' : ''}</div>
    <div class="grid-wrap" data-scroll><div class="day-grid" data-grid></div></div>`;
  wireTop(el, 'dia', d);
  const bo = el.querySelector('[data-ocultas]'); if (bo) bo.onclick = () => { verOcultas = !verOcultas; renderDay(el, d); };
  const g = el.querySelector('[data-grid]');
  const PX = fitPx(el.querySelector('[data-scroll]'), 26, vIni, vFim, 22, 80);
  g.style.height = (fim - ini) * PX + 20 + 'px';
  let html = offHtml(abre, fecha, PX, 10);
  for (let hh = ini; hh <= fim; hh++) {
    const y = (hh - ini) * PX + 10;
    html += `<div class="hl" style="top:${y}px"><span>${String(hh % 24).padStart(2, '0')}:00</span></div>`;
    if (hh < fim) html += `<div class="hl half" style="top:${y + PX / 2}px"></div>`;
  }
  const top = hm => (toMin(hm) / 60 - ini) * PX + 10;
  blocks.forEach(k => {
    html += `<div class="blk" style="top:${top(k.inicio)}px;height:${Math.max(18, (toMin(k.fim) - toMin(k.inicio)) / 60 * PX)}px" data-blk="${k.id}"><span>${h(k.motivo || 'Bloqueado')} · ${k.inicio}–${k.fim}</span></div>`;
  });
  M.layout(list.flatMap(M.partes), x => x.ini, x => x.fim).forEach(({ x: pt, col, cols }) => {
    const b = pt.b, c = pt.cli, hi = toHM(pt.ini);
    const ht = Math.max(22, (pt.fim - pt.ini) / 60 * PX - 6); // 6 px de folga: marcações seguidas não ficam coladas
    const st = M.stCls(b), tx = ht >= 34 ? textos(pt) : []; // 34 px: nome e serviço numa linha e o texto noutra
    // marcações curtas (ex.: 30 min) não têm altura para duas linhas: nome, hora e serviço vão numa linha só
    // sobrepostas: ligeiramente umas por cima das outras, em degrau (como na Zappy)
    const off = cols > 1 ? col * 45 / (cols - 1) : 0, wd = cols > 1 && !col ? 88 : 100 - off;
    html += `<button class="bk ${st}${corExtra(b, st, { clientId: (pt.cli || {}).id || b.clientId, famId: pt.fam })}${ht < 40 && !tx.length ? ' curta' : ''}${col ? ' sob' : ''}" data-bk="${b.id}" style="top:${top(hi) + 3}px;height:${ht}px;left:calc(52px + (100% - 56px) * ${off / 100});width:calc((100% - 56px) * ${wd / 100} - 3px);z-index:${2 + col}">
      <b>${M.blDot(c)}${h(pt.nome)}</b><span>${hi} · ${h(pt.serv)}</span>${tx.map(x => `<i>${h(x)}</i>`).join('')}${b.pago ? '<em>✓ Pago</em>' : ''}</button>`;
  });
  if (d === todayIso()) {
    const n = new Date(), m = n.getHours() * 60 + n.getMinutes();
    if (m >= ini * 60 && m <= fim * 60) html += `<div class="now" style="top:${(m / 60 - ini) * PX + 10}px"></div>`;
  }
  g.innerHTML = html;
  linhasNotas(g); if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { if (g.isConnected) linhasNotas(g); });
  g.addEventListener('click', e => {
    const bk = e.target.closest('[data-bk]');
    if (bk) return bookingActions(db.get('bookings', bk.dataset.bk));
    const bl = e.target.closest('[data-blk]');
    if (bl) return blockActions(db.get('blocks', bl.dataset.blk), d);
    const r = g.getBoundingClientRect(), y = e.clientY - r.top - 10;
    const m = Math.floor((ini * 60 + (y / PX) * 60) / 15) * 15;
    if (m < ini * 60 || m >= fim * 60) return;
    if (M.clip.v) return colarEm(d);
    newMenu(d, toHM(Math.max(ini * 60, m)));
  });
  scrollToNow(el, ini, PX, vIni);
}

// Ao abrir mostra sempre a mesma janela (09:00–21:00); o resto do dia vê-se a rolar
function scrollToNow(el, ini, px, vIni) {
  const sc = el.querySelector('[data-scroll]');
  const m = vIni * 60;
  requestAnimationFrame(() => { sc.scrollTop = Math.max(0, (m / 60 - ini) * px - 4); sc.dataset.pronta = '1'; }); // pronta: já foi para o horário
}

// ---------- Semanal ----------
// Os dias ficam presos ao topo da grelha e as horas à esquerda: move-se tudo junto, para os lados e para cima/baixo.
// Ao abrir mostra de terça a sábado no horário de trabalho; segunda e domingo ficam ao lado.
const HW = 30; // largura da coluna das horas
function renderWeek(el, d) {
  const mon = iso(monday(parse(d))), days = [0, 1, 2, 3, 4, 5, 6].map(i => addIso(mon, i));
  const { ini, fim, vIni, vFim } = hours(days);
  const t = todayIso();
  const all = days.map(x => M.agendaDay(x).filter(b => !b.oculta)); // faltas/desmarcações escondidas não aparecem
  const n = all.reduce((s, a) => s + nAt(a), 0);
  const a = parse(days[0]), b = parse(days[6]);
  const tit = a.getMonth() === b.getMonth() ? `${a.getDate()} a ${b.getDate()} ${MS[b.getMonth()]}` : `${dShort(days[0])} a ${dShort(days[6])}`;
  el.innerHTML = `<header class="scr-hd">
    <div class="ttl"><label class="date-pick"><h1>${tit}</h1><input type="date" data-pick value="${d}" aria-label="Escolher semana"></label><p class="sub">${n} ${n === 1 ? 'marcação' : 'marcações'}</p></div>
    <span class="hd-btns"><button class="btn add cx-btn${fechada(cxDia(d)) ? ' on' : ''}" data-caixa aria-label="Caixa" title="Caixa">${icon('caixa', 24)}</button><button class="btn primary add" data-new aria-label="Nova marcação">${icon('plus', 20)}</button></span></header>
    <div class="ag-bar">${topBar('semana', d)}</div>${clipBar('semana')}
    <div class="grid-wrap wk" data-scroll><div class="wk-in">
      <div class="wk-head"><div class="wk-corner"></div>${days.map(x => { const dd = parse(x); return `<button class="wk-d${x === t ? ' today' : ''}" data-day="${x}"${diaTodo(x).length ? ` title="${h(diaTodo(x).map(k => k.motivo).join(', '))}"` : ''}><span>${WD[dd.getDay()]}</span><b>${dd.getDate()}</b>${diaTodo(x).length ? `<small class="wk-fer">${/^feriado/i.test(diaTodo(x)[0].motivo || '') ? 'Feriado' : 'Fechado'}</small>` : ''}</button>`; }).join('')}</div>
      <div class="wk-body"><div class="wk-hrs" data-hrs></div><div class="wk-grid" data-grid></div></div>
    </div></div>`;
  wireTop(el, 'semana', d);
  const sc = el.querySelector('[data-scroll]'), head = el.querySelector('.wk-head');
  const colW = Math.max(52, (sc.clientWidth - HW - 2) / (sc.clientWidth > 540 ? 7 : 5)); // meio ecrã do Mac / iPad para cima: os 7 dias cabem
  el.querySelector('.wk-in').style.width = HW + 7 * colW + 'px';
  el.querySelectorAll('.wk-d').forEach(x => (x.style.width = colW + 'px'));
  const PXW = Math.max(20, Math.min(60, (sc.clientHeight - head.offsetHeight - 20) / Math.max(1, vFim - vIni)));
  const H = (fim - ini) * PXW + 12;
  const g = el.querySelector('[data-grid]'), hrs = el.querySelector('[data-hrs]');
  g.style.height = hrs.style.height = H + 'px'; g.style.width = 7 * colW + 'px';
  el.querySelectorAll('[data-day]').forEach(bt => (bt.onclick = () => go('agenda/dia/' + bt.dataset.day)));
  let hh_ = '';
  for (let hh = ini; hh <= fim; hh++) hh_ += `<span style="top:${(hh - ini) * PXW + 6}px">${String(hh % 24).padStart(2, '0')}</span>`;
  hrs.innerHTML = hh_;
  let html = '';
  for (let hh = ini; hh <= fim; hh++) {
    html += `<div class="hl" style="top:${(hh - ini) * PXW + 6}px"></div>`;
    if (hh < fim && PXW >= 36) html += `<div class="hl half wk-half" style="top:${(hh - ini) * PXW + 6 + PXW / 2}px"></div>`;
  }
  const top = hm => (toMin(hm) / 60 - ini) * PXW + 6;
  days.forEach((x, i) => {
    const hx = hours([x]);
    html += `<div class="wk-col${x === t ? ' today' : ''}" style="left:${i * colW}px;width:${colW}px" data-col="${x}">${offHtml(hx.abre, hx.fecha, PXW, 6)}`;
    M.dayBlocks(x).forEach(k => { html += `<div class="blk sm" data-blk="${k.id}" data-blkd="${x}" style="top:${top(k.inicio)}px;height:${(toMin(k.fim) - toMin(k.inicio)) / 60 * PXW}px"></div>`; });
    M.layout(all[i].flatMap(M.partes), x => x.ini, x => x.fim).forEach(({ x: pt, col, cols }) => {
      const b = pt.b, st = M.stCls(b);
      const off = cols > 1 ? col * 45 / (cols - 1) : 0, wd = cols > 1 && !col ? 88 : 100 - off;
      const hw = Math.max(14, (pt.fim - pt.ini) / 60 * PXW - 4); // folga entre marcações seguidas
      // na semana: 1.º e 2.º nome e o serviço (a hora vê-se pela posição), com o texto a passar para a linha seguinte;
      // se não cabem duas linhas fica só o nome. Sobrepostas: em degrau (a de cima a começar mais à direita), não divididas ao meio,
      // para cada uma ter mais largura e a primeira ficar com o nome inteiro à vista
      html += `<button class="bk sm ${st}${corExtra(b, st, { clientId: (pt.cli || {}).id || b.clientId, famId: pt.fam })}${hw < 17 ? ' curta mini' : hw < 26 ? ' curta' : ''}${col ? ' sob' : ''}" data-bk="${b.id}" style="top:${top(toHM(pt.ini)) + 2}px;height:${hw}px;left:calc(${off}% + 1px);width:calc(${wd}% - 2px);z-index:${2 + col}"><b>${M.blDot(pt.cli)}${h(pt.nome.split(' ').slice(0, 2).join(' '))}</b><span>${h(pt.serv)}</span></button>`;
    });
    html += '</div>';
  });
  g.innerHTML = html;
  g.addEventListener('click', e => {
    const bk = e.target.closest('[data-bk]');
    if (bk) return bookingActions(db.get('bookings', bk.dataset.bk));
    const bl = e.target.closest('[data-blk]');
    if (bl) return blockActions(db.get('blocks', bl.dataset.blk), bl.dataset.blkd);
    const col = e.target.closest('[data-col]');
    if (!col) return;
    if (M.clip.v) return colarEm(col.dataset.col);
    const y = e.clientY - col.getBoundingClientRect().top - 6;
    const m = Math.floor((ini * 60 + (y / PXW) * 60) / 30) * 30;
    if (m < ini * 60 || m >= fim * 60) return;
    newMenu(col.dataset.col, toHM(Math.max(ini * 60, m)));
  });
  scrollToNow(el, ini, PXW, vIni);
  requestAnimationFrame(() => { sc.scrollLeft = colW; }); // começa na terça
}
