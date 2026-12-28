// Contabilidade: Fecho do mês, Despesas gerais e Definir meses
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import { h, icon, eur, num, money, sheet, sheetHead, toast, confirmBox, todayIso, dShort, today, addIso, MF, MS, periodOf, periodByYM, periodYM, periodBase, shiftPeriod, enhanceDates } from './util.js';
import { go, back } from './app.js';

const r2 = v => Math.round((v || 0) * 100) / 100;
const DEF_CATS = ['Despesas fixas', 'Despesas afetas à atividade', 'Investimentos'];
const INV = 'Investimentos';
const KEY = { 'Despesas fixas': 'fix', 'Despesas afetas à atividade': 'atv', Investimentos: 'inv' };

// meses contados desde o ano 0 (para somar e subtrair meses facilmente)
const maOf = p => p.y * 12 + p.m;
const maP = ma => periodByYM(Math.floor(ma / 12), ma % 12);
const maTxt = ma => MS[ma % 12] + ' ' + Math.floor(ma / 12);
const curMa = () => maOf(periodOf(today()));

// ---------- Despesas gerais ----------
export const expenses = () => db.all('expenses');
export function cats() {
  const c = DEF_CATS.slice(0, 2).concat(db.settings().despCats || []);
  expenses().forEach(x => { if (!c.includes(x.cat) && x.cat !== INV) c.push(x.cat); });
  return c.concat([INV]);
}
const len = x => (x.t === 'mes' ? 1 : x.b - x.a + 1);
const share = x => r2(x.v / len(x));
// quanto desta despesa cabe ao mês "ma"
export function dIn(x, ma) {
  if (ma < x.a) return 0;
  if (x.t === 'mes') return x.ate != null && ma > x.ate ? 0 : x.v;
  if (!x.r && ma > x.b) return 0;
  return share(x);
}
// pago de facto no mês "ma": no início de cada período
function dPaid(x, ma) {
  if (ma < x.a) return 0;
  if (x.t === 'mes') return x.ate != null && ma > x.ate ? 0 : x.v;
  if (!x.r && ma > x.b) return 0;
  return (ma - x.a) % len(x) === 0 ? x.v : 0;
}
function dDesc(x) {
  if (x.cat === INV) return eur(x.v) + ' · comprado em ' + maTxt(x.a) + ' · ÷ 12 meses, até ' + maTxt(x.b);
  if (x.t === 'mes') return eur(x.v) + ' · mensal desde ' + maTxt(x.a) + (x.ate != null ? ' até ' + maTxt(x.ate) : '');
  const L = len(x);
  return eur(x.v) + ' · ' + maTxt(x.a) + ' a ' + maTxt(x.b) + ' (' + L + (L === 1 ? ' mês' : ' meses') + ')' + (x.r ? ' · repete' : '');
}

