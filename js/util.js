import { settings } from './db.js';

// ---------- Datas ----------
export const MS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const MF = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
export const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const pad = n => String(n).padStart(2, '0');
export const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
export const todayIso = () => iso(today());
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const addIso = (s, n) => iso(addDays(parse(s), n));
export const monday = d => addDays(d, -((d.getDay() + 6) % 7));
export const dShort = s => { const d = parse(s); return d.getDate() + ' ' + MS[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''); };
export const dWeek = s => { const d = parse(s); return WD[d.getDay()] + ', ' + d.getDate() + ' ' + MS[d.getMonth()]; };
export const dLong = s => { const d = parse(s); return WD[d.getDay()] + ', ' + d.getDate() + ' ' + MS[d.getMonth()] + ' ' + d.getFullYear(); };
export function dRel(s) {
  const t = todayIso();
  if (s === t) return 'hoje';
  if (s === addIso(t, 1)) return 'amanhã';
  if (s === addIso(t, -1)) return 'ontem';
  return dWeek(s).toLowerCase();
}
// Campos de data com aspeto igual aos outros: mostra "Hoje, ter 8 dez" e abre o calendário do telemóvel ao tocar
export function dateTxt(s) {
  if (!s) return '';
  const t = todayIso(), d = parse(s);
  const base = WD[d.getDay()].toLowerCase() + ' ' + d.getDate() + ' ' + MS[d.getMonth()] + (d.getFullYear() !== parse(t).getFullYear() ? ' ' + d.getFullYear() : '');
  if (s === t) return 'Hoje, ' + base;
  if (s === addIso(t, 1)) return 'Amanhã, ' + base;
  if (s === addIso(t, -1)) return 'Ontem, ' + base;
  return base.charAt(0).toUpperCase() + base.slice(1);
}
// Caixas de texto crescem com o que tem escrito (mostra os parágrafos todos, sem cortar)
export function autoGrow(root) {
  root.querySelectorAll('textarea').forEach(t => {
    const fit = () => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 3, 520) + 'px'; };
    if (!t.dataset.grow) { t.dataset.grow = 1; t.addEventListener('input', fit); }
    requestAnimationFrame(fit);
  });
}
export function enhanceDates(root) {
  root.querySelectorAll('input[type=date]:not([data-pick]):not(.dnative)').forEach(inp => {
    const w = document.createElement('span');
    w.className = 'dfield';
    inp.replaceWith(w);
    inp.classList.add('dnative');
    w.innerHTML = `<span class="dtxt"></span>${icon('agenda', 18)}`;
    w.appendChild(inp);
    const txt = w.firstElementChild;
    if (inp.classList.contains('compact')) w.classList.add('compact');
    const upd = () => { txt.textContent = inp.value ? (w.classList.contains('compact') ? dShort(inp.value) : dateTxt(inp.value)) : (inp.dataset.ph || 'Escolher dia'); txt.classList.toggle('ph', !inp.value); };
    inp.addEventListener('input', upd); inp.addEventListener('change', upd);
    inp.addEventListener('click', () => { try { inp.showPicker(); } catch (e) {} });
    upd();
  });
}
export const toMin = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
export const toHM = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
export const durTxt = m => (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) : '') : m + ' min');

