// Registo de gastos de uma marcação (Marcação › Calculadora de preços): vai-se juntando produto durante o serviço, grava logo
// na própria marcação e no fim sugere quanto cobrar.
// booking.gasto = { prods: [{ id, t (ms em que se juntou), productId, q, un, c? (custo nessa altura) } | { id, t, man: true, nome, custo }], min? (tempo acertado), meta? (€/h só aqui) }
// Styling: todas as marcações levam um (liso ou curly), por pessoa: gasto.sty = { [pessoa]: { k: id da etapa, nome, c } }. As opções são as etapas
// guardadas com «styling» no nome; sem escolha conta a última dessa cliente. Os produtos vêm da etapa (Precificação › Etapas).
// Sugestão = produtos + salão por hora × horas + valor hora de referência × horas, para cima a 0,50 €.
// Valor hora de referência: precif.metas = { cat: {categoria: €}, sid: {serviço: €} }; o do serviço ganha ao da categoria.
// Não mexe no stock (conta embalagens, não gramas) nem muda o preço sozinho.
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import * as P from './precos.js';
import { h, icon, eur, num, money, norm, sheet, sheetHead, toHM } from './util.js';

const r2 = v => Math.round(v * 100) / 100;
const ml = v => money(v).replace(/,00$/, '');
const custoDe = x => (x.man ? +x.custo || 0 : x.c != null ? +x.c : P.linhaCusto(x));
export const stylings = () => P.kits().filter(k => /styling/.test(norm(k.nome))).map(k => ({ k, id: k.id, nome: /carac|curly/.test(norm(k.nome)) ? 'Styling curly' : k.id === 'kit-styling-liso' ? 'Styling liso' : k.nome }));
const chP = p => (p.clientId || '') + (p.famId ? '|' + p.famId : '');
// styling de cada pessoa: o escolhido, ou (por pagar) o último dela noutra marcação
function stysDe(b) {
  const g = (b.gasto || {}).sty || {}, K = stylings();
  return M.pessoas(b).map(p => { const ch = chP(p); let y = g[ch];
    if (!y && !b.pago && ch) { const u = M.bookings().filter(x => x.id !== b.id && x.data <= b.data && x.gasto && x.gasto.sty && x.gasto.sty[ch]).sort((x, z) => (z.data + z.inicio).localeCompare(x.data + x.inicio))[0]; if (u && K.some(z => z.id === u.gasto.sty[ch].k)) y = { k: u.gasto.sty[ch].k }; }
    const o = y && K.find(z => z.id === y.k);
    return { p, ch, k: y ? y.k : '', nome: o ? o.nome : (y || {}).nome || '', custo: !y ? 0 : o && !b.pago ? P.kitCusto(o.k) : +y.c || 0 }; });
}
export const temGasto = b => !!(b && b.gasto && ((b.gasto.prods || []).length || Object.keys(b.gasto.sty || {}).length));
export function contaGasto(b, B = P.base()) {
  const g = b.gasto || {}, sty = stysDe(b), prod = (g.prods || []).reduce((t, x) => t + custoDe(x), 0) + sty.reduce((t, x) => t + x.custo, 0), semSty = stylings().length > 0 && sty.some(x => !x.k), sem = [], com = []; let t = 0, m = 0;
  for (const i of b.items || []) { const v = P.metaServ(i.serviceId), d = +i.dur || 0; if (v > 0 && d) { t += d; m += v * d; com.push(i.nome); } else sem.push(i.nome); }
  const ref = t ? m / t : 0, meta = +g.meta > 0 ? +g.meta : ref, min = +g.min > 0 ? +g.min : M.bDur(b), salao = min * B.custoMin, ganho = meta * min / 60;
  return { prod, sty, semSty, min, salao, meta, ref, ganho, sem, com, custoH: B.custoMin * 60, sug: meta && min ? P.arred(prod + salao + ganho) : 0 };
}
// linha para a janela da marcação
export const gastoTxt = b => { if (!temGasto(b)) return ''; const r = contaGasto(b); return `Gastos: ${eur(r.prod)}${r.sug ? ` · sugestão: ${eur(r.sug)}` : ''}${r.semSty && !b.pago ? ' · falta o styling' : ''}`; };
// produtos que esses serviços costumam levar (Precificação), com a quantidade do costume
function habituais(b) {
  const R = new Map(), noSty = new Set(stylings().flatMap(z => (z.k.prods || []).map(x => x.productId))); // os do styling já contam na escolha
  for (const i of b.items || []) for (const it of P.itens().filter(x => x.sid && x.sid === i.serviceId)) for (const x of P.plana(it.prods))
    if (x.productId && !noSty.has(x.productId) && !R.has(x.productId) && db.get('products', x.productId)) R.set(x.productId, { productId: x.productId, q: x.q, un: x.un || 'g' });
  return [...R.values()].slice(0, 14);
}
export function abreGastos(bid, aoFechar) {
  let sel = null, det = false; // sel = produto escolhido, à espera de «Juntar»
  const b = () => db.get('bookings', bid);
  const grava = f => { const x = b(); if (!x) return Promise.resolve(); const g = JSON.parse(JSON.stringify(x.gasto || {})); g.prods = g.prods || []; f(g);
    const sy = {}; x.gasto = g; for (const y of stysDe(x)) if (y.k) sy[y.ch] = { k: y.k, nome: y.nome, c: r2(y.custo) }; if (Object.keys(sy).length) g.sty = sy; else delete g.sty;
    if (!g.sty && !g.prods.length && !g.min && !g.meta) delete x.gasto; return db.put('bookings', x); };
  const comCusto = x => { delete x.c; if (!x.man && !P.falta(x)) x.c = r2(P.linhaCusto(x)); return x; };
  const b0 = b(); if (!b0) return;
  const pn = sheet(sheetHead('Calculadora de preços') + `<div class="form gs"><p class="muted">${h(M.whoName(b0))} · ${h(M.bServ(b0))}</p>
    <section data-sty></section>
    <section class="gs-ad"><div data-hab></div>
      <input type="search" data-gq placeholder="Que produto gastaste?" autocomplete="off" aria-label="Procurar produto"><div class="card res-list" data-gr hidden></div>
      <div data-sel hidden></div></section>
    <section data-lst></section><section data-fim></section></div>`, { wide: true, livre: true, onClose: () => { larga(); const p = pronto(); (p ? junta(p) : Promise.resolve()).then(() => aoFechar && aoFechar()); } });
  const q = s => pn.querySelector(s);
  // produto escolhido com quantidade escrita, ainda sem «Juntar»: ao sair também fica (não se perde)
  const pronto = () => { if (!sel) return null; const v = num((q('[data-sq]') || {}).value || ''); if (!(v > 0)) return null; return sel.man ? { man: true, nome: sel.nome, custo: v } : { productId: sel.productId, q: v, un: q('[data-su]').value }; };
  const junta = async p => { sel = null; await grava(g => g.prods.push(comCusto(Object.assign({ id: db.uid(), t: Date.now() }, p)))); };
  const hab = () => { const L = habituais(b() || b0); q('[data-hab]').innerHTML = L.length ? `<small class="muted">Costuma levar:</small><div class="chips gs-ch">${L.map((x, i) => `<button class="chip" data-h="${i}">${h(db.get('products', x.productId).nome)}${+x.q > 0 ? ` <small>${ml(x.q)} ${h(P.UN[x.un] || 'g')}</small>` : ''}</button>`).join('')}</div>` : '';
    q('[data-hab]').onclick = e => { const c = e.target.closest('[data-h]'); if (c) escolhe(Object.assign({}, L[+c.dataset.h])); }; };
  async function escolhe(x) {
    if (!x.man) { const p = db.get('products', x.productId); if (x.un !== 'uso' && !P.tamNum(p)) await P.perguntaTam(p); }
    sel = x; const p = !x.man && db.get('products', x.productId), s = q('[data-sel]');
    q('[data-gq]').value = ''; q('[data-gr]').hidden = true; s.hidden = false;
    s.innerHTML = `<div class="gs-sel"><b>${h(p ? p.nome : x.nome)}</b><div class="gs-ln"><input data-sq inputmode="decimal" value="${+x.q > 0 ? ml(x.q) : ''}" placeholder="0" aria-label="${p ? 'Quantidade' : 'Valor em euros'}">${p ? `<select data-su aria-label="Unidade">${Object.entries(P.UN).map(([k, v]) => `<option value="${k}"${x.un === k ? ' selected' : ''}>${v}</option>`).join('')}</select>` : '<span>€</span>'}
      <button class="btn primary" data-jt>Juntar</button><button class="icon-btn sm" data-ns aria-label="Cancelar">${icon('x', 14)}</button></div><small class="muted" data-sc></small></div>`;
    const cu = () => { const y = pronto(); q('[data-sc]').textContent = y && !y.man ? (P.falta(y) ? 'Falta ' + P.falta(y) + ' do produto' : eur(P.linhaCusto(y))) : ''; };
    const i = q('[data-sq]'), vai = async () => { const y = pronto(); if (!y) { i.focus(); return; } s.hidden = true; s.innerHTML = ''; await junta(y); };
    i.oninput = cu; if (q('[data-su]')) q('[data-su]').onchange = cu; cu();
    i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); vai(); } };
    q('[data-jt]').onclick = vai; q('[data-ns]').onclick = () => { sel = null; s.hidden = true; s.innerHTML = ''; };
    i.focus(); i.select();
  }
  const gq = q('[data-gq]'), gr = q('[data-gr]');
  gq.oninput = () => { const w = norm(gq.value.trim()).split(/\s+/).filter(Boolean); gr.hidden = !w.length;
    const L = w.length ? S.products().filter(p => { const t = norm(p.nome + ' ' + S.catKey(p)); return w.every(x => t.includes(x)); }).slice(0, 20) : [];
    gr.innerHTML = L.map(p => `<button class="li btnli res" data-p="${p.id}"><span>${h(p.nome)}<small>${h(S.catKey(p))}</small></span></button>`).join('') + (w.length ? `<button class="li btnli res res-add" data-man>${icon('plus', 16)} «${h(gq.value.trim())}» fora do stock (escreves o valor)</button>` : ''); };
  gr.onclick = e => { const c = e.target.closest('[data-p]'); if (c) escolhe({ productId: c.dataset.p, q: '', un: P.unDef(db.get('products', c.dataset.p)) }); else if (e.target.closest('[data-man]')) escolhe({ man: true, nome: gq.value.trim() }); };
  const desenha = () => {
    const x = b(); if (!x) { pn.close(); return; }
    const g = x.gasto || {}, L = g.prods || [], r = contaGasto(x), hora = t => { const d = new Date(t); return toHM(d.getHours() * 60 + d.getMinutes()); };
    const K = stylings(), vp = r.sty.length > 1;
    q('[data-sty]').innerHTML = K.length ? `<h3 class="pr-h3">Styling</h3>${r.sty.map((y, i) => `${vp ? `<small class="muted">${h(M.nomeUm(y.p))}</small>` : ''}<div class="chips gs-ch">${K.map(z => `<button class="chip${y.k === z.id ? ' on' : ''}" data-sy="${i}:${z.id}" aria-pressed="${y.k === z.id}">${h(z.nome)} <small>${eur(P.kitCusto(z.k))}</small></button>`).join('')}</div>${K.some(z => z.id === y.k && (z.k.prods || []).some(m => P.falta(m))) ? '<small class="pr-dn">Faltam dados nesta etapa: completa-a em Precificação › Etapas.</small>' : ''}`).join('')}${r.semSty ? '<small class="pr-dn">Escolhe o styling para entrar na conta.</small>' : ''}` : '';
    q('[data-sty]').onclick = e => { const c = e.target.closest('[data-sy]'); if (!c) return; const [i, ...id] = c.dataset.sy.split(':'); const y = r.sty[+i]; grava(z => { z.sty = Object.assign({}, z.sty, { [y.ch]: { k: id.join(':') } }); }); };
    q('[data-lst]').innerHTML = `<h3 class="pr-h3">Já gastaste</h3>${L.length ? `<div class="gs-l">${L.map(y => { const p = !y.man && db.get('products', y.productId), f = !y.man && y.c == null && P.falta(y);
      return `<div class="gs-r" data-i="${y.id}"><span class="gs-t">${hora(y.t)}</span><span class="gs-n">${h(y.man ? y.nome : p ? p.nome : 'Produto apagado')}<small>${f ? `<i class="pr-dn">falta ${h(f)}</i>` : eur(custoDe(y))}</small></span><label><input data-lq inputmode="decimal" value="${ml(y.man ? y.custo : y.q)}" aria-label="${y.man ? 'Valor' : 'Quantidade'}"> ${y.man ? '€' : h(P.UN[y.un] || 'g')}</label><button class="icon-btn sm" data-ld aria-label="Tirar">${icon('x', 14)}</button></div>`; }).join('')}
      ${r.sty.filter(y => y.k).map(y => `<div class="li"><span>${h(y.nome)}${vp ? ` <small class="muted">${h(M.nomeUm(y.p).split(' ')[0])}</small>` : ''}</span><span>${eur(y.custo)}</span></div>`).join('')}
      <div class="li tot"><span>Produtos</span><span>${eur(r.prod)}</span></div></div>` : '<p class="muted">Ainda nada. Junta à medida que gastas: fica logo guardado e podes sair e voltar.</p>'}`;
    q('[data-fim]').innerHTML = `<h3 class="pr-h3">Quanto cobrar</h3><div class="pr-3"><label><small>Tempo</small><span><input data-gm inputmode="numeric" value="${r.min}"> min</span></label>
        <label><small>Valor hora</small><span><input data-gh inputmode="decimal" value="${r.meta ? ml(r2(r.meta)) : ''}" placeholder="0"> €</span></label><div><small>Sugestão</small><b class="gs-s">${r.sug ? eur(r.sug) : '—'}</b></div></div>
      <small class="muted">${!r.meta ? 'Escreve o valor hora só para esta marcação, ou define-o por categoria em Precificação › Definições.' : +g.meta > 0 ? 'Valor hora escrito só para esta marcação.' : r.sem.length ? `Sem valor hora: ${h(r.sem.join(', '))}. Conta com o dos outros serviços.` : r.com.length > 1 ? 'Valor hora: média dos serviços, pelo tempo de cada um.' : ''}</small>
      ${r.meta ? `<details class="pr-det"${det ? ' open' : ''}><summary>Ver a conta</summary><div class="li"><span>Produtos</span><span>${eur(r.prod)}</span></div>
        <div class="li"><span>Despesas do salão <small class="muted">${r.min} min a ${eur(r.custoH)}/h</small></span><span>${eur(r.salao)}</span></div>
        <div class="li"><span>O teu valor hora <small class="muted">${r.min} min a ${eur(r.meta)}/h</small></span><span>${eur(r.ganho)}</span></div>
        <div class="li tot"><span>Sugestão <small class="muted">arredondada a 0,50 €</small></span><span>${eur(r.sug)}</span></div></details>` : ''}
      ${x.pago ? `<p class="muted">Recebeste ${eur(x.pago.total)}.</p>` : `<p class="muted">Está marcado a ${eur(M.bTotal(x))}. A sugestão aparece ao receber; o preço não muda sozinho.</p>`}`;
    const d = q('[data-fim] details'); if (d) d.ontoggle = () => { det = d.open; };
    q('[data-gm]').onchange = e => { const v = Math.round(num(e.target.value)); grava(z => { if (v > 0 && v !== M.bDur(b())) z.min = v; else delete z.min; }); };
    q('[data-gh]').onchange = e => { const v = num(e.target.value); grava(z => { if (v > 0 && Math.abs(v - r.ref) >= 0.005) z.meta = v; else delete z.meta; }); };
    pn.querySelectorAll('[data-i]').forEach(l => { const id = l.dataset.i;
      l.querySelector('[data-lq]').onchange = e => { const v = num(e.target.value); if (!(v > 0)) { desenha(); return; } grava(z => { const y = z.prods.find(k => k.id === id); if (!y) return; if (y.man) y.custo = v; else { y.q = v; comCusto(y); } }); };
      const ld = l.querySelector('[data-ld]'); ld.onmousedown = e => e.preventDefault(); ld.onclick = () => grava(z => { z.prods = z.prods.filter(k => k.id !== id); }); });
  };
  // redesenha depois de cada gravação (também as do outro aparelho), sem tirar o cursor de um campo desta parte
  const larga = db.onChange(() => { if (!pn.isConnected) return; const a = document.activeElement; if (a && a.tagName === 'INPUT' && a.value !== a.defaultValue && (q('[data-lst]').contains(a) || q('[data-fim]').contains(a))) return; desenha(); });
  hab(); desenha();
}