let dgMa = null;
export function renderDespesas(el, [ym]) {
  const ma = ym ? maOf(periodYM(ym)) : (dgMa != null ? dgMa : curMa()); dgMa = ma;
  const p = maP(ma), y = p.y, L = expenses();
  const tot = L.reduce((a, x) => a + dIn(x, ma), 0), paid = L.reduce((a, x) => a + dPaid(x, ma), 0);
  const avg = [], cash = [];
  for (let k = 0; k < 12; k++) { const m = y * 12 + k; avg.push(L.reduce((a, x) => a + dIn(x, m), 0)); cash.push(L.reduce((a, x) => a + dPaid(x, m), 0)); }
  const mx = Math.max(1, ...avg, ...cash), ano = avg.reduce((a, v) => a + v, 0);
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>Despesas gerais</h1><p class="sub">Fixas, afetas à atividade e investimentos</p></div><button class="btn primary sm" data-new>+ Despesa</button></header>
    <div class="card hero"><div class="card-hd"><small>Despesas gerais de ${p.nome.toLowerCase()} ${y}</small><span class="nav-arrows"><button class="icon-btn bd sm" data-m="${ma - 1}" aria-label="Mês anterior">${icon('left', 18)}</button><button class="icon-btn bd sm" data-m="${ma + 1}" aria-label="Mês seguinte">${icon('right', 18)}</button></span></div>
      <b class="big">${eur(tot)}</b>
      <small class="muted">É o valor que cabe a este mês, com os pagamentos por período já divididos. Neste mês pagas de facto <b>${eur(paid)}</b>. Em ${y}: <b>${eur(ano)}</b>.</small></div>
    <div class="card"><div class="card-hd"><small><b>${y} · por mês</b></small><small class="lg2"><i class="sw a"></i>valor dividido <i class="sw b"></i>pago de facto</small></div>
      <div class="dbars">${avg.map((v, k) => `<button class="dcol${y * 12 + k === ma ? ' on' : ''}" data-m="${y * 12 + k}" title="${MF[k]}: ${eur(v)} por mês, ${eur(cash[k])} pagos"><span class="pair"><span class="a" style="height:${Math.max(2, Math.round(v / mx * 56))}px"></span><span class="b" style="height:${Math.max(2, Math.round(cash[k] / mx * 56))}px"></span></span><i>${MF[k].charAt(0)}</i></button>`).join('')}</div></div>
    ${cats().map(c => { const it = L.filter(x => x.cat === c).sort((a, b) => a.nome.localeCompare(b.nome, 'pt')), t = it.reduce((a, x) => a + dIn(x, ma), 0);
      return `<div class="card"><div class="ghd">${h(c)}<span>${eur(t)}/mês</span></div>
        ${it.map(x => { const v = dIn(x, ma); return `<button class="li btnli" data-e="${x.id}"><span><b>${h(x.nome)}</b><small>${h(dDesc(x))}</small></span><span>${v ? eur(v) + '/mês' : '—'} ›</span></button>`; }).join('')}
        <button class="link" data-new data-cat="${h(c)}">+ ${it.length ? 'Outra despesa' : 'Adicionar despesa'} em ${h(c)}</button></div>`; }).join('')}
    <button class="btn ghost" data-newcat>+ Nova categoria</button>`;
  el.querySelector('[data-back]').onclick = back;
  el.querySelectorAll('[data-m]').forEach(b => (b.onclick = () => { dgMa = +b.dataset.m; renderDespesas(el, []); }));
  el.querySelectorAll('[data-new]').forEach(b => (b.onclick = () => expForm(null, b.dataset.cat || 'Despesas fixas', ma)));
  el.querySelectorAll('[data-e]').forEach(b => (b.onclick = () => expForm(db.get('expenses', b.dataset.e), null, ma)));
  el.querySelector('[data-newcat]').onclick = () => {
    const pn = sheet(sheetHead('Nova categoria') + `<div class="form"><div class="fld"><label for="dg-cn">Nome da categoria</label><input id="dg-cn" placeholder="Ex.: Formação, Limpeza, Telecomunicações" autofocus></div><button class="btn primary big" data-ok>Criar categoria</button></div>`);
    pn.querySelector('[data-ok]').onclick = async () => {
      const n = pn.querySelector('#dg-cn').value.trim(); if (!n) { toast('Escreve o nome da categoria'); return; }
      if (cats().includes(n)) { toast('Essa categoria já existe'); return; }
      await db.saveSettings({ despCats: (db.settings().despCats || []).concat([n]) }); toast('Categoria criada: ' + n); pn.close();
    };
  };
}
function monthOpts(sel, from, to) { let o = ''; for (let m = from; m <= to; m++) o += `<option value="${m}"${m === sel ? ' selected' : ''}>${MF[m % 12]} ${Math.floor(m / 12)}</option>`; return o; }
function expForm(x0, cat, ma) {
  // uma despesa nova conta, por defeito, desde o primeiro mês que ainda falta fechar
  const a0 = Math.min(ma, maOf(nextToClose()));
  const x = x0 ? Object.assign({}, x0) : { nome: '', cat, v: 0, t: 'mes', a: a0, b: a0 + 11, r: 1 };
  const lo = Math.min(x.a, ma) - 24, hi = Math.max(x.b || x.a, ma) + 24;
  const pn = sheet(sheetHead(x0 ? 'Editar despesa' : 'Nova despesa') + `<div class="form">
    <div class="fld"><label for="e-n">Nome</label><input id="e-n" value="${h(x.nome)}" placeholder="Ex.: Renda da loja, Seguro, Contabilista" ${x0 ? '' : 'autofocus'}></div>
    <div class="row2"><div class="fld"><label for="e-c">Categoria</label><select id="e-c">${cats().map(c => `<option${c === x.cat ? ' selected' : ''}>${h(c)}</option>`).join('')}</select></div>
      <div class="fld"><label for="e-v">Valor (€)</label><input id="e-v" inputmode="decimal" value="${x.v ? money(x.v) : ''}" placeholder="Ex.: 450,00"></div></div>
    <div data-norm>
      <div class="fld"><label>Como pagas</label><div class="seg"><button data-t="mes">Mensal</button><button data-t="per">Por período</button></div></div>
      <div class="row2" data-mes><div class="fld"><label for="e-de0">Desde</label><select id="e-de0">${monthOpts(x.a, lo, hi)}</select></div>
        <div class="fld"><label for="e-ate0">Até</label><select id="e-ate0"><option value=""${x.ate == null ? ' selected' : ''}>Sem fim</option>${monthOpts(x.ate, lo, hi)}</select></div></div>
      ${x0 && x0.t === 'mes' && x0.cat !== INV ? '<button class="btn" data-mudou>Mudou de valor a partir de um mês…</button>' : ''}
      <div data-per><div class="row2"><div class="fld"><label for="e-a">De</label><select id="e-a">${monthOpts(x.a, lo, hi)}</select></div><div class="fld"><label for="e-b">Até</label><select id="e-b">${monthOpts(x.b == null ? x.a + 11 : x.b, lo, hi)}</select></div></div>
        <label class="check"><input type="checkbox" id="e-r"${x.r ? ' checked' : ''}> Repete no período seguinte</label></div>
    </div>
    <div class="fld" data-inv><label for="e-im">Mês da compra</label><select id="e-im">${monthOpts(x.a, lo, hi)}</select><small class="hint">Os investimentos dividem-se por 12 meses.</small></div>
    <p class="hint prev" data-prev></p>
    <button class="btn primary big" data-save>Guardar despesa</button>${x0 ? '<button class="btn danger-ghost" data-del>Apagar despesa</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  let t = x.t;
  const read = () => {
    const c = q('#e-c').value, v = num(q('#e-v').value), n = q('#e-n').value.trim().replace(/\s+/g, ' ');
    if (c === INV) { const im = +q('#e-im').value; return { nome: n, cat: c, v, t: 'per', a: im, b: im + 11, r: 0 }; }
    if (t === 'mes') { const at = q('#e-ate0').value; return Object.assign({ nome: n, cat: c, v, t: 'mes', a: +q('#e-de0').value }, at !== '' ? { ate: +at } : {}); }
    return { nome: n, cat: c, v, t: 'per', a: +q('#e-a').value, b: +q('#e-b').value, r: q('#e-r').checked ? 1 : 0 };
  };
  const upd = () => {
    const inv = q('#e-c').value === INV;
    q('[data-norm]').hidden = inv; q('[data-inv]').hidden = !inv;
    q('[data-mes]').hidden = t !== 'mes'; q('[data-per]').hidden = t !== 'per';
    pn.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    const y = read(), pv = q('[data-prev]');
    if (!y.v) { pv.textContent = 'Escreve o valor para ver quanto conta por mês.'; return; }
    if (inv) { pv.innerHTML = `<b>${eur(r2(y.v / 12))} por mês</b> (${eur(y.v)} ÷ 12), de ${maTxt(y.a)} a ${maTxt(y.b)}.`; return; }
    if (y.t === 'mes') { pv.innerHTML = y.ate != null && y.ate < y.a ? 'O mês "Até" tem de ser depois do mês "Desde".' : `<b>${eur(y.v)} por mês</b> nas despesas gerais, ${y.ate != null ? `de ${maTxt(y.a)} a ${maTxt(y.ate)} (${y.ate - y.a + 1} ${y.ate === y.a ? 'mês' : 'meses'})` : `todos os meses desde ${maTxt(y.a)}`}.`; return; }
    if (y.b < y.a) { pv.textContent = 'O mês "Até" tem de ser depois do mês "De".'; return; }
    const L = y.b - y.a + 1;
    pv.innerHTML = `<b>${eur(r2(y.v / L))} por mês</b> (${eur(y.v)} ÷ ${L} ${L === 1 ? 'mês' : 'meses'}), de ${maTxt(y.a)} a ${maTxt(y.b)}.${y.r ? `<br>Depois repete: ${maTxt(y.b + 1)} a ${maTxt(y.b + L)}, e assim por diante.` : ''}`;
  };
  pn.querySelectorAll('[data-t]').forEach(b => (b.onclick = () => { t = b.dataset.t; upd(); }));
  pn.addEventListener('input', upd); pn.addEventListener('change', upd); upd();
  q('[data-save]').onclick = async () => {
    const y = read();
    if (!y.nome) { toast('Escreve o nome da despesa'); return; }
    if (!y.v) { toast('Escreve o valor'); return; }
    if (y.t === 'per' && y.b < y.a) { toast('O mês "Até" tem de ser depois do mês "De"'); return; }
    if (y.t === 'mes' && y.ate != null && y.ate < y.a) { toast('O mês "Até" tem de ser depois do mês "Desde"'); return; }
    const d = Object.assign(x0 ? { id: x0.id } : {}, y);
    await db.put('expenses', d); toast((x0 ? 'Despesa atualizada: ' : 'Despesa criada: ') + d.nome + ' · ' + eur(share(d)) + ' por mês'); pn.close();
  };
  // mudou de valor: a despesa antiga acaba no mês anterior e nasce uma nova com o valor novo (os meses antigos não mudam)
  const mu = q('[data-mudou]');
  if (mu) mu.onclick = () => {
    const m0 = Math.max(x0.a + 1, curMa());
    const p2 = sheet(sheetHead('Mudou de valor') + `<div class="form"><p class="muted">${h(x0.nome)}: ${eur(x0.v)} por mês desde ${maTxt(x0.a)}. Os meses antes da mudança ficam com o valor antigo.</p>
      <div class="row2"><div class="fld"><label for="mv-v">Valor novo (€)</label><input id="mv-v" inputmode="decimal" placeholder="0,00" autofocus></div>
      <div class="fld"><label for="mv-m">A partir de</label><select id="mv-m">${monthOpts(m0, x0.a + 1, hi)}</select></div></div>
      <button class="btn primary big" data-ok>Guardar</button></div>`);
    p2.querySelector('[data-ok]').onclick = async () => {
      const v = num(p2.querySelector('#mv-v').value), m = +p2.querySelector('#mv-m').value;
      if (!v) { toast('Escreve o valor novo'); return; }
      const fim = x0.ate;
      await db.put('expenses', Object.assign({}, x0, { ate: m - 1 }));
      await db.put('expenses', Object.assign({ nome: x0.nome, cat: x0.cat, v, t: 'mes', a: m }, fim != null && fim >= m ? { ate: fim } : {}));
      toast(x0.nome + ': ' + eur(v) + ' por mês a partir de ' + maTxt(m)); p2.close(); pn.close();
    };
  };
  const dl = q('[data-del]');
  if (dl) dl.onclick = async () => { if (await confirmBox(`Apagar "${x.nome}"? Deixa de contar nas despesas gerais (os meses já fechados não mudam).`, 'Apagar', true)) { await db.del('expenses', x.id); toast('Despesa apagada'); pn.close(); } };
}

// ---------- Fecho do mês ----------
const closings = () => db.all('closings').slice().sort((a, b) => b.ym.localeCompare(a.ym));
function buildFecho(p, keep = {}) {
  const a = keep.a || p.a, b = keep.b || p.b, ma = maOf(p);
  const cat = c => ({ t: c, k: KEY[c] || 'atv', it: expenses().filter(x => x.cat === c && dIn(x, ma) > 0).map(x => [x.nome, dIn(x, ma), x.cat === INV ? eur(x.v) + ' ÷ 12 meses' : x.t === 'mes' ? 'Mensal' : eur(x.v) + ' ÷ ' + len(x) + ' meses']) });
  const cs = cats(), sec = [];
  cs.filter(c => c !== INV).forEach(c => sec.push(cat(c)));
  const comp = S.purchases().filter(c => c.data >= a && c.data <= b), by = {};
  comp.forEach(c => { const n = S.pName(c); by[n] = by[n] || { v: 0, n: 0 }; by[n].v += S.pTotal(c); by[n].n++; });
  const cons = S.consumptions().filter(c => (keep.a || keep.b) && !c.mes ? c.data >= a && c.data <= b : S.mesCons(c) === p.ym).reduce((t, c) => t + S.consValue(c).total, 0);
  sec.push({ t: 'Despesas variáveis', k: 'var', it: Object.entries(by).sort((x, y) => y[1].v - x[1].v).map(([n, x]) => [n, r2(x.v), x.n + (x.n === 1 ? ' compra' : ' compras')]), info: ['Consumos', r2(cons), 'O que gastaste dos produtos. Não soma: já está nas compras'] });
  sec.push(cat(INV));
  sec.forEach(s => (s.v = r2(s.it.reduce((t, x) => t + x[1], 0))));
  const st = M.stats(a, b), last = closings()[0];
  return { id: p.ym, ym: p.ym, nome: p.nome, y: p.y, a, b, fat: keep.fatEd ? keep.fat : r2(st.fat), fatEd: !!keep.fatEd, tips: r2(st.tips), dias: keep.dias != null ? keep.dias : st.dias, ord: keep.ord != null ? keep.ord : (last ? last.ord || 0 : 0), sec };
}
const tots = f => { const d = f.sec.reduce((t, s) => t + s.v, 0), l = f.fat - d; return { desp: r2(d), luc: r2(l), pou: r2(l - (f.ord || 0)), dia: f.dias ? f.fat / f.dias : 0 }; };
// meses que já acabaram, desde janeiro de 2026 (o ano em que a app começou a ser usada)
function mesesPassados() {
  const L = []; let p = periodByYM(2026, 0);
  while (p.b < todayIso() && L.length < 60) { L.push(p); p = shiftPeriod(p, 1); }
  return L;
}
// Despesas variáveis de meses antigos, só com o total do mês (sem faturas nem produtos).
// Ficam como uma compra «Despesas variáveis do mês» no último dia desse mês e entram no Fecho do mês.
const TOT_DESC = 'Despesas variáveis do mês';
const totMes = ym => db.all('purchases').find(c => c.mensal === ym);
function totaisSheet() {
  const L = mesesPassados(), fech = new Set(closings().map(c => c.ym));
  const pn = sheet(sheetHead('Despesas variáveis por mês') + `<div class="form">
    <p class="muted">Para os meses em que não tens as faturas: escreve o total das despesas variáveis (produtos, material…) de cada mês. Entra nas Despesas variáveis do Fecho do mês, sem mexer no stock.</p>
    <div class="card tm-list">${L.map(p => { const c = totMes(p.ym); return `<div class="li tm-row"><span><b>${h(p.nome)} ${p.y}</b><small>${h(p.txt)}${fech.has(p.ym) ? ' · já fechado' : ''}</small></span><span class="tm-in"><input data-ym="${p.ym}" inputmode="decimal" placeholder="0,00" value="${c ? money(S.pTotal(c)) : ''}" aria-label="Total de ${h(p.nome)}"> €</span></div>`; }).join('')}</div>
    <p class="hint">Se um mês já estiver fechado, reabre-o no Fecho do mês e volta a fechá-lo para o total contar lá.</p>
    <button class="btn primary big" data-save>Guardar</button></div>`);
  pn.querySelector('[data-save]').onclick = async () => {
    let n = 0;
    for (const i of pn.querySelectorAll('[data-ym]')) {
      const ym = i.dataset.ym, p = periodYM(ym), v = r2(num(i.value)), c = totMes(ym);
      if (!v) { if (c) { await db.del('purchases', c.id); n++; } continue; }
      if (c && r2(S.pTotal(c)) === v && c.data === p.b) continue;
      await db.put('purchases', Object.assign(c || { criada: Date.now(), mensal: ym }, { data: p.b, desc: TOT_DESC, items: [{ productId: null, nome: TOT_DESC, q: 1, preco: v }] })); n++;
    }
    toast(n ? 'Totais guardados' : 'Nada mudou'); pn.close();
  };
}
// Fechar um mês que ficou para trás (ex.: janeiro a novembro de 2026)
function antigosSheet() {
  const fech = new Set(closings().map(c => c.ym)), L = mesesPassados().filter(p => !fech.has(p.ym)).reverse();
  if (!L.length) { toast('Todos os meses que já acabaram estão fechados'); return; }
  const pn = sheet(sheetHead('Fechar um mês anterior') + `<div class="form"><div class="card">${L.map(p => `<button class="li btnli" data-ym="${p.ym}"><span><b>${h(p.nome)} ${p.y}</b><small>${h(p.txt)}</small></span><span>›</span></button>`).join('')}</div></div>`);
  pn.querySelectorAll('[data-ym]').forEach(b => (b.onclick = () => { pn.close(); feSheet(buildFecho(periodYM(b.dataset.ym)), false); }));
}

function nextToClose() {
  const L = closings(), cur = periodOf(today());
  if (L.length) return shiftPeriod(periodYM(L[0].ym), 1);
  return shiftPeriod(cur, -1); // ainda nenhum fechado: propõe o último mês que já acabou
}
const g = (f, k) => f.sec.filter(s => s.k === k).reduce((t, s) => t + s.v, 0);
export function renderContab(el) {
  const L = closings(), nx = nextToClose(), ended = nx.b < todayIso();
  const line = (l, v, b) => `<div class="fe-l${b ? ' b' : ''}"><span>${l}</span><span>${v}</span></div>`;
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>Fecho do mês</h1><p class="sub">Os meses que já fechaste. Desliza para ver os anteriores.</p></div></header>
    ${ended ? `<button class="fe-go" data-go1>Iniciar fecho do mês<small>${nx.nome} ${nx.y} · ${nx.txt}</small></button>`
      : `<p class="muted fe-n">${nx.nome} fecha a partir de ${dShort(addIso(nx.b, 1))}, quando o mês acabar. <button class="link" data-go1>Fechar já</button></p>`}
    <button class="link fe-ant" data-ant>Fechar um mês anterior</button>
    ${L.length ? `<div class="fe-row" data-row>${L.map(f => { const t = tots(f); return `<button class="fe-st" data-f="${f.id}"><span class="fe-pill">${h(f.nome.toUpperCase())}${f.y !== periodOf(today()).y ? ' ' + f.y : ''}<small>${dShort(f.a)} a ${dShort(f.b)}</small></span>
      <span class="fe-luc"><small>Lucro</small><b class="${t.luc < 0 ? 'red' : ''}">${eur(t.luc)}</b></span>
      ${line('Faturação', eur(f.fat))}${line('Faturação/dia', eur(t.dia) + ' · ' + f.dias + (f.dias === 1 ? ' dia' : ' dias'))}${line('Despesas fixas', eur(g(f, 'fix')))}${line('Afetas à atividade', eur(g(f, 'atv')))}${line('Despesas variáveis', eur(g(f, 'var')))}${line('Investimentos', eur(g(f, 'inv')))}
      ${f.ord ? line('Poupança', eur(t.pou), 1) : ''}${f.nota ? `<span class="fe-nt">${h(f.nota)}</span>` : ''}<span class="fe-more">Ver fecho ›</span></button>`; }).join('')}</div>
      <div class="fe-dots" data-dots>${L.map((f, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : '<p class="muted fe-n">Ainda não fechaste nenhum mês.</p>'}
    <div class="card"><h3>Mais</h3>
      <button class="li btnli" data-go="despesas"><span><b>Despesas gerais</b><small>Renda, seguros, contabilista, investimentos…</small></span><span>›</span></button>
      <button class="li btnli" data-go="relatorios/mes"><span><b>Relatórios</b><small>Faturação do dia, da semana e do mês</small></span><span>›</span></button>
      <button class="li btnli" data-go="compras"><span><b>Compras</b><small>Produtos e material de cada mês</small></span><span>›</span></button>
      <button class="li btnli" data-tot><span><b>Despesas variáveis por mês</b><small>Só o total de cada mês, para os meses sem faturas</small></span><span>›</span></button>
      <button class="li btnli" data-go="meses"><span><b>Definir meses</b><small>Quando abre e fecha cada mês</small></span><span>›</span></button></div>`;
  el.querySelector('[data-back]').onclick = back;
  el.querySelectorAll('[data-go]').forEach(b => (b.onclick = () => go(b.dataset.go)));
  el.querySelectorAll('[data-go1]').forEach(b => (b.onclick = () => feSheet(buildFecho(nx), false)));
  el.querySelector('[data-ant]').onclick = antigosSheet;
  el.querySelector('[data-tot]').onclick = totaisSheet;
  el.querySelectorAll('[data-f]').forEach(b => (b.onclick = () => feSheet(db.get('closings', b.dataset.f), true)));
  const row = el.querySelector('[data-row]');
  if (row) row.onscroll = () => { const i = Math.round(row.scrollLeft / (row.firstElementChild.offsetWidth + 10)); el.querySelectorAll('[data-dots] i').forEach((d, k) => d.classList.toggle('on', k === i)); };
}
function feSheet(F, ro) {
  const open = {}; let desc = false, perEdit = false;
  const pn = sheet('<div data-fe></div>');
  const box = pn.querySelector('[data-fe]');
  const draw = () => {
    const t = tots(F), ended = F.b < todayIso(), st = pn.scrollTop;
    const fld = (id, v, lab, suf) => (ro ? `<span class="v">${v}${suf || ''}</span>` : `<span class="fe-in"><input id="${id}" inputmode="decimal" aria-label="${lab}" value="${v}">${suf || ''}</span>`);
    let hh = sheetHead((ro ? 'Fecho de ' : 'Fechar ') + F.nome + (F.y !== periodOf(today()).y ? ' ' + F.y : ''))
      + `<div class="fe-sec"><div class="fe-h"><span><b>Período a considerar</b><small>${ro ? 'O período usado neste fecho' : 'O teu mês habitual, do Definir meses'}</small></span>${perEdit && !ro ? '' : `<span class="v">${dShort(F.a)} a ${dShort(F.b)}</span>`}</div>
        ${perEdit && !ro ? `<div class="row2"><div class="fld"><label for="fe-a">De</label><input type="date" id="fe-a" value="${F.a}"></div><div class="fld"><label for="fe-b">Até</label><input type="date" id="fe-b" value="${F.b}"></div></div>` : (!ro ? '<button class="link" data-x="per">Alterar período</button>' : '')}
        ${!ro && !ended ? `<p class="warn">O período só acaba a ${dShort(F.b)}. Se fechares já, o que faturares até lá não entra.</p>` : ''}</div>
      <div class="fe-sec"><div class="fe-h"><span><b>Faturação</b><small>${F.fatEd ? 'Alterada por ti' : 'Vem dos Relatórios deste período' + (F.tips ? ' · com ' + eur(F.tips) + ' de tips' : '')}</small></span>${fld('fe-fat', money(F.fat), 'Faturação', ' €')}</div>
        <div class="fe-h sm"><span>Dias trabalhados</span>${fld('fe-dias', F.dias, 'Dias trabalhados')}</div><div class="fe-h sm"><span>Faturação por dia</span><span class="v">${eur(t.dia)}</span></div></div>`;
    F.sec.forEach(s => {
      const op = open[s.t];
      hh += `<div class="fe-sec"><button class="fe-h fe-tg" data-x="tog" data-k="${h(s.t)}" aria-expanded="${op ? 'true' : 'false'}"><span><b>${h(s.t)}</b><small>${s.it.length} ${s.it.length === 1 ? 'despesa' : 'despesas'}</small></span><span class="v">${eur(s.v)} <i class="chev${op ? ' up' : ''}">${icon('down', 16)}</i></span></button>`;
      if (op) {
        if (s.k === 'var' && s.it.length) hh += `<button class="link" data-x="desc">${desc ? 'Fechar descritivo' : 'Abrir descritivo'}</button>`;
        hh += `<div class="fe-it">${s.it.length ? (s.k !== 'var' || desc ? s.it.map(x => `<div class="fe-h sm"><span>${h(x[0])}<small>${h(x[2])}</small></span><span class="v">${eur(x[1])}</span></div>`).join('') : `<div class="fe-h sm"><span>Compras do período<small>${s.it.length} ${s.it.length === 1 ? 'descrição' : 'descrições'}</small></span><span class="v">${eur(s.v)}</span></div>`) : '<p class="muted">Nada neste mês.</p>'}
          ${s.info ? `<div class="fe-h sm info"><span>${s.info[0]}<small>${s.info[2]}</small></span><span class="v">${eur(s.info[1])}</span></div>` : ''}
          ${s.k === 'var' && !ro ? '<div class="fe-add"><input id="fe-an" placeholder="Material de desgaste" aria-label="Nome do material"><input id="fe-av" inputmode="decimal" placeholder="0,00 €" aria-label="Valor"><button class="btn sm" data-x="add">Adicionar</button></div>' : ''}</div>`;
      }
      hh += '</div>';
    });
    hh += `<div class="fe-tot"><div class="fe-h sm"><span>Faturação</span><span class="v">${eur(F.fat)}</span></div><div class="fe-h sm"><span>Total de despesas</span><span class="v">− ${eur(t.desp)}</span></div>
      <div class="fe-h big"><span><b>Lucro</b></span><span class="v${t.luc < 0 ? ' red' : ''}">${eur(t.luc)}</span></div>
      <div class="fe-h sm"><span>Ordenado</span>${fld('fe-ord', money(F.ord || 0), 'Ordenado', ' €')}</div>
      <div class="fe-h"><span><b>Poupança</b><small>Lucro menos ordenado</small></span><span class="v${t.pou < 0 ? ' red' : ''}">${eur(t.pou)}</span></div></div>
      <div class="fe-sec fe-nota"><label for="fe-nota"><b>Nota do mês</b><small>Uma observação sobre os valores deste mês${ro ? ' (guarda sozinha)' : ''}</small></label><textarea id="fe-nota" rows="3" placeholder="Ex.: férias 2 semanas; comprei stock a dobrar para o Natal">${h(F.nota || '')}</textarea></div>`
      + (ro ? '<button class="btn danger-ghost" data-x="reopen">Reabrir este mês</button>' : `<button class="btn primary big" data-x="ok">Fechar ${h(F.nome)}</button>`);
    box.innerHTML = hh; enhanceDates(box); pn.scrollTop = st;
  };
  const rebuild = () => { const nota = F.nota; F = buildFecho(periodYM(F.ym), { a: F.a, b: F.b, fat: F.fat, fatEd: F.fatEd, dias: F.dias, ord: F.ord }); if (nota) F.nota = nota; };
  // a nota escreve-se à vontade; num mês já fechado fica guardada logo
  box.addEventListener('input', e => { if (e.target.id === 'fe-nota') F.nota = e.target.value; });
  box.addEventListener('change', async e => { if (e.target.id !== 'fe-nota' || !ro) return; F.nota = e.target.value.trim(); if (!F.nota) delete F.nota; await db.put('closings', F); toast('Nota guardada'); });
  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-x]'); if (!b) return;
    const k = b.dataset.x;
    if (k === 'tog') { open[b.dataset.k] = !open[b.dataset.k]; draw(); }
    else if (k === 'desc') { desc = !desc; draw(); }
    else if (k === 'per') { perEdit = true; draw(); }
    else if (k === 'add') {
      const n = box.querySelector('#fe-an').value.trim(), v = num(box.querySelector('#fe-av').value);
      if (!n || !v) { toast('Escreve o nome e o valor'); return; }
      const d = F.b < todayIso() ? F.b : todayIso();
      await db.put('purchases', { data: d, desc: n, items: [{ productId: null, nome: n, q: 1, preco: v }], criada: Date.now() });
      rebuild(); open['Despesas variáveis'] = true; desc = true; draw(); toast(n + ' adicionado às compras de ' + F.nome);
    } else if (k === 'ok') {
      await db.put('closings', Object.assign({}, F, { fechadoEm: Date.now() })); pn.close(); toast(F.nome + ' fechado');
    } else if (k === 'reopen') {
      if (await confirmBox(`Reabrir ${F.nome}? O fecho é apagado e podes voltar a fechá-lo com os valores atuais.`, 'Reabrir', true)) { await db.del('closings', F.id); pn.close(); toast(F.nome + ' reaberto'); }
    }
  });
  box.addEventListener('change', e => {
    const id = e.target.id, v = e.target.value;
    if (id === 'fe-fat') { F.fat = num(v); F.fatEd = true; }
    else if (id === 'fe-dias') F.dias = Math.max(0, parseInt(v, 10) || 0);
    else if (id === 'fe-ord') F.ord = num(v);
    else if (id === 'fe-a' || id === 'fe-b') { if (!v) return; F[id === 'fe-a' ? 'a' : 'b'] = v; const st = M.stats(F.a, F.b); if (!F.fatEd) F.fat = r2(st.fat); F.dias = st.dias; rebuild(); }
    else return;
    draw();
  });
  draw();
}