// O "mês" do salão: do dia X do mês anterior ao dia X-1 deste (por defeito 26 a 25).
// O mês tem o nome do mês em que acaba.
export function periodOf(d) {
  const ds = iso(d);
  for (let k = -1; k <= 2; k++) { const x = new Date(d.getFullYear(), d.getMonth() + k, 1), p = periodByYM(x.getFullYear(), x.getMonth()); if (ds >= p.a && ds <= p.b) return p; }
  return periodByYM(d.getFullYear(), d.getMonth());
}
// último domingo de um mês do calendário
const lastSunday = (y, m) => { const e = new Date(y, m + 1, 0); return new Date(y, m, e.getDate() - e.getDay()); };
// Datas normais de um mês (sem as alterações do "Definir meses").
// Por defeito o mês fecha no último domingo e o seguinte abre na segunda; em alternativa, num dia fixo.
export function periodBase(y, m) {
  const st = settings();
  if ((st.regraMes || 'domingo') === 'domingo') {
    const b = lastSunday(y, m), a = addDays(lastSunday(y, m - 1), 1);
    return { a: iso(a), b: iso(b) };
  }
  const s = st.diaInicio || 1;
  const a = s === 1 ? new Date(y, m, 1) : new Date(y, m - 1, s);
  const b = s === 1 ? new Date(y, m + 1, 0) : new Date(y, m, s - 1);
  return { a: iso(a), b: iso(b) };
}
export function periodByYM(y, m) {
  const x = new Date(y, m, 1); y = x.getFullYear(); m = x.getMonth();
  const ym = y + '-' + pad(m + 1), o = (settings().meses || {})[ym], base = periodBase(y, m);
  const a = o && o.a ? o.a : base.a, b = o && o.b ? o.b : base.b;
  return { y, m, ym, nome: MF[m], a, b, txt: dShort(a) + ' a ' + dShort(b), alterado: !!(o && (o.a || o.b)) };
}
export const periodYM = ym => periodByYM(+ym.slice(0, 4), +ym.slice(5, 7) - 1);
export const shiftPeriod = (p, n) => { const d = new Date(p.y, p.m + n, 1); return periodByYM(d.getFullYear(), d.getMonth()); };
export const inRange = (s, a, b) => s >= a && s <= b;

// ---------- Dinheiro ----------
export function eur(v, dec = 2) {
  const n = Math.round((v || 0) * 100) / 100;
  const s = Math.abs(n).toFixed(dec).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (n < 0 ? '−' : '') + s + ' €';
}
export const eur0 = v => (Math.round(v) === Math.round(v * 100) / 100 ? eur(v, 0) : eur(v));
// O ponto vale como vírgula: «0.125» = «0,125» e «1.5» = «1,5». Com os dois, o último é o decimal («1.234,50»);
// o mesmo sinal repetido são milhares («1.234.567»).
export function num(s) {
  if (typeof s === 'number') return s;
  let t = String(s || '').replace(/[€\s]/g, '');
  const p = t.lastIndexOf('.'), v_ = t.lastIndexOf(','), dec = p > v_ ? '.' : ',', k = Math.max(p, v_);
  if (k >= 0) t = (p >= 0 && v_ >= 0) || t.indexOf(dec) === k ? t.slice(0, k).replace(/[.,]/g, '') + '.' + t.slice(k + 1) : t.replace(/[.,]/g, '');
  const v = parseFloat(t);
  return isNaN(v) ? 0 : v;
}
export const money = v => (Math.round((v || 0) * 100) / 100).toFixed(2).replace('.', ',');

