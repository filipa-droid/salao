// Registo de gastos de uma marcação (Marcação › Calculadora de preços): vai-se juntando produto durante o serviço, grava logo
// na própria marcação e no fim sugere quanto cobrar.
// booking.gasto = { prods: [{ id, t (ms em que se juntou), productId, q, un, c? (custo nessa altura) } | { id, t, man: true, nome, custo }], min? (tempo acertado), meta? (€/h só aqui), f? (já se juntou a sugestão da fórmula) }
// O styling não conta (todas levam, mas o valor é irrisório): os produtos das etapas de styling também não aparecem em «Costuma levar».
// Sugestão = produtos + salão por hora × horas + valor hora de referência × horas, para cima a 0,50 €.
// Valor hora de referência: precif.metas = { cat: {categoria: €}, sid: {serviço: €} }; o do serviço ganha ao da categoria.
// Não mexe no stock (conta embalagens, não gramas) nem muda o preço sozinho.
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import * as P from './precos.js';
import { sugereFormula } from './formula.js';
import { h, icon, eur, num, money, norm, sheet, sheetHead, toHM } from './util.js';

const r2 = v => Math.round(v * 100) / 100;
const ml = v => money(v).replace(/,00$/, '');
const custoDe = x => (x.man ? +x.custo || 0 : x.c != null ? +x.c : P.linhaCusto(x));
export const temGasto = b => !!(b && b.gasto && (b.gasto.prods || []).length);
export function contaGasto(b, B = P.base()) {
  const g = b.gasto || {}, prod = (g.prods || []).reduce((t, x) => t + custoDe(x), 0), sem = [], com = []; let t = 0, m = 0;
  for (const i of b.items || []) { const v = P.metaServ(i.serviceId), d = +i.dur || 0; if (v > 0 && d) { t += d; m += v * d; com.push(i.nome); } else sem.push(i.nome); }
  const ref = t ? m / t : 0, meta = +g.meta > 0 ? +g.meta : ref, min = +g.min > 0 ? +g.min : M.bDur(b), salao = min * B.custoMin, ganho = meta * min / 60;
  return { prod, min, salao, meta, ref, ganho, sem, com, custoH: B.custoMin * 60, sug: meta && min ? P.arred(prod + salao + ganho) : 0 };
}
// linha para a janela da marcação
export const gastoTxt = b => { if (!temGasto(b)) return ''; const r = contaGasto(b); return `Gastos: ${eur(r.prod)}${r.sug ? ` · sugestão: ${eur(r.sug)}` : ''}`; };
// produtos que esses serviços costumam levar (Precificação), com a quantidade do costume
function habituais(b) {
  const R = new Map(), noSty = new Set(P.kits().filter(k => /styling/.test(norm(k.nome))).flatMap(k => (k.prods || []).map(x => x.productId)));
  for (const i of b.items || []) for (const it of P.itens().filter(x => x.sid && x.sid === i.serviceId)) for (const x of P.plana(it.prods))
    if (x.productId && !noSty.has(x.productId) && !R.has(x.productId) && db.get('products', x.productId)) R.set(x.productId, { productId: x.productId, q: x.q, un: x.un || 'g' });
  return [...R.values()].slice(0, 14);
}
// sugestão pela fórmula da ficha: uma por pessoa com serviço de cor. Sem gramas na fórmula, usa as do costume desse serviço (Precificação)
const eCor = i => { const v = db.get('services', i.serviceId); return /balay|colora|correc/.test(norm((v && !v.zappy && v.cat) || '')) || /balay|colora|\bcor\b|raiz|matiz|gloss|esfumad/.test(norm(i.nome || '')); };
function pelaFormula(b) {
  return M.pessoas(b).map(p => {
    const I = (b.items || []).filter(i => { const x = M.pesItem(b, i); return x.clientId === p.clientId && (x.famId || null) === (p.famId || null) && eCor(i); }), c = !p.famId && p.clientId && db.get('clients', p.clientId);
    if (!I.length || !c || !(c.formula || '').trim()) return null;
    const u = { cor: 0, ox: 0, ids: [] };
    for (const i of I) for (const it of P.itens().filter(x => x.sid && x.sid === i.serviceId)) for (const x of it.prods || []) { const pr = x.productId && db.get('products', x.productId), k = pr ? norm(pr.cat || '') : ''; if (!pr || !['g', 'ml', undefined].includes(x.un)) continue; if (/permanente/.test(k)) { u.cor += +x.q || 0; u.ids.push(pr.id); } else if (/oxidante/.test(k)) { u.ox += +x.q || 0; u.ids.push(pr.id); } }
    return { p, txt: c.formula.trim(), L: sugereFormula(c.formula, S.products(), u) };
  }).filter(x => x && x.L.length);
}
export function abreGastos(bid, aoFechar) {
  let sel = null, det = false; // sel = produto escolhido, à espera de «Juntar»
  const b = () => db.get('bookings', bid);
  const grava = f => { const x = b(); if (!x) return Promise.resolve(); const g = JSON.parse(JSON.stringify(x.gasto || {})); g.prods = g.prods || []; f(g);
    delete g.sty; x.gasto = g; // sty: das versões 187 e 188
    if (!g.prods.length && !g.min && !g.meta) delete x.gasto; return db.put('bookings', x); };
  const comCusto = x => { delete x.c; if (!x.man && !P.falta(x)) x.c = r2(P.linhaCusto(x)); return x; };
  const b0 = b(); if (!b0) return;
  const pn = sheet(sheetHead('Calculadora de preços') + `<div class="form gs"><p class="muted">${h(M.whoName(b0))} · ${h(M.bServ(b0))}</p>
    <section data-for hidden></section>
    <section class="gs-ad"><div data-hab></div>
      <input type="search" data-gq placeholder="Que produto gastaste?" autocomplete="off" aria-label="Procurar produto"><div class="card res-list" data-gr hidden></div>
      <div data-sel hidden></div></section>
    <section data-lst></section><section data-fim></section></div>`, { wide: true, livre: true, onClose: () => { larga(); const p = pronto(); (p ? junta(p) : Promise.resolve()).then(() => aoFechar && aoFechar()); } });
  const q = s => pn.querySelector(s);
  // produto escolhido com quantidade escrita, ainda sem «Juntar»: ao sair também fica (não se perde)
  const pronto = () => { if (!sel) return null; const v = num((q('[data-sq]') || {}).value || ''); if (!(v > 0)) return null; return sel.man ? { man: true, nome: sel.nome, custo: v } : { productId: sel.productId, q: v, un: q('[data-su]').value }; };
  const junta = async p => { sel = null; await grava(g => g.prods.push(comCusto(Object.assign({ id: db.uid(), t: Date.now() }, p)))); };
  // fórmula → linhas que se corrigem antes de juntar
  const pf = pelaFormula(b0), nomeP = id => (db.get('products', id) || {}).nome || '';
  const desFor = () => { const s = q('[data-for]'); if (!pf.length) return;
    s.innerHTML = `<h3 class="pr-h3">Pela fórmula</h3>${pf.map((F, a) => `${pf.length > 1 ? `<b>${h(M.nomeUm(F.p))}</b>` : ''}<p class="muted gs-fx">${h(F.txt)}</p><div class="gs-l">${F.L.map((x, i) => `<div class="gs-r" data-fl="${a}:${i}"><span class="gs-n">${x.cands && x.cands.length > 1 ? `<select data-fp aria-label="Produto">${x.cands.map(id => `<option value="${id}"${id === x.productId ? ' selected' : ''}>${h(nomeP(id))}</option>`).join('')}</select>` : h(x.txt || nomeP(x.productId))}<small>${h(x.txt ? (/volumes/.test(x.txt) ? 'escolhe-o na pesquisa' : 'não está no stock: não entra') : [x.cands ? 'a fórmula não diz a marca' : '', x.semOx ? 'a fórmula não diz o oxidante' : x.mist ? `para fazer ${ml(x.mist)}v` : '', x.q === '' ? 'escreve as gramas' : x.est ? 'gramas do costume' : ''].filter(Boolean).join(' · '))}</small></span>${x.txt ? `<span class="muted">${x.q ? x.q + ' g' : ''}</span>` : `<label><input data-fq inputmode="decimal" value="${x.q === '' ? '' : ml(x.q)}" placeholder="0" aria-label="Gramas"> g</label>`}<button class="icon-btn sm" data-fx aria-label="Tirar">${icon('x', 14)}</button></div>`).join('')}</div>`).join('')}
      <button class="btn primary" data-fj>Juntar aos gastos</button>`;
    s.querySelectorAll('[data-fl]').forEach(l => { const [a, i] = l.dataset.fl.split(':').map(Number), x = pf[a].L[i], fq = l.querySelector('[data-fq]'), fp = l.querySelector('[data-fp]');
      if (fq) fq.oninput = () => { x.q = fq.value.trim() === '' ? '' : num(fq.value); }; if (fp) fp.onchange = () => { x.productId = fp.value; };
      l.querySelector('[data-fx]').onclick = () => { pf[a].L.splice(i, 1); if (!pf[a].L.length) pf.splice(a, 1); if (pf.length) desFor(); else s.hidden = true; hab(); }; });
    s.querySelector('[data-fj]').onclick = async e => { const bt = e.currentTarget, L = pf.flatMap(F => F.L).filter(x => x.productId && x.q > 0); if (!L.length) { const v = s.querySelector('[data-fq]'); if (v) v.focus(); return; } bt.disabled = true;
      for (const id of new Set(L.map(x => x.productId))) { const p = db.get('products', id); if (p && !P.tamNum(p)) await P.perguntaTam(p); }
      await grava(g => { g.f = true; for (const x of L) g.prods.push(comCusto({ id: db.uid(), t: Date.now(), productId: x.productId, q: x.q, un: 'g' })); }); bt.disabled = false; }; };
  const hab = () => { const cores = pf.length > 0, L = habituais(b() || b0).filter(x => !cores || !/permanente|oxidante/.test(norm(db.get('products', x.productId).cat || ''))); q('[data-hab]').innerHTML = L.length ? `<small class="muted">Costuma levar:</small><div class="chips gs-ch">${L.map((x, i) => `<button class="chip" data-h="${i}">${h(db.get('products', x.productId).nome)}${+x.q > 0 ? ` <small>${ml(x.q)} ${h(P.UN[x.un] || 'g')}</small>` : ''}</button>`).join('')}</div>` : '';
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
    q('[data-for]').hidden = !pf.length || !!g.f || !!x.pago;
    q('[data-lst]').innerHTML = `<h3 class="pr-h3">Já gastaste</h3>${L.length ? `<div class="gs-l">${L.map(y => { const p = !y.man && db.get('products', y.productId), f = !y.man && y.c == null && P.falta(y);
      return `<div class="gs-r" data-i="${y.id}"><span class="gs-t">${hora(y.t)}</span><span class="gs-n">${h(y.man ? y.nome : p ? p.nome : 'Produto apagado')}<small>${f ? `<i class="pr-dn">falta ${h(f)}</i>` : eur(custoDe(y))}</small></span><label><input data-lq inputmode="decimal" value="${ml(y.man ? y.custo : y.q)}" aria-label="${y.man ? 'Valor' : 'Quantidade'}"> ${y.man ? '€' : h(P.UN[y.un] || 'g')}</label><button class="icon-btn sm" data-ld aria-label="Tirar">${icon('x', 14)}</button></div>`; }).join('')}
      <div class="li tot"><span>Produtos</span><span>${eur(r.prod)}</span></div></div>` : '<p class="muted">Ainda nada. Junta à medida que gastas: fica logo guardado e podes sair e voltar.</p>'}`;
    q('[data-fim]').innerHTML = `<h3 class="pr-h3">Quanto cobrar</h3><div class="pr-3"><label><small>Tempo</small><span><input data-gm inputmode="numeric" value="${r.min}"> min</span></label>
        <label><small>Valor hora</small><span><input data-gh inputmode="decimal" value="${r.meta ? ml(r2(r.meta)) : ''}" placeholder="0"> €</span></label><div><small>Sugestão</small><b class="gs-s">${r.sug ? eur(r.sug) : '—'}</b></div></div>
      <small class="muted">${!r.meta ? 'Escreve o valor hora só para esta marcação, ou define-o por categoria em Precificação › Definições.' : +g.meta > 0 ? 'Valor hora escrito só para esta marcação.' : r.sem.length ? `Sem valor hora: ${h(r.sem.join(', '))}. Conta com o dos outros serviços.` : r.com.length > 1 ? 'Valor hora: média dos serviços, pelo tempo de cada um.' : ''}</small>
      ${r.meta ? `<details class="pr-det"${det ? ' open' : ''}><summary>Ver a conta</summary><div class="li"><span>Produtos</span><span>${eur(r.prod)}</span></div>
        <div class="li"><span>Despesas do salão <small class="muted">${r.min} min a ${eur(r.custoH)}/h</small></span><span>${eur(r.salao)}</span></div>
        <div class="li"><span>O teu valor hora <small class="muted">${r.min} min a ${eur(r.meta)}/h</small></span><span>${eur(r.ganho)}</span></div>
        <div class="li tot"><span>Sugestão <small class="muted">arredondada a 0,50 €</small></span><span>${eur(r.sug)}</span></div></details>` : ''}
      ${x.pago ? `<p class="muted">Recebeste ${eur(x.pago.total)}.</p>` : `<p class="muted">Está marcado a ${eur(M.bTotal(x))}. O preço não muda sozinho: se quiseres cobrar a sugestão, escreve-a ao receber.</p>`}`;
    const d = q('[data-fim] details'); if (d) d.ontoggle = () => { det = d.open; };
    q('[data-gm]').onchange = e => { const v = Math.round(num(e.target.value)); grava(z => { if (v > 0 && v !== M.bDur(b())) z.min = v; else delete z.min; }); };
    q('[data-gh]').onchange = e => { const v = num(e.target.value); grava(z => { if (v > 0 && Math.abs(v - r.ref) >= 0.005) z.meta = v; else delete z.meta; }); };
    pn.querySelectorAll('[data-i]').forEach(l => { const id = l.dataset.i;
      l.querySelector('[data-lq]').onchange = e => { const v = num(e.target.value); if (!(v > 0)) { desenha(); return; } grava(z => { const y = z.prods.find(k => k.id === id); if (!y) return; if (y.man) y.custo = v; else { y.q = v; comCusto(y); } }); };
      const ld = l.querySelector('[data-ld]'); ld.onmousedown = e => e.preventDefault(); ld.onclick = () => grava(z => { z.prods = z.prods.filter(k => k.id !== id); }); });
  };
  // redesenha depois de cada gravação (também as do outro aparelho), sem tirar o cursor de um campo desta parte
  const larga = db.onChange(() => { if (!pn.isConnected) return; const a = document.activeElement; if (a && a.tagName === 'INPUT' && a.value !== a.defaultValue && (q('[data-lst]').contains(a) || q('[data-fim]').contains(a))) return; desenha(); });
  desFor(); hab(); desenha();
}