// ---------- Definir meses ----------
export function renderMeses(el, [ano]) {
  const y = +ano || periodOf(today()).y, cur = periodOf(today());
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>Definir meses</h1><p class="sub">Quando abre e fecha cada mês</p></div></header>
    <div class="seg">${[y - 1, y, y + 1].map(x => `<button class="${x === y ? 'on' : ''}" data-y="${x}">${x}</button>`).join('')}</div>
    <div class="card meses">${MF.map((n, m) => { const p = periodByYM(y, m); return `<div class="mes-row${p.ym === cur.ym ? ' cur' : ''}"><span><b>${n}</b>${p.ym === cur.ym ? '<small class="pill">corrente</small>' : ''}${p.alterado ? `<button class="link sm" data-reset="${p.ym}">repor</button>` : ''}</span>
      <input type="date" class="compact" data-ym="${p.ym}" data-k="a" value="${p.a}" aria-label="${n}: de"><span class="muted">a</span><input type="date" class="compact" data-ym="${p.ym}" data-k="b" value="${p.b}" aria-label="${n}: até"></div>`; }).join('')}</div>
    <p class="hint">Estes períodos são os "meses" das Compras, dos Consumos, dos Relatórios e do Fecho do mês. Ao mudar o fim de um mês, o mês seguinte passa a começar no dia a seguir. O dia normal de início muda-se nas <a href="#/definicoes">Definições</a>.</p>`;
  el.querySelector('[data-back]').onclick = back;
  el.querySelectorAll('[data-y]').forEach(b => (b.onclick = () => go('meses/' + b.dataset.y, true)));
  const save = async (mes) => {
    const out = Object.assign({}, db.settings().meses || {});
    Object.entries(mes).forEach(([ym, o]) => { const base = periodBase(+ym.slice(0, 4), +ym.slice(5, 7) - 1); const v = { a: o.a !== base.a ? o.a : undefined, b: o.b !== base.b ? o.b : undefined }; if (v.a || v.b) out[ym] = JSON.parse(JSON.stringify(v)); else delete out[ym]; });
    await db.saveSettings({ meses: out });
  };
  el.querySelectorAll('[data-reset]').forEach(b => (b.onclick = async () => { const o = Object.assign({}, db.settings().meses || {}); delete o[b.dataset.reset]; await db.saveSettings({ meses: o }); toast('Datas repostas'); }));
  el.querySelectorAll('[data-ym]').forEach(inp => (inp.onchange = async () => {
    const ym = inp.dataset.ym, p = periodYM(ym), v = inp.value; if (!v) return;
    const ch = {}; ch[ym] = { a: p.a, b: p.b }; ch[ym][inp.dataset.k] = v;
    if (ch[ym].b < ch[ym].a) { toast('O fim tem de ser depois do início'); renderMeses(el, [y]); return; }
    if (inp.dataset.k === 'b') { const n = shiftPeriod(p, 1); ch[n.ym] = { a: addIso(v, 1), b: n.b }; }
    else { const pr = shiftPeriod(p, -1); ch[pr.ym] = { a: pr.a, b: addIso(v, -1) }; }
    await save(ch); toast(p.nome + ': ' + dShort(ch[ym].a) + ' a ' + dShort(ch[ym].b));
  }));
}