// ---------- HTML ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ESC[c]);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export function icon(name, size = 22) {
  const P = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', grip: '<circle cx="9" cy="6" r="1.3"/><circle cx="15" cy="6" r="1.3"/><circle cx="9" cy="12" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="9" cy="18" r="1.3"/><circle cx="15" cy="18" r="1.3"/>', wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/>',
    agenda: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    clientes: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="9" r="2.6"/><path d="M16 14c2.3 0 4 1.5 4.5 4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', caixa: '<rect x="2" y="4.5" width="14" height="8.5" rx="1.5"/><circle cx="9" cy="8.75" r="1.8"/><ellipse cx="17" cy="15.2" rx="4.3" ry="1.9"/><path d="M12.7 15.2v2.6c0 1 1.9 1.9 4.3 1.9s4.3-.9 4.3-1.9v-2.6"/><ellipse cx="9.5" cy="18.3" rx="3.6" ry="1.6"/><path d="M5.9 18.3v1.5c0 .9 1.6 1.6 3.6 1.6s3.6-.7 3.6-1.6v-1.5"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>', down: '<path d="M6 9l6 6 6-6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>',
    chat: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"/>',
    phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>',
    chart: '<path d="M4 20h16M7 16v-5M12 16V7M17 16v-8"/>', scissors: '<circle cx="6" cy="7" r="2.6"/><circle cx="6" cy="17" r="2.6"/><path d="M8.2 8.5L20 17M8.2 15.5L20 7"/>',
    box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>', euro: '<path d="M17 6.5A7 7 0 1 0 17 17.5M4 10h9M4 14h9"/>',
    note: '<path d="M6 3.5h9l4 4v13H6z"/><path d="M14.5 3.5V8h4.5M9 12h7M9 16h5"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    espera: '<path d="M3 5h15M3 10h8.5M3 15h5.5"/><circle cx="17" cy="16.5" r="5"/><path d="M17 13.8v2.7l1.8 1.2"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  };
  return `<svg class="ic" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
}

// ---------- Avisos e janelas ----------
let tt;
// anular (opcional): função que desfaz o que se acabou de fazer; aparece um botão «Anular» durante uns segundos
export function toast(msg, anular) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on'); t.classList.toggle('com-bt', !!anular);
  if (anular) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Anular';
    b.onclick = () => { clearTimeout(tt); t.classList.remove('on', 'com-bt'); anular(); };
    t.append(b);
  }
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on', 'com-bt'), anular ? 7000 : 2600);
}

// Janela que sobe de baixo. Devolve o elemento do painel.
// Formulários (com botão principal de guardar) onde já se mexeu: tocar fora, ✕ ou Esc perguntam antes de fechar.
// pn.close() (usado ao guardar) fecha sempre. livre: nunca pergunta.
const MEXE = 'button.chip, .seg:not([role]) button, .sugs button, .res, [data-rm], [data-rmrow], [data-dec], [data-inc], [data-additem], [data-addfam], [data-addpr]';
export function sheet(html, { onClose, wide, livre } = {}) {
  const root = $('#sheets');
  const wrap = document.createElement('div');
  wrap.className = 'sheet';
  wrap.innerHTML = `<div class="sheet-bd"></div><div class="sheet-pn${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  root.appendChild(wrap);
  const pn = wrap.lastElementChild;
  enhanceDates(pn); autoGrow(pn);
  let fechada = false; // a fechar (220 ms): um segundo clique já não conta (repetia o «Guardar»)
  wrap.addEventListener('click', e => { if (fechada) { e.stopPropagation(); e.preventDefault(); } }, true);
  const close = () => { if (fechada || !wrap.isConnected) return; fechada = true; wrap.classList.remove('on'); setTimeout(() => wrap.remove(), 220); onClose && onClose(); };
  pn.close = close;
  let mexido = false, aPerguntar = false;
  const escreveu = e => { if (!e.target.matches('[type=search], #a-p')) mexido = true; }; // as pesquisas não contam
  pn.addEventListener('input', escreveu, true); pn.addEventListener('change', escreveu, true);
  pn.addEventListener('click', e => { if (e.target.closest(MEXE)) mexido = true; }, true);
  const tentar = async () => {
    if (aPerguntar) return;
    if (livre || !mexido || !pn.querySelector('.btn.primary.big')) return close();
    aPerguntar = true;
    const sair = await confirmBox('Tens alterações por guardar. Sair sem guardar?', 'Sair sem guardar', true, 'Continuar aqui');
    aPerguntar = false; if (sair) close();
  };
  wrap.tentar = tentar;
  wrap.firstElementChild.addEventListener('click', tentar);
  pn.addEventListener('click', e => { if (e.target.closest('[data-close]')) tentar(); });
  requestAnimationFrame(() => wrap.classList.add('on'));
  setTimeout(() => { const f = pn.querySelector('[autofocus]'); if (f) f.focus(); }, 260);
  return pn;
}
// iPhone: com o teclado aberto o iOS empurrava a janela para cima e o início ficava fora do ecrã, sem se poder rolar até lá.
// Enquanto o teclado está aberto, as janelas ocupam só a parte visível, acima dele.
if (typeof window !== 'undefined' && window.visualViewport) {
  const vv = window.visualViewport, ajusta = e => {
    const r = document.getElementById('sheets'); if (!r) return;
    const escreve = document.activeElement && document.activeElement.matches('input, textarea, select');
    const kb = escreve && vv.scale < 1.05 && document.documentElement.clientHeight - vv.height > 120, antes = r.classList.contains('kb');
    r.classList.toggle('kb', kb);
    if (!kb) return;
    r.style.setProperty('--vv-t', Math.max(0, vv.offsetTop) + 'px'); r.style.setProperty('--vv-h', vv.height + 'px');
    const a = document.activeElement; // o campo onde se escreve fica à vista ao abrir o teclado
    if ((!antes || e.type === 'resize') && a && r.contains(a)) requestAnimationFrame(() => a.scrollIntoView({ block: 'center' }));
  };
  vv.addEventListener('resize', ajusta); vv.addEventListener('scroll', ajusta);
  // ao fechar o teclado o iOS nem sempre avisa do tamanho final: sem campo ativo, a janela volta logo ao normal
  document.addEventListener('focusout', e => [60, 500].forEach(t => setTimeout(() => ajusta(e), t)));
}
// Esc fecha a janela de cima (as listas de horas e as pesquisas tratam do seu próprio Esc primeiro)
if (typeof document !== 'undefined') document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || document.querySelector('.tpop')) return;
  if (e.target.matches && e.target.matches('[type=search]') && e.target.value) return;
  const w = [...document.querySelectorAll('#sheets > .sheet.on')].pop();
  if (w && w.tentar) { e.preventDefault(); w.tentar(); }
});
// Botão de guardar: enquanto grava não aceita outro clique; se falhar, avisa e a janela fica aberta com tudo escrito
export const NAO_GUARDOU = 'Não ficou guardado. Tenta outra vez; se continuar, fecha e abre a app.';
export function aoGuardar(bt, fn) {
  let corre = false;
  bt.onclick = async () => {
    if (corre) return; corre = true;
    try { await fn(); } catch (e) { console.error(e); toast(NAO_GUARDOU); } finally { corre = false; }
  };
}
export const sheetHead = t => `<div class="sh-hd"><h2>${h(t)}</h2><button class="icon-btn" data-close aria-label="Fechar">${icon('x')}</button></div>`;

export function confirmBox(msg, okTxt = 'Confirmar', danger = false, noTxt = 'Cancelar') {
  return new Promise(res => {
    let done = false;
    const pn = sheet(`<p class="confirm-msg">${h(msg)}</p><div class="row-btns"><button class="btn" data-no>${h(noTxt)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${h(okTxt)}</button></div>`,
      { onClose: () => { if (!done) res(false); } });
    pn.querySelector('[data-no]').onclick = () => pn.close();
    pn.querySelector('[data-ok]').onclick = () => { done = true; res(true); pn.close(); };
  });
}

export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Arrastar para ordenar: carregar na pega (⋮⋮) e mover para cima/baixo. Ao largar chama done(ids pela nova ordem).
export function sortable(box, itemSel, handleSel, done) {
  box.addEventListener('pointerdown', e => {
    const hd = e.target.closest(handleSel); if (!hd || !box.contains(hd)) return;
    const it = hd.closest(itemSel); if (!it || it.parentElement !== box) return;
    e.preventDefault();
    const scr = document.getElementById('screen');
    let y0 = e.clientY, moved = false, timer = null, lastY = e.clientY;
    const sc0 = () => scr.scrollTop; let s0 = sc0();
    it.classList.add('dragging'); hd.setPointerCapture(e.pointerId);
    const pos = () => { it.style.transform = `translateY(${lastY - y0 + (sc0() - s0)}px)`; };
    const step = () => {
      const mid = lastY; // segue o dedo
      const prev = it.previousElementSibling && it.previousElementSibling.matches(itemSel) ? it.previousElementSibling : null;
      const next = it.nextElementSibling && it.nextElementSibling.matches(itemSel) ? it.nextElementSibling : null;
      if (next) { const n = next.getBoundingClientRect(); if (mid > n.top + n.height / 2) { box.insertBefore(next, it); y0 += n.height + (parseFloat(getComputedStyle(next).marginTop) || 0); moved = true; } }
      if (prev) { const p = prev.getBoundingClientRect(); if (mid < p.top + p.height / 2) { box.insertBefore(it, prev); y0 -= p.height + (parseFloat(getComputedStyle(prev).marginTop) || 0); moved = true; } }
      pos();
    };
    const auto = () => { // perto do topo/fundo do ecrã, a página rola sozinha
      const v = scr.getBoundingClientRect(), d = lastY < v.top + 60 ? -8 : lastY > v.bottom - 60 ? 8 : 0;
      if (d) { scr.scrollTop += d; step(); }
      timer = requestAnimationFrame(auto);
    };
    timer = requestAnimationFrame(auto);
    const mv = ev => { lastY = ev.clientY; pos(); step(); };
    const up = () => {
      cancelAnimationFrame(timer); hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
      it.classList.remove('dragging'); it.style.transform = '';
      if (moved) done([...box.children].filter(x => x.matches(itemSel)).map(x => x.dataset.sid));
    };
    hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
  });
}

// ---------- Listas de horas no Mac ----------
// No Mac (rato/trackpad) a lista do sistema abre sempre no topo (00:00). Para listas só de horas («10:30»),
// abre-se uma lista própria já centrada na hora escolhida; setas e Enter também funcionam. No iPhone fica a roda do sistema.
const soHoras = s => s.options.length > 3 && [...s.options].every(o => /^\d{2}:\d{2}$/.test(o.value || o.textContent));
function listaHoras(s) {
  document.querySelectorAll('.tpop').forEach(x => x.remove());
  const r = s.getBoundingClientRect(), pop = document.createElement('div');
  pop.className = 'tpop'; pop.setAttribute('role', 'listbox');
  const alto = Math.min(280, innerHeight - 20), cima = r.bottom + 4 + alto > innerHeight ? Math.max(10, r.top - 4 - alto) : r.bottom + 4;
  pop.style.cssText = `left:${Math.max(8, Math.min(r.left, innerWidth - Math.max(r.width, 110) - 8))}px;top:${cima}px;width:${Math.max(r.width, 110)}px;max-height:${alto}px`;
  const ops = [...s.options];
  pop.innerHTML = ops.map((o, i) => `<button type="button" data-i="${i}" class="${i === s.selectedIndex ? 'on' : ''}">${h(o.textContent)}</button>`).join('');
  document.body.appendChild(pop);
  let cur = Math.max(0, s.selectedIndex);
  const marca = (c = 'center') => { pop.querySelectorAll('button').forEach((b, i) => b.classList.toggle('kb', i === cur)); const b = pop.children[cur]; if (b) pop.scrollTop = b.offsetTop - (c === 'center' ? (pop.clientHeight - b.offsetHeight) / 2 : 0); };
  const fecha = () => { pop.remove(); document.removeEventListener('pointerdown', fora, true); window.removeEventListener('keydown', tec, true); };
  const escolhe = i => { fecha(); if (i !== s.selectedIndex) { s.selectedIndex = i; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); } s.focus(); };
  const fora = e => { if (!pop.contains(e.target)) { fecha(); if (e.target === s) e.preventDefault(); } };
  const tec = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(0, Math.min(ops.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1))); const b = pop.children[cur]; marca(); if (b) b.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); escolhe(cur); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); fecha(); s.focus(); }
  };
  pop.onclick = e => { const b = e.target.closest('[data-i]'); if (b) escolhe(+b.dataset.i); };
  marca();
  window.addEventListener('keydown', tec, true);
  setTimeout(() => document.addEventListener('pointerdown', fora, true));
}
// Mac: rato/trackpad, ou app nativa do Mac (que pode dizer-se «iPad»: Macintosh sem ecrã tátil)
const ehMac = () => matchMedia('(hover: hover) and (pointer: fine)').matches || (/Macintosh/.test(navigator.userAgent) && !navigator.maxTouchPoints);
if (typeof window !== 'undefined' && ehMac()) {
  document.addEventListener('mousedown', e => {
    const s = e.target.closest && e.target.closest('select');
    if (!s || s.disabled || e.button !== 0 || !soHoras(s)) return;
    e.preventDefault(); s.focus(); listaHoras(s);
  }, true);
  document.addEventListener('keydown', e => {
    const s = document.activeElement;
    if (s && s.tagName === 'SELECT' && (e.key === ' ' || e.key === 'Enter') && soHoras(s) && !document.querySelector('.tpop')) { e.preventDefault(); listaHoras(s); }
  });
}

// Tudo o que abre ao tocar fecha (e guarda) quando se toca fora: fora(els, aberto, fechar).
// els = elementos que contam como «dentro»; toques dentro de folhas (#sheets), popups e diálogos não contam.
const FORA = new Set();
export function fora(els, aberto, fechar) {
  const e = { els: [].concat(els).filter(Boolean), aberto, fechar }; FORA.add(e); return e;
}
document.addEventListener('pointerdown', ev => {
  const t = ev.target; if (!(t instanceof Element) || t.closest('#sheets, .tpop, [role=dialog], #toast')) return;
  FORA.forEach(e => {
    if (!e.els.length || !e.els[0].isConnected) { FORA.delete(e); return; }
    if (e.aberto() && !e.els.some(x => x.contains(t))) e.fechar();
  });
}, true);
