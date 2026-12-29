// Gestão de Stock: produtos, compras, consumos (gastos) e gráfico
// O stock não é guardado à parte: é calculado a partir do stock inicial, das compras e dos consumos,
// por ordem de data. O consumo gasta primeiro a compra mais antiga (FIFO).
import { tamConhecido } from './tamanhos.js';
import * as db from './db.js';
import { enhanceDates, h, icon, eur, num, money, sheet, sheetHead, toast, confirmBox, todayIso, dShort, today, parse, norm, MF, MS, periodOf, periodByYM, periodYM, shiftPeriod } from './util.js';
import { go, back } from './app.js';
import { tamNum } from './precos.js';
import { pConta, abertos, conta as contaDest, destSheet, destHtml } from './destinos.js';

const r2 = v => Math.round((v || 0) * 100) / 100;

// ---------- Modelo ----------
// Renovável (por defeito): tem stock base (o confortável para o mês) e mínimo (alerta). Não renovável: gasta-se até ao fim
// e, quando acaba, a app pergunta se fica na lista ou passa a inativo. Os inativos não aparecem nas listas.
export const renov = p => p.renov !== false;
export const inativos = () => db.all('products').filter(p => p.inativo).sort((a, b) => catKey(a).localeCompare(catKey(b)) || ordemNome(a.nome, b.nome));
export const products = () => db.all('products').filter(p => !p.inativo).sort((a, b) => catKey(a).localeCompare(catKey(b)) || ordemNome(a.nome, b.nome));
// Ordem dos produtos dentro da marca: linha (o texto antes do número), depois o número da cor por ordem crescente
// (6 < 6.0 < 6.01 < 6.1 < 6.11 < 6.3 < 7 < 10.5), depois o nome. «250ml» é tamanho, não conta; «20v», «9vol» e «Nº4C» contam.
const corNum = n => { const m = String(n).match(/^(.*?)(?:Nº\s?)?(\d+)(?:[.,](\d+))?(?=\s|$|vol\b|v\b|[A-Z]\b)/); return m ? { linha: m[1].trim(), nivel: +m[2], reflexo: m[3] || '' } : { linha: String(n).trim(), nivel: -1, reflexo: '' }; };
export function ordemNome(a, b) {
  const x = corNum(a), y = corNum(b);
  return x.linha.localeCompare(y.linha, 'pt', { sensitivity: 'base' }) || x.nivel - y.nivel || (x.reflexo < y.reflexo ? -1 : x.reflexo > y.reflexo ? 1 : 0) || a.localeCompare(b, 'pt');
}
export const product = id => db.get('products', id);
export const catKey = p => [p.cat, p.sub].filter(Boolean).join(' · ') || 'Sem categoria';
export const productByName = n => db.all('products').find(p => norm(p.nome) === norm(n)) || null;
export const purchases = () => db.all('purchases').slice().sort((a, b) => b.data.localeCompare(a.data) || (b.criada || 0) - (a.criada || 0));
export const consumptions = () => db.all('consumptions').slice().sort((a, b) => b.data.localeCompare(a.data) || (b.criada || 0) - (a.criada || 0));
export const pTotal = c => r2((c.items || []).reduce((t, i) => t + (+i.q || 0) * (+i.preco || 0), 0));
// Nome de uma compra: a descrição, ou "Produtos" para encomendas do stock, ou os nomes dos artigos
export const pName = c => c.desc || ((c.items || []).some(i => i.productId) ? 'Produtos' : (c.items || []).map(i => i.nome).join(', ') || 'Compra');

let cache = null, cacheVer = -1;
export function ledger() {
  if (cache && cacheVer === db.ver) return cache;
  cacheVer = db.ver;
  const lots = {}, last = {}, cons = {}, hist = {};
  db.all('products').forEach(p => {
    lots[p.id] = []; hist[p.id] = [];
    if (p.ini && +p.ini.q > 0) { const l = { q: +p.ini.q, preco: +p.ini.preco || 0, data: '', src: 'Stock inicial', q0: +p.ini.q }; lots[p.id].push(l); hist[p.id].push(l); }
    if (p.ini && +p.ini.preco) last[p.id] = +p.ini.preco;
  });
  const ev = [];
  db.all('purchases').forEach(c => ev.push({ t: 0, d: c.data, k: c.criada || 0, c }));
  db.all('consumptions').forEach(c => ev.push({ t: 1, d: c.data, k: c.criada || 0, c }));
  ev.sort((a, b) => a.d.localeCompare(b.d) || a.t - b.t || a.k - b.k);
  ev.forEach(({ t, c }) => {
    if (t === 0) (c.items || []).forEach(i => {
      if (!i.productId || !lots[i.productId] || !(+i.q > 0)) return;
      const l = { q: +i.q, preco: +i.preco || 0, data: c.data, src: pName(c), q0: +i.q };
      lots[i.productId].push(l); hist[i.productId].push(l); last[i.productId] = +i.preco || 0;
    });
    else {
      const its = (c.items || []).map(i => {
        let left = +i.q || 0, v = 0;
        const L = lots[i.productId] || [];
        while (left > 0 && L.length) { const l = L[0], u = Math.min(l.q, left); v += u * l.preco; l.q -= u; left -= u; if (l.q <= 0) L.shift(); }
        if (left > 0) v += left * (last[i.productId] || 0); // sem stock suficiente: conta ao último preço
        return { productId: i.productId, q: +i.q || 0, v: r2(v), falta: left > 0 };
      });
      cons[c.id] = { items: its, total: r2(its.reduce((s, x) => s + x.v, 0)) };
    }
  });
  const st = {};
  Object.keys(lots).forEach(id => {
    const q = lots[id].reduce((s, l) => s + l.q, 0), v = lots[id].reduce((s, l) => s + l.q * l.preco, 0);
    st[id] = { q: r2(q), v: r2(v), medio: q ? v / q : (last[id] || 0), last: last[id] || 0, lots: lots[id], hist: hist[id] };
  });
  cache = { st, cons };
  return cache;
}
export const stockOf = id => ledger().st[id] || { q: 0, v: 0, medio: 0, last: 0, lots: [], hist: [] };
export const consValue = c => (ledger().cons[c.id] || { total: 0, items: [] });
// "A uso": unidades abertas. O total (stockOf.q) inclui-as; ao gastar, assume-se que acabou a que estava a uso e abriu-se
// outra do stock, por isso o "a uso" só desce quando o stock fechado já está a zero. O alerta de mínimo conta só o fechado.
export const usoOf = p => Math.max(0, Math.min(+p.uso || 0, stockOf(p.id).q));
export const emStock = p => Math.max(0, Math.round((stockOf(p.id).q - usoOf(p)) * 1000) / 1000);
const usoTxt = p => usoOf(p) ? ` + ${qtxt(usoOf(p))} a uso` : '';
// Baixo em stock: menos unidades fechadas do que o stock mínimo (mínimo 1 → avisa quando chega a 0)
export const isLow = p => renov(p) && emStock(p) < (p.min == null ? 1 : +p.min);
export const precoUn = p => { const s = stockOf(p.id); return s.last || (p.ini && +p.ini.preco) || s.medio || 0; };
export const lowList = () => products().filter(isLow);
// Valor que um consumo vai gastar agora (FIFO), para a pré-visualização no formulário
export function previewFifo(productId, q, skipId) {
  const st = stockOf(productId); let left = q, v = 0;
  for (const l of st.lots) { const u = Math.min(l.q, left); v += u * l.preco; left -= u; if (left <= 0) break; }
  if (left > 0) v += left * st.last;
  return { v: r2(v), falta: left > 0 };
}
// Mês em que um consumo conta: o escolhido em «Mês a considerar» (c.mes = 'AAAA-MM'), senão o mês da data
export const mesCons = c => c.mes || periodOf(parse(c.data)).ym;
// Compras: igual (ex.: a encomenda feita já no mês seguinte para fechar este); só fica gravado se não for o mês da data
export const mesComp = mesCons;
export function monthTotals(p) {
  const comp = purchases().filter(c => mesComp(c) === p.ym);
  const cons = consumptions().filter(c => mesCons(c) === p.ym);
  return { comp, cons, tComp: r2(comp.reduce((t, c) => t + pConta(c), 0)), tCons: r2(cons.reduce((t, c) => t + consValue(c).total, 0)) };
}

// ---------- Partes comuns ----------
const TABS = [['stock', 'Stock'], ['encomendas', 'Encomendas'], ['compras', 'Compras'], ['consumos', 'Consumos']];
export const tabs = on => `<div class="seg" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="${k === on ? 'on' : ''}" data-tab-to="${k}">${l}</button>`).join('')}</div>`;
export function wireCommon(el) {
  const b = el.querySelector('[data-back]'); if (b) b.onclick = back;
  el.querySelectorAll('[data-tab-to]').forEach(x => (x.onclick = () => go(x.dataset.tabTo, true)));
  el.querySelectorAll('[data-addc]').forEach(x => (x.onclick = () => addSheet('compras')));
  el.querySelectorAll('[data-addg]').forEach(x => (x.onclick = () => addSheet('gastos')));
  el.querySelectorAll('[data-impc]').forEach(x => (x.onclick = importarCompra));
  el.querySelectorAll('[data-go]').forEach(x => (x.onclick = () => go(x.dataset.go)));
  el.querySelectorAll('[data-low]').forEach(x => (x.onclick = () => { const o = x.getAttribute('aria-expanded') !== 'true'; x.setAttribute('aria-expanded', o); x.nextElementSibling.hidden = !o; }));
}
function lowBox(cls) {
  const low = lowList();
  if (!low.length) return `<p class="ok-line">${icon('check', 16)} Stock em dia</p>`;
  return `<div class="low ${cls || ''}"><button class="low-hd" data-low aria-expanded="false"><span>Baixo em stock: ${low.length} ${low.length === 1 ? 'produto' : 'produtos'}</span>${icon('down', 18)}</button>
    <div class="low-list" hidden>${low.map(p => `<button class="li btnli" data-go="produto/${p.id}"><span>${h(p.nome)}<small>${h(catKey(p))}</small></span><span class="red">${qtxt(emStock(p))} em stock${usoOf(p) ? `<small>${qtxt(usoOf(p))} a uso</small>` : ''}</span></button>`).join('')}</div></div>`;
}
const qtxt = q => String(r2(q)).replace('.', ',');

// ---------- Stock ----------
let stCat = 'Tudo', stQ = '', stPos = null;
export function renderStock(el) {
  const list = products(), cats = ['Tudo', ...new Set(list.map(p => p.cat || 'Sem categoria'))];
  if (!cats.includes(stCat)) stCat = 'Tudo';
  const tv = list.reduce((t, p) => t + stockOf(p.id).v, 0);
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>${tabs('stock')}
    <header class="scr-hd"><div class="ttl"><h1>Stock</h1><p class="sub">${list.length} ${list.length === 1 ? 'produto' : 'produtos'} · ${eur(tv)} em stock</p></div><div class="hd-btns"><button class="btn sm" data-addg>+ Consumos</button><button class="btn sm" data-addc>+ Compras</button></div></header>
    ${list.length ? `<label class="search">${icon('search', 18)}<input data-q placeholder="Pesquisar produto" value="${h(stQ)}" aria-label="Pesquisar produto"></label>
    <div class="chips scroll-x">${cats.map(c => `<button class="chip${c === stCat ? ' on' : ''}" data-cat="${h(c)}">${h(c)}</button>`).join('')}</div>
    ${lowBox()}
    <div class="card tbl" data-tbl></div>` : `<div class="empty"><p>Ainda não tens produtos no stock.</p><p>Cria os produtos que usas (tintas, oxidantes, tratamentos…) com a quantidade que tens agora. Depois as compras somam e os consumos tiram.</p></div>`}
    <div class="row-btns"><button class="btn big" data-newp>+ Novo produto</button><button class="btn big" data-linha>+ Coloração (vários números)</button></div>
    ${semTam().length ? `<button class="btn big" data-tams>Tamanhos por preencher (${semTam().length})</button>` : ''}
    ${list.length ? '<button class="btn big primary enc-bt" data-enc>Encomendas</button>' : ''}
    <div class="row-btns">${list.length ? '<button class="btn big" data-contar>Contar stock</button>' : ''}<button class="btn big" data-imp>Importar produtos</button></div>
    ${inativos().length ? `<button class="link" data-inat>Produtos inativos (${inativos().length})</button>` : ''}`;
  wireCommon(el);
  el.querySelector('[data-newp]').onclick = () => productForm();
  el.querySelector('[data-linha]').onclick = () => linhaForm();
  el.querySelector('[data-imp]').onclick = importarProdutos;
  const ia = el.querySelector('[data-inat]');
  if (ia) ia.onclick = () => {
    const pn = sheet(sheetHead('Produtos inativos') + `<div class="form"><p class="muted">Não aparecem no Stock nem ao registar consumos. Toca em Reativar para voltarem.</p><div class="card">${inativos().map(p => `<div class="li"><span><b>${h(p.nome)}</b><small>${h(catKey(p))}</small></span><button class="btn sm" data-ra="${p.id}">Reativar</button></div>`).join('')}</div></div>`);
    pn.querySelectorAll('[data-ra]').forEach(b => (b.onclick = async () => { const p = product(b.dataset.ra); delete p.inativo; await db.put('products', p); toast(p.nome + ' voltou à lista'); b.closest('.li').remove(); }));
  };
  const tm = el.querySelector('[data-tams]'); if (tm) tm.onclick = tamanhosSheet;
  const ec = el.querySelector('[data-enc]'); if (ec) ec.onclick = () => go('encomendas');
  const ct = el.querySelector('[data-contar]'); if (ct) ct.onclick = () => contarSheet(products().filter(p => stCat === 'Tudo' || (p.cat || 'Sem categoria') === stCat), stCat === 'Tudo' ? 'Todos os produtos' : stCat);
  const tbl = el.querySelector('[data-tbl]');
  if (!tbl) return;
  const draw = () => {
    const q = norm(stQ), f = list.filter(p => (stCat === 'Tudo' || (p.cat || 'Sem categoria') === stCat) && (!q || norm(p.nome + ' ' + catKey(p)).includes(q)));
    let cur = '', out = '<div class="tr th"><span>Produto</span><span>Un.</span><span>Valor</span></div>';
    f.forEach(p => {
      const k = catKey(p), s = stockOf(p.id);
      if (k !== cur) { cur = k; out += `<div class="ghd">${h(k)}</div>`; }
      out += `<button class="tr" data-p="${p.id}"><span><b>${h(p.nome)}</b><small>${h(p.tam || '')}</small></span><span class="${isLow(p) ? 'red' : ''}">${usoOf(p) ? `<small>+${qtxt(usoOf(p))} a uso</small>` : ''}${qtxt(emStock(p))}</span><span>${eur(s.v)}</span></button>`;
    });
    tbl.innerHTML = f.length ? out : '<p class="muted">Nenhum produto encontrado.</p>';
    tbl.querySelectorAll('[data-p]').forEach(b => (b.onclick = () => { stPos = { id: b.dataset.p, top: document.getElementById('screen').scrollTop }; go('produto/' + b.dataset.p); }));
  };
  draw();
  // ao voltar de um produto, a lista fica onde estava (o ecrã é posto no topo depois de desenhar, por isso espera um frame)
  if (stPos) { const pos = stPos; stPos = null; requestAnimationFrame(() => { const sc = document.getElementById('screen'), r = tbl.querySelector(`[data-p="${pos.id}"]`); sc.scrollTop = pos.top;
    if (r) { const b = r.getBoundingClientRect(), v = sc.getBoundingClientRect(); if (b.top < v.top || b.bottom > v.bottom) r.scrollIntoView({ block: 'center' }); } }); }
  el.querySelector('[data-q]').oninput = e => { stQ = e.target.value; draw(); };
  el.querySelectorAll('[data-cat]').forEach(b => (b.onclick = () => { stCat = b.dataset.cat; el.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('on', x === b)); draw(); }));
}

// ---------- Tamanhos por preencher ----------
// Produtos sem tamanho de embalagem (nem no campo nem no nome): a Precificação precisa dele para o custo por g/ml.
// Nunca se sugere um valor: é a dona que o escreve. Em cada grupo, «Todos iguais» preenche os campos ainda vazios.
const semTam = () => products().filter(p => !tamNum(p));
function tamanhosSheet() {
  const L = semTam(), G = [...new Set(L.map(catKey))];
  const pn = sheet(sheetHead('Tamanhos por preencher') + `<div class="form">
    <p class="muted">Escreve quanto vem em cada embalagem (ex.: 60 ml, 500 g, 1 L). Só o número conta como ml. Os que deixares vazios ficam para depois.${L.some(tamConhecido) ? ' Os que já conheço vêm preenchidos: confirma e guarda.' : ''}</p>
    ${G.map((g, n) => { const P = L.filter(p => catKey(p) === g); return `<div class="card tam-g"><div class="ghd">${h(g)}</div>
      ${P.length > 1 ? `<div class="li tam-r tam-t"><label for="tg-${n}">Todos iguais<small>preenche os vazios deste grupo</small></label><input id="tg-${n}" data-tg="${n}" autocomplete="off" placeholder="—"></div>` : ''}
      ${P.map(p => `<div class="li tam-r"><label for="tp-${p.id}">${h(p.nome)}</label><input id="tp-${p.id}" data-tp="${p.id}" data-g="${n}" autocomplete="off" placeholder="—" value="${h(tamConhecido(p))}"></div>`).join('')}</div>`; }).join('')}
    <button class="btn primary big" data-save>Guardar tamanhos</button></div>`);
  const auto = new Set(); // campos preenchidos por «Todos iguais» (acompanham-no até se mexer neles à mão)
  pn.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.tp) auto.delete(t);
    if (t.dataset.tg) pn.querySelectorAll(`[data-g="${t.dataset.tg}"]`).forEach(i => { if (!i.value.trim() || auto.has(i)) { i.value = t.value; auto.add(i); } });
  });
  pn.querySelector('[data-save]').onclick = async () => {
    const F = [...pn.querySelectorAll('[data-tp]')].filter(i => i.value.trim()).map(i => { const t = i.value.trim(); return { i, tam: /^\d+([.,]\d+)?$/.test(t) ? t + ' ml' : t }; });
    if (!F.length) { toast('Escreve pelo menos um tamanho'); return; }
    const mau = F.find(x => !tamNum({ tam: x.tam })); if (mau) { toast('Não percebi «' + mau.i.value.trim() + '». Escreve, por exemplo, 60 ml'); mau.i.focus(); return; }
    for (const x of F) { const p = product(x.i.dataset.tp); if (p) { p.tam = x.tam; await db.put('products', p); } }
    pn.close(); toast(F.length + (F.length === 1 ? ' tamanho guardado' : ' tamanhos guardados'));
  };
}

export function renderProduto(el, [id]) {
  const p = product(id);
  if (!p) { el.innerHTML = '<button class="back" data-back>‹ Voltar</button><div class="empty"><p>Este produto já não existe.</p></div>'; el.querySelector('[data-back]').onclick = back; return; }
  const s = stockOf(p.id), fifo = s.lots[0];
  const lots = s.hist.slice().reverse();
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>${h(p.nome)}</h1><p class="sub">${h(catKey(p))}${p.tam ? ' · ' + h(p.tam) : ''} · ${qtxt(emStock(p))} em stock${usoTxt(p)} · ${eur(s.v)}</p></div></header>
    ${p.inativo ? `<p class="warn">Produto inativo: não aparece nas listas. <button class="link" data-reat>Reativar</button></p>` : ''}
    ${isLow(p) ? `<p class="warn">Baixo em stock: ${qtxt(emStock(p))} un. fechadas${usoTxt(p)} (mínimo ${p.min == null ? 1 : p.min})</p>` : ''}
    <div class="card prod-ed" data-ed></div>
    <div class="card"><div class="li"><span><b>Valor médio de compra</b><small>Média das ${qtxt(s.q)} un. em stock, ponderada pelo preço de cada compra</small></span><b>${eur(s.medio)}</b></div></div>
    <div class="card"><h3>Entradas</h3>${lots.length ? lots.map(l => `<div class="li"><span>${l.data ? h(dShort(l.data)) + ' ' + parse(l.data).getFullYear() : 'Stock inicial'}<small>${qtxt(l.q0)} un. · ${l.q <= 0 ? 'esgotada' : 'restam ' + qtxt(l.q)}${l === fifo && l.q > 0 && s.lots.length > 1 ? ' · sai primeiro' : ''}${l.data ? ' · ' + h(l.src) : ''}</small></span><span>${eur(l.preco)}</span></div>`).join('') : '<p class="muted">Sem entradas.</p>'}
      <p class="hint">O consumo gasta primeiro a compra mais antiga.</p></div>`;
  el.querySelector('[data-back]').onclick = back;
  productForm(p, { into: el.querySelector('[data-ed]') }); // edição logo à vista, sem abrir folha
  const ra = el.querySelector('[data-reat]'); if (ra) ra.onclick = async () => { delete p.inativo; await db.put('products', p); toast(p.nome + ' voltou à lista de produtos'); };
}

// into: desenha o formulário dentro da página (página do produto), em vez de numa folha.
// A página volta a desenhar-se quando os dados mudam (ex.: sincronização): o que estava a ser escrito fica no rascunho.
let rascunho = null;
export function productForm(p0, { nome, onSave, into, novo } = {}) {
  const p = p0 ? Object.assign({}, p0) : { nome: nome || '', tam: '', cat: '', sub: '', min: 1, ini: { q: 0, preco: 0 }, ...(novo || {}) };
  const all = db.all('products');
  const cats = [...new Set(all.map(x => x.cat).filter(Boolean))], subs = [...new Set(all.map(x => x.sub).filter(Boolean))];
  const html = `<div class="form">
    <div class="fld"><label for="p-n">Nome do produto</label><input id="p-n" value="${h(p.nome)}" placeholder="Ex.: Coloração n7" ${p0 ? '' : 'autofocus'}></div>
    <div class="fld"><label for="p-t">Tamanho</label><input id="p-t" value="${h(p.tam || '')}" placeholder="Ex.: 60 ml"></div>
    <div class="seg" data-rn><button data-r="1">Stock renovável</button><button data-r="0">Stock não renovável</button></div>
    <div class="row2" data-rbox><div class="fld"><label for="p-base">Stock base</label><input id="p-base" inputmode="decimal" value="${p.base ? qtxt(p.base) : ''}" placeholder="Ex.: 4"><small class="hint">o que deves ter para o mês</small></div><div class="fld"><label for="p-min">Stock mínimo</label><input id="p-min" inputmode="numeric" value="${p.min == null ? 1 : p.min}"><small class="hint">alerta quando houver menos do que isto</small></div></div>
    <p class="hint" data-nrbox>Para gastar até ao fim. Quando acabar a última unidade, a app pergunta se fica na lista ou passa a inativo.</p>
    <div class="row2"><div class="fld"><label for="p-c">Categoria</label><input id="p-c" list="p-cats" value="${h(p.cat || '')}" placeholder="Ex.: Coloração"><datalist id="p-cats">${cats.map(c => `<option value="${h(c)}">`).join('')}</datalist></div>
      <div class="fld"><label for="p-s">Subcategoria</label><input id="p-s" list="p-subs" value="${h(p.sub || '')}" placeholder="Ex.: Tintas"><datalist id="p-subs">${subs.map(c => `<option value="${h(c)}">`).join('')}</datalist></div></div>
    <div class="row3"><div class="fld"><label for="p-em">Em stock</label><input id="p-em" inputmode="decimal" value="${p0 ? qtxt(emStock(p0)) : '0'}"><small class="hint">fechadas</small></div><div class="fld"><label for="p-uso">A uso</label><input id="p-uso" inputmode="decimal" value="${p0 ? qtxt(usoOf(p0)) : '0'}"><small class="hint">abertas</small></div><div class="fld"><label for="p-v">Valor por un. (€)</label><input id="p-v" inputmode="decimal" value="${money((p.ini || {}).preco || 0)}"></div></div>
    <button class="btn primary big" data-save>Guardar produto</button>${p0 ? '<button class="btn danger-ghost" data-del>Apagar produto</button>' : ''}</div>`;
  let pn;
  const foco = into && document.activeElement && into.contains(document.activeElement) ? document.activeElement.id : null;
  if (into) { into.innerHTML = html; pn = into; pn.close = () => {}; } else pn = sheet(sheetHead(p0 ? 'Editar produto' : 'Novo produto') + html);
  const q = x => pn.querySelector(x);
  let rv = renov(p);
  if (into) {
    if (rascunho && rascunho.id === p.id) { for (const [k, v] of Object.entries(rascunho.v)) { const i = q('#' + k); if (i) i.value = v; } rv = rascunho.rv; }
    else rascunho = null;
    const guarda = () => { rascunho = { id: p.id, rv, v: Object.fromEntries([...pn.querySelectorAll('input[id]')].map(i => [i.id, i.value])) }; };
    pn.addEventListener('input', guarda); pn.addEventListener('click', e => { if (e.target.closest('[data-r]')) setTimeout(guarda); });
    if (foco && q('#' + foco)) q('#' + foco).focus();
  }
  const rUpd = () => { pn.querySelectorAll('[data-r]').forEach(b => b.classList.toggle('on', (b.dataset.r === '1') === rv)); q('[data-rbox]').hidden = !rv; q('[data-nrbox]').hidden = rv; };
  pn.querySelectorAll('[data-r]').forEach(b => (b.onclick = () => { rv = b.dataset.r === '1'; rUpd(); })); rUpd();
  q('[data-save]').onclick = async () => {
    const n = q('#p-n').value.trim().replace(/\s+/g, ' ');
    if (!n) { toast('Escreve o nome do produto'); return; }
    const dup = productByName(n); if (dup && dup.id !== p.id) { toast(n + ' já existe no Stock'); return; }
    const t = q('#p-t').value.trim();
    Object.assign(p, { nome: n, tam: t && !/\D/.test(t) ? t + ' ml' : t, cat: q('#p-c').value.trim(), sub: q('#p-s').value.trim(), min: Math.max(0, num(q('#p-min').value)) });
    // Em stock / a uso: acerta o stock inicial pela diferença (como na contagem), sem mexer nas compras e consumos
    const fech = Math.max(0, num(q('#p-em').value)), uso = Math.max(0, num(q('#p-uso').value));
    const agora = p0 ? stockOf(p0.id).q : 0;
    p.ini = Object.assign({ q: 0, preco: 0 }, p.ini, { preco: num(q('#p-v').value) });
    const falta = acertaIni(p, fech + uso - agora);
    if (uso > 0) p.uso = uso; else delete p.uso;
    if (rv) { delete p.renov; const bs = num(q('#p-base').value); if (bs > 0) p.base = bs; else delete p.base; } else p.renov = false;
    if (!p0) p.criada = Date.now();
    if (into) rascunho = null;
    const saved = await db.put('products', p); await gastoAcerto(saved, falta); toast('Produto guardado'); pn.close(); onSave && onSave(saved);
    if (into) { if (history.length > 1 && sessionStorage.getItem('nav')) back(); else go('stock', true); } // na página do produto: volta logo à lista
  };
  const d = q('[data-del]');
  if (d) d.onclick = async () => {
    const used = db.all('purchases').some(c => (c.items || []).some(i => i.productId === p.id)) || db.all('consumptions').some(c => (c.items || []).some(i => i.productId === p.id));
    if (!(await confirmBox(`Apagar ${p.nome}?${used ? ' As compras e consumos já registados mantêm o valor, mas deixam de contar no stock.' : ''}`, 'Apagar', true))) return;
    await db.del('products', p.id); toast('Produto apagado'); pn.close(); go('stock', true);
  };
}

// Fim de stock de um produto não renovável: manter na lista ou passar a inativo
export async function fimDeStock(ids) {
  for (const id of [...new Set(ids)]) {
    const p = product(id); if (!p || renov(p) || p.inativo || stockOf(id).q > 0) continue;
    const r = await new Promise(res => {
      let done = false;
      const pn = sheet(`<p class="confirm-msg"><b>Fim de stock de ${h(p.nome)}</b><br>Gastaste a última unidade. Manter na lista de produtos ou passar a inativos?</p><div class="row-btns"><button class="btn" data-m>Manter na lista</button><button class="btn primary" data-i>Passar a inativos</button></div>`, { onClose: () => { if (!done) res(false); } });
      pn.querySelector('[data-m]').onclick = () => { done = true; res(false); pn.close(); };
      pn.querySelector('[data-i]').onclick = () => { done = true; res(true); pn.close(); };
    });
    if (r) { p.inativo = true; await db.put('products', p); toast(p.nome + ' passou a inativo'); }
  }
}

// ---------- Coloração com vários números ----------
// Cria de uma vez um produto por cada número (cor): «Nome 6.1», «Nome 7.0»… com o mesmo preço, mínimo e categoria.
export const lerNumeros = t => { const s = String(t || '').trim(); if (!s) return []; const parts = /[,;\n]/.test(s) ? s.split(/[,;\n]+/) : s.split(/\s+/); return [...new Set(parts.map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean))]; };
export function linhaForm() {
  const all = db.all('products'), cats = [...new Set(all.map(x => x.cat).filter(Boolean))], subs = [...new Set(all.map(x => x.sub).filter(Boolean))];
  const pn = sheet(sheetHead('Coloração com vários números') + `<div class="form">
    <div class="fld"><label for="l-n">Nome da coloração</label><input id="l-n" placeholder="Ex.: Majirel" autofocus></div>
    <div class="fld"><label for="l-nums">Números (cores)</label><textarea id="l-nums" rows="4" placeholder="Ex.: 4.0, 5.0, 6.1, 7.3, 8.34"></textarea><p class="hint">Separa por vírgulas ou um por linha.</p></div>
    <div class="row2"><div class="fld"><label for="l-v">Valor da última compra (€ / un.)</label><input id="l-v" inputmode="decimal" placeholder="0,00"></div><div class="fld"><label for="l-min">Stock mínimo</label><input id="l-min" inputmode="decimal" value="1"></div></div>
    <div class="row2"><div class="fld"><label for="l-c">Categoria</label><input id="l-c" list="l-cats" placeholder="Ex.: Coloração"><datalist id="l-cats">${cats.map(c => `<option value="${h(c)}">`).join('')}</datalist></div>
      <div class="fld"><label for="l-s">Subcategoria <small>(opcional)</small></label><input id="l-s" list="l-subs" placeholder="Ex.: Tintas"><datalist id="l-subs">${subs.map(c => `<option value="${h(c)}">`).join('')}</datalist></div></div>
    <div class="fld"><label for="l-t">Tamanho <small>(opcional)</small></label><input id="l-t" placeholder="Ex.: 60 ml"></div>
    <p class="hint prev" data-prev>Escreve o nome e os números.</p>
    <button class="btn primary big" data-save>Criar produtos</button></div>`);
  const q = x => pn.querySelector(x);
  const lista = () => { const n = q('#l-n').value.trim().replace(/\s+/g, ' '); return n ? lerNumeros(q('#l-nums').value).map(x => n + ' ' + x) : []; };
  const upd = () => { const L = lista(), ja = L.filter(productByName); q('[data-prev]').textContent = L.length ? `Vai criar ${L.length - ja.length} ${L.length - ja.length === 1 ? 'produto' : 'produtos'}: ${L.filter(x => !productByName(x)).join(', ')}${ja.length ? '. Já existem (ficam como estão): ' + ja.join(', ') : ''}` : 'Escreve o nome e os números.'; };
  pn.addEventListener('input', upd);
  q('[data-save]').onclick = async () => {
    const L = lista().filter(x => !productByName(x));
    if (!q('#l-n').value.trim()) { toast('Escreve o nome da coloração'); return; }
    if (!L.length) { toast('Escreve os números (ou já existem todos)'); return; }
    const preco = num(q('#l-v').value), min = Math.max(0, num(q('#l-min').value)), t = q('#l-t').value.trim();
    const base = { tam: t && !/\D/.test(t) ? t + ' ml' : t, cat: q('#l-c').value.trim(), sub: q('#l-s').value.trim(), min };
    const novos = [];
    for (const nome of L) novos.push(await db.put('products', Object.assign({ nome, ini: { q: 0, preco }, criada: Date.now() }, base)));
    pn.close(); toast(novos.length + ' produtos criados');
    contarSheet(novos, q('#l-n').value.trim());
  };
}
// Importar produtos de um ficheiro (.json) preparado à parte: acrescenta os novos e atualiza as informações dos que já existem (nunca apaga nem mexe nas quantidades)
const IMP_KEYS = ['cat', 'sub', 'tam', 'min', 'base', 'renov', 'preco', 'novoNome'];
function patchProduto(p, x) {
  const n = { ...p }, val = v => (v == null || v === '' ? null : v);
  if ('cat' in x) n.cat = x.cat || '';
  if ('sub' in x) n.sub = x.sub || '';
  if ('tam' in x) n.tam = x.tam || '';
  if ('min' in x) n.min = x.min == null ? 1 : +x.min;
  if ('base' in x) { if (val(x.base) && +x.base > 0) n.base = +x.base; else delete n.base; }
  if ('renov' in x) { if (x.renov === false) n.renov = false; else delete n.renov; }
  if ('preco' in x && x.preco != null) n.ini = { ...(p.ini || { q: 0 }), preco: +x.preco || 0 };
  if (x.novoNome && String(x.novoNome).trim()) n.nome = String(x.novoNome).trim();
  const muda = ['nome', 'cat', 'sub', 'tam', 'min', 'base', 'renov'].some(k => (p[k] ?? null) !== (n[k] ?? null)) || ((p.ini && p.ini.preco) || 0) !== ((n.ini && n.ini.preco) || 0);
  return muda ? n : null;
}
// quantidades no ficheiro: q = unidades que tens (fechadas + abertas), uso = abertas.
// Só se aplicam a produtos novos ou a produtos ainda sem compras nem consumos (senão a contagem mexia no histórico).
const temMov = id => db.all('purchases').some(c => (c.items || []).some(i => i.productId === id)) || db.all('consumptions').some(c => (c.items || []).some(i => i.productId === id));
const temQ = x => x.q != null && x.q !== '' && !isNaN(+x.q);
function patchQtd(p, x) {
  if (!temQ(x) || temMov(p.id)) return null;
  const q = Math.max(0, +x.q), uso = Math.max(0, Math.min(q, +x.uso || 0));
  if (((p.ini && +p.ini.q) || 0) === q && (+p.uso || 0) === uso) return null;
  const n = { ...p, ini: { ...(p.ini || { preco: 0 }), q } };
  if (uso) n.uso = uso; else delete n.uso;
  return n;
}
// O campo tem de estar na página: solto, o WebKit das apps nativas deita-o fora com a janela de escolher aberta e o ficheiro não chega
function campoFicheiro() {
  document.querySelectorAll('body > input[data-ficheiro]').forEach(x => x.remove());
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json'; inp.hidden = true; inp.dataset.ficheiro = '';
  document.body.append(inp); return inp;
}
export function importarProdutos() {
  const inp = campoFicheiro();
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    let d; try { d = JSON.parse(await f.text()); } catch (e) { toast('Este ficheiro não é uma lista de produtos'); return; }
    const L = Array.isArray(d) ? d : d && d.produtos;
    if (!Array.isArray(L) || !L.length || d.app === 'salao') { toast('Este ficheiro não é uma lista de produtos'); return; }
    const vistos = new Set(), novos = [], muda = []; let qtds = 0, semQ = 0;
    for (const x of L) {
      if (!x || !x.nome) continue;
      const nome = String(x.nome).trim(), k = norm(nome); if (vistos.has(k)) continue; vistos.add(k);
      const p = productByName(nome);
      if (!p) { novos.push(x); continue; }
      if (!IMP_KEYS.some(c => c in x) && !temQ(x)) continue;
      let n = IMP_KEYS.some(c => c in x) ? patchProduto(p, x) : null;
      if (n && n.nome !== p.nome) { const dup = productByName(n.nome); if (dup && dup.id !== p.id) continue; }
      const nq = patchQtd(n || p, x); if (nq) { n = nq; qtds++; } else if (temQ(x) && temMov(p.id)) semQ++;
      if (n) muda.push(n);
    }
    const iguais = vistos.size - novos.length - muda.length;
    if (!novos.length && !muda.length) { toast('Todos estes produtos já estão no Stock com estas informações'); return; }
    const pl = (n, a, b) => n + ' ' + (n === 1 ? a : b);
    const partes = [novos.length && 'acrescentar ' + pl(novos.length, 'produto novo', 'produtos novos'), muda.length && 'atualizar ' + pl(muda.length, 'produto que já existe', 'produtos que já existem')].filter(Boolean);
    const msg = partes.join(' e ').replace(/^./, c => c.toUpperCase()) + '?' + (muda.length ? (qtds ? ` Muda as informações (categoria, preço, mínimo, stock base, renovável) e a quantidade de ${pl(qtds, 'produto ainda sem compras nem consumos', 'produtos ainda sem compras nem consumos')}.` : ' Muda só as informações (categoria, preço, mínimo, stock base, renovável); as quantidades, compras e consumos ficam como estão.') : '') + (semQ ? ` ${pl(semQ, 'produto já tem', 'produtos já têm')} compras ou consumos: a quantidade desses não muda (usa Contar stock).` : '') + (novos.some(temQ) ? ' Os produtos novos entram com as quantidades do ficheiro.' : '') + (iguais ? ' (' + pl(iguais, 'já está igual', 'já estão iguais') + ')' : '');
    if (!(await confirmBox(msg, muda.length && !novos.length ? 'Atualizar' : 'Continuar'))) return;
    for (const n of muda) await db.put('products', n);
    const out = [];
    for (const x of novos) out.push(await db.put('products', { nome: String(x.nome).trim(), tam: x.tam || '', cat: x.cat || '', sub: x.sub || '', min: x.min == null ? 1 : +x.min, ...(x.base ? { base: +x.base } : {}), ...(x.renov === false ? { renov: false } : {}), ini: { q: temQ(x) ? Math.max(0, +x.q) : 0, preco: +((x.ini && x.ini.preco) ?? x.preco) || 0 }, ...(temQ(x) && +x.uso > 0 ? { uso: Math.min(+x.q, +x.uso) } : {}), criada: Date.now() }));
    toast([out.length && pl(out.length, 'produto acrescentado', 'produtos acrescentados'), muda.length && pl(muda.length, 'produto atualizado', 'produtos atualizados')].filter(Boolean).join(' · '));
    const contar = out.filter((p, i) => !temQ(novos[i])); // os que vieram com quantidade já estão contados
    if (contar.length) contarSheet(contar, 'produtos novos');
  };
  inp.click();
}
// Contar stock: escreves quantas unidades tens de cada produto; a diferença acerta o stock inicial
// Acerto de quantidades (edição do produto e contagem): muda o stock inicial pela diferença. Se for preciso tirar mais
// do que o stock inicial tem (as unidades vieram de compras), o resto sai num consumo «Acerto de stock» com a data de hoje.
function acertaIni(p, dif) {
  const novo = Math.round(((+p.ini.q || 0) + dif) * 1000) / 1000;
  p.ini.q = Math.max(0, novo);
  return novo < 0 ? -novo : 0;
}
async function gastoAcerto(p, q) {
  if (!(q > 0)) return;
  await db.put('consumptions', { data: todayIso(), serv: 'Acerto de stock', items: [{ productId: p.id, nome: p.nome, q }], criada: Date.now() });
}

export function contarSheet(L, titulo) {
  if (!L.length) { toast('Sem produtos para contar'); return; }
  const pn = sheet(sheetHead('Contar stock' + (titulo ? ' · ' + titulo : '')) + `<div class="form">
    <p class="muted">Escreve quantas unidades tens agora de cada um: fechadas (em stock) e abertas (a uso). Os que deixares como estão não mudam.</p>
    <div class="card ct-list"><div class="li ct-row ct-hd"><span></span><span class="ct-in"><small>Em stock</small><small>A uso</small></span></div>${L.map(p => `<div class="li ct-row"><span><b>${h(p.nome)}</b><small>${h(catKey(p))}${p.tam ? ' · ' + h(p.tam) : ''}</small></span><span class="ct-in"><input data-ct="${p.id}" inputmode="decimal" value="${qtxt(emStock(p))}" aria-label="Em stock de ${h(p.nome)}"><input data-cu="${p.id}" inputmode="decimal" value="${qtxt(usoOf(p))}" aria-label="A uso de ${h(p.nome)}"></span></div>`).join('')}</div>
    <button class="btn primary big" data-save>Guardar contagem</button></div>`);
  pn.querySelectorAll('[data-ct],[data-cu]').forEach(i => (i.onfocus = () => i.select()));
  pn.querySelector('[data-save]').onclick = async () => {
    let n = 0;
    for (const i of pn.querySelectorAll('[data-ct]')) {
      const p = product(i.dataset.ct); if (!p) continue;
      const u = pn.querySelector(`[data-cu="${p.id}"]`);
      if (!i.value.trim() && !u.value.trim()) continue;
      const fech = i.value.trim() ? Math.max(0, num(i.value)) : emStock(p), uso = u.value.trim() ? Math.max(0, num(u.value)) : usoOf(p);
      const agora = stockOf(p.id).q, novo = fech + uso;
      if (Math.abs(novo - agora) < 0.001 && Math.abs(uso - usoOf(p)) < 0.001) continue;
      p.ini = Object.assign({ q: 0, preco: 0 }, p.ini); const falta = acertaIni(p, novo - agora);
      if (uso > 0) p.uso = uso; else delete p.uso;
      await db.put('products', p); await gastoAcerto(p, falta); n++;
    }
    toast(n ? 'Stock atualizado em ' + n + (n === 1 ? ' produto' : ' produtos') : 'Nada mudou'); pn.close();
    fimDeStock(L.map(x => x.id));
  };
}

// ---------- Lista de meses (Compras e Consumos) ----------
function monthsList(kind) {
  const cur = periodOf(today()), dates = (kind === 'compras' ? db.all('purchases') : db.all('consumptions')).map(c => c.data).sort();
  let p = cur; const out = [p];
  const first = dates[0] && dates[0] < cur.a ? dates[0] : null;
  for (let i = 0; i < 60; i++) { p = shiftPeriod(p, -1); if (!first ? i >= 4 : p.b < first) break; out.push(p); }
  return out;
}
export function renderCompras(el) {
  const cur = periodOf(today());
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>${tabs('compras')}
    <header class="scr-hd"><div class="ttl"><h1>Compras</h1><p class="sub">${cur.nome} · ${cur.txt}</p></div><div class="hd-btns"><button class="btn sm" data-impc>Importar</button><button class="btn sm" data-addc>+ Compras</button></div></header>
    ${lowBox()}
    ${abertos().length ? `<div class="card"><h3>Valores destinados a compras</h3><p class="hint">Já contaram no fecho. Ao registares a fatura, escolhe de que valor sai.</p>${abertos().map(x => destHtml(x, true)).join('')}</div>` : ''}
    <button class="btn ghost" data-go="grafico">${icon('chart', 18)} Resumo do ano</button>
    <div class="card">${monthsList('compras').map(p => {
      const t = monthTotals(p), names = [...new Set(t.comp.map(pName))];
      return `<button class="li btnli" data-go="compras/mes/${p.ym}"><span><b>Compras · ${p.nome}${p.y !== cur.y ? ' ' + p.y : ''}</b><small>${names.length ? h(names.join(', ')) + ' · ' : ''}${p.txt}${p.ym === cur.ym ? ' · mês corrente' : ''}</small></span><span>${eur(t.tComp)} ›</span></button>`;
    }).join('')}</div>
    <p class="hint">Os meses são os do salão. Para mudar as datas de um mês vai a <a href="#/meses">Definir meses</a>.</p>`;
  wireCommon(el);
  el.querySelectorAll('[data-c]').forEach(b => (b.onclick = () => destSheet(db.get('purchases', b.dataset.c))));
}
export function renderCompraMes(el, [ym]) {
  const p = periodYM(ym || periodOf(today()).ym), t = monthTotals(p);
  const byDay = {}; t.comp.forEach(c => (byDay[c.data] = byDay[c.data] || []).push(c));
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>Compras · ${p.nome}</h1><p class="sub">${p.txt} · total ${eur(t.tComp)}</p></div><div class="hd-btns"><button class="btn sm" data-impc>Importar</button><button class="btn sm" data-addc>+ Compras</button></div></header>
    <div class="pager"><button class="icon-btn bd" data-m="${shiftPeriod(p, -1).ym}" aria-label="Mês anterior">${icon('left')}</button><span>${p.nome} ${p.y}</span><button class="icon-btn bd" data-m="${shiftPeriod(p, 1).ym}" aria-label="Mês seguinte">${icon('right')}</button></div>
    ${t.comp.length ? Object.keys(byDay).sort().reverse().map(d => `<div class="card">${byDay[d].map(c => c.reserva ? destHtml(contaDest(c)) : `<button class="buy" data-c="${c.id}"><div class="li"><span><b>${h(dShort(d))} · ${h(pName(c))}</b>${c.mes && c.mes !== periodOf(parse(c.data)).ym ? ' <small class="pill">conta em ' + periodYM(c.mes).nome + '</small>' : ''}${pConta(c) !== pTotal(c) ? ` <small class="pill">${pConta(c) ? 'só ' + eur(pConta(c)) + ' conta: o resto' : 'não soma:'} sai de «${h(pName(db.get('purchases', c.dest)))}»</small>` : ''}</span><b>${eur(pTotal(c))}</b></div>${(c.items || []).map(i => `<div class="li sm"><span>${h(i.nome)}${i.productId ? '' : ' <small class="muted">(fora do stock)</small>'}</span><span class="muted">${qtxt(i.q)} × ${eur(i.preco)}</span></div>`).join('')}</button>`).join('')}</div>`).join('')
      : '<div class="empty"><p>Sem compras neste mês.</p></div>'}`;
  wireCommon(el);
  el.querySelectorAll('[data-m]').forEach(b => (b.onclick = () => go('compras/mes/' + b.dataset.m, true)));
  el.querySelectorAll('[data-c]').forEach(b => (b.onclick = () => addSheet('compras', db.get('purchases', b.dataset.c))));
}

export function renderConsumos(el) {
  const cur = periodOf(today());
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>${tabs('consumos')}
    <header class="scr-hd"><div class="ttl"><h1>Consumos</h1><p class="sub">Por mês, o mais recente em cima</p></div><div class="hd-btns"><button class="btn sm" data-addg>+ Consumos</button></div></header>
    <button class="btn ghost" data-go="grafico">${icon('chart', 18)} Resumo do ano</button>
    <div class="card">${monthsList('consumos').map(p => {
      const t = monthTotals(p), cats = [...new Set(t.cons.flatMap(c => (c.items || []).map(i => { const pr = product(i.productId); return pr ? catKey(pr) : 'Sem categoria'; })))];
      return `<button class="li btnli" data-go="consumos/mes/${p.ym}"><span><b>Consumos · ${p.nome}${p.y !== cur.y ? ' ' + p.y : ''}</b><small>${cats.length ? h(cats.join(', ')) + ' · ' : ''}${p.txt}${p.ym === cur.ym ? ' · mês corrente' : ''}</small></span><span>${eur(t.tCons)} ›</span></button>`;
    }).join('')}</div>`;
  wireCommon(el);
}
// Consumos por categoria: { categoria: { v, q, dias, it: { produto: { q, v } } } }
export function gruposConsumo(L) {
  const groups = {};
  L.forEach(c => {
    const cv = consValue(c);
    (c.items || []).forEach((i, k) => {
      const pr = product(i.productId), key = pr ? catKey(pr) : 'Sem categoria';
      const g = groups[key] = groups[key] || { v: 0, q: 0, dias: new Set(), it: {} };
      const v = (cv.items[k] || {}).v || 0; g.v += v; g.q += +i.q || 0; g.dias.add(c.data);
      const nm = pr ? pr.nome : (i.nome || 'Produto apagado'); g.it[nm] = g.it[nm] || { q: 0, v: 0 }; g.it[nm].q += +i.q || 0; g.it[nm].v += v;
    });
  });
  return groups;
}
export function renderConsumoMes(el, [ym]) {
  const p = periodYM(ym || periodOf(today()).ym), t = monthTotals(p);
  const groups = gruposConsumo(t.cons);
  const keys = Object.keys(groups).sort((a, b) => groups[b].v - groups[a].v);
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>Consumos · ${p.nome}</h1><p class="sub">${p.txt} · total ${eur(t.tCons)}</p></div><div class="hd-btns"><button class="btn sm" data-addg>+ Consumos</button></div></header>
    <div class="pager"><button class="icon-btn bd" data-m="${shiftPeriod(p, -1).ym}" aria-label="Mês anterior">${icon('left')}</button><span>${p.nome} ${p.y}</span><button class="icon-btn bd" data-m="${shiftPeriod(p, 1).ym}" aria-label="Mês seguinte">${icon('right')}</button></div>
    ${keys.length ? keys.map(k => { const g = groups[k]; return `<div class="card"><div class="li"><b>${h(k)}</b><b>${eur(g.v)}</b></div><small class="muted">${[...g.dias].sort().reverse().map(dShort).join(', ')}</small>
      ${Object.entries(g.it).map(([n, x]) => `<div class="li sm"><span>${h(n)}</span><span class="muted">${qtxt(x.q)} un. · ${eur(x.v)}</span></div>`).join('')}</div>`; }).join('') : '<div class="empty"><p>Sem consumos neste mês.</p></div>'}
    ${t.cons.length ? `<div class="card"><h3>Registos</h3>${t.cons.map(c => `<button class="li btnli" data-g="${c.id}"><span>${h(dShort(c.data))}${c.serv === 'Acerto de stock' ? ' · Acerto de stock' : ''}${c.mes && c.mes !== periodOf(parse(c.data)).ym ? ' <small class="pill">conta em ' + periodYM(c.mes).nome + '</small>' : ''}<small>${(c.items || []).map(i => { const pr = product(i.productId); return h(pr ? pr.nome : 'Produto apagado') + ' × ' + qtxt(i.q); }).join(', ')}</small></span><span>${eur(consValue(c).total)} ›</span></button>`).join('')}</div>` : ''}`;
  wireCommon(el);
  el.querySelectorAll('[data-m]').forEach(b => (b.onclick = () => go('consumos/mes/' + b.dataset.m, true)));
  el.querySelectorAll('[data-g]').forEach(b => (b.onclick = () => addSheet('gastos', db.get('consumptions', b.dataset.g))));
}

// ---------- Adicionar compras / gastos ----------
// opções do «Mês a considerar»: o mês da data, o anterior e o seguinte (e o já escolhido, se for outro)
function mesesOp(s) {
  const p0 = periodOf(parse(s.data || todayIso())), L = [shiftPeriod(p0, -1), p0, shiftPeriod(p0, 1)];
  const cur = s.mes || p0.ym; if (!L.some(p => p.ym === cur)) L.push(periodYM(cur));
  return L.map(p => `<option value="${p.ym}"${p.ym === cur ? ' selected' : ''}>${p.nome} ${p.y}</option>`).join('');
}
// ini: { mes } para começar já com o mês a considerar (fecho do mês); { dest } = sai desse valor destinado
// Importar uma compra (encomenda de um fornecedor passada para .json): {app:'salao-compra', data?, desc?, items:[{nome, q, preco, oferta?, chaves?, nao?, novo?}]}.
// Cada artigo liga-se a um produto do stock: primeiro pelo nome igual, depois pelas «chaves» (todas têm de estar no nome do produto;
// as que têm números são a cor e comparam-se palavra a palavra: 7,0 = 7.0 = 7/0) e sem nenhuma das palavras de «nao». Só liga se houver um único.
// Os que não ligam ficam «fora do stock» com «Ligar a um produto» / «Criar produto» (com `novo` = nome, tamanho, categoria). Abre a folha da compra para rever antes de guardar.
const corTok = t => t.replace(/[,/]/g, '.');
const COR = /^\d+([.,/]\d+)?$/; // chave que é um número de cor (as outras procuram-se dentro do nome, ex.: «20v»)
function achaProduto(x) {
  const p = productByName(x.nome); if (p && !p.inativo) return p;
  const ch = (x.chaves || []).map(c => norm(c)), nao = (x.nao || []).map(c => norm(c)); if (!ch.length) return null;
  const ok = (p, solto) => { const t = norm(p.nome + ' ' + (p.sub || '')), junto = t.replace(/\s+/g, ''), toks = t.split(/[\s()]+/).map(corTok);
    return ch.every(c => COR.test(c) ? toks.includes(corTok(c)) || (solto && toks.includes(corTok(c).replace(/\.0$/, ''))) : c.split('|').some(a => junto.includes(a.replace(/\s+/g, '')))) && !nao.some(c => junto.includes(c.replace(/\s+/g, ''))); };
  const L = db.all('products').filter(p => !p.inativo);
  let M = L.filter(p => ok(p, false)); if (!M.length) M = L.filter(p => ok(p, true));
  return M.length === 1 ? M[0] : null;
}
export function importarCompra() {
  const inp = campoFicheiro();
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    let d; try { d = JSON.parse(await f.text()); } catch (e) { d = null; }
    if (!d || d.app !== 'salao-compra' || !Array.isArray(d.items) || !d.items.length) { toast('Este ficheiro não é uma compra'); return; }
    const items = [];
    for (const x of d.items) {
      if (!x || !x.nome || !(+x.q > 0)) continue;
      const p = x.fora ? null : achaProduto(x), preco = Math.max(0, +x.preco || 0), j = p && items.find(i => i.productId === p.id);
      if (j) { j.preco = (j.q * j.preco + +x.q * preco) / (j.q + +x.q); j.q = r2(j.q + +x.q); continue; }
      items.push(p ? { productId: p.id, nome: p.nome, q: +x.q, preco, ...(x.oferta ? { oferta: true } : {}) }
        : { productId: null, nome: String(x.nome), q: +x.q, preco, imp: true, ...(x.oferta ? { oferta: true } : {}), ...(x.fora ? {} : { procura: (x.chaves || []).map(c => c.split('|')[0]).join(' '), novo: { nome: String(x.nome), tam: x.tam || '', cat: x.cat || '', sub: x.sub || '', ...(x.renov === false ? { renov: false } : {}) } }) });
    }
    if (!items.length) { toast('Esta compra não tem artigos'); return; }
    const data = /^\d{4}-\d{2}-\d{2}$/.test(d.data || '') ? d.data : todayIso(), falta = items.filter(i => i.imp && i.novo).length;
    addSheet('compras', null, { compra: { data, desc: d.desc || '', items } });
    toast(items.length + ' artigos importados' + (falta ? ' · ' + falta + ' por ligar a um produto' : ''));
  };
  inp.click();
}

export function addSheet(kind, edit, ini) {
  if (kind === 'compras' && edit && edit.reserva) return destSheet(edit);
  let k = kind;
  const st = edit ? JSON.parse(JSON.stringify(edit)) : null;
  const state = { compras: k === 'compras' && st ? st : { data: todayIso(), desc: '', items: [] }, gastos: k === 'gastos' && st ? st : { data: todayIso(), items: [] } };
  if (ini && ini.mes) for (const s of [state.compras, state.gastos]) { s.mes = ini.mes; s.mesMao = true; }
  if (ini && ini.dest) state.compras.dest = ini.dest;
  if (ini && ini.compra) state.compras = ini.compra;
  const pn = sheet(`<div class="sh-hd">${edit ? `<h2>${k === 'compras' ? 'Editar compra' : 'Editar consumo'}</h2>` : `<div class="seg grow" role="tablist"><button role="tab" data-k="compras">Compras</button><button role="tab" data-k="gastos">Gastos</button></div>`}<button class="icon-btn" data-close aria-label="Fechar">${icon('x')}</button></div><div class="form" data-body></div>`);
  const body = pn.querySelector('[data-body]');
  // Pesquisa: todas as palavras têm de aparecer no nome (ou na marca/categoria); um toque num resultado junta-o logo
  let busca = '', sel = 0; // sel: resultado escolhido com as setas (Enter junta-o)
  const achar = t => { const w = norm(t).split(/\s+/).filter(Boolean); if (!w.length) return []; return products().filter(p => { const x = norm(p.nome + ' ' + catKey(p)); return w.every(v => x.includes(v)); }).slice(0, 15); };
  const draw = () => {
    pn.querySelectorAll('[data-k]').forEach(b => b.classList.toggle('on', b.dataset.k === k));
    const s = state[k], C = k === 'compras';
    body.innerHTML = `<div class="fld"><label for="a-d">Data <small>${C ? '' : '(em que foi gasto)'}</small></label><input type="date" id="a-d" value="${s.data}"></div>
      ${C ? `<div class="fld"><label for="a-desc">Descrição <small>(opcional)</small></label><input id="a-desc" value="${h(s.desc || '')}" placeholder="Ex.: Coloração permanente, Toalhas, Material de limpeza"></div>` : ''}
      <div class="fld"><label for="a-mes">Mês a considerar</label><select id="a-mes">${mesesOp(s)}</select></div>
      <div class="fld"><div class="lbl-row"><label for="a-p">Procurar produto</label><button class="link" data-np>+ Novo produto</button></div>
        <label class="search">${icon('search', 18)}<input id="a-p" value="${h(busca)}" placeholder="Ex.: farma 8.3" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></label>
        <div class="card res-list" data-res></div></div>
      <div class="fld"><label>${C ? 'Comprado' : 'Gasto'}</label><div data-items></div></div>
      ${C ? '<div data-destb></div>' : ''}
      <div class="li tot big"><span>${C ? 'Total' : 'Valor total'}</span><span data-tot></span></div>
      <button class="btn primary big" data-save>${C ? 'Guardar compras' : 'Guardar gastos'}</button>
      ${edit ? `<button class="btn danger-ghost" data-del>${C ? 'Apagar compra' : 'Apagar consumo'}</button>` : ''}`;
    const q = x => body.querySelector(x);
    enhanceDates(body);
    if (C) q('#a-desc').oninput = e => (s.desc = e.target.value);
    if (!s.mes) s.mes = mesCons(s);
    if (s.mesMao == null) s.mesMao = s.mes !== periodOf(parse(s.data)).ym; // ao editar: mês já escolhido à mão
    q('#a-mes').onchange = e => { s.mes = e.target.value; s.mesMao = true; };
    // ao mudar a data, o mês acompanha (a não ser que o tenhas escolhido à mão)
    q('#a-d').onchange = e => { s.data = e.target.value || todayIso(); if (!s.mesMao) s.mes = periodOf(parse(s.data)).ym; q('#a-mes').innerHTML = mesesOp(s); };
    // valor destinado de onde sai a compra: numa compra nova, havendo saldos, tem de se escolher (senão contava duas vezes)
    const dests = () => { const L = abertos().map(x => contaDest(x.r, s.id)), r = s.dest && db.get('purchases', s.dest); if (r && r.reserva && !L.some(x => x.r.id === r.id)) L.push(contaDest(r, s.id)); return L; };
    const destH = () => { const e = q('[data-dest-h]'); if (!e) return; const x = dests().find(y => y.r.id === s.dest), t = pTotal(s);
      e.textContent = !x ? '' : t > x.saldo ? `Passa ${eur(r2(t - x.saldo))} do valor destinado: só isso conta como despesa.` : `Não volta a contar como despesa. Fica um saldo de ${eur(r2(x.saldo - t))}.`; };
    if (C) { const L = dests();
      if (L.length) { q('[data-destb]').innerHTML = `<div class="fld"><label for="a-dest">Sai do valor destinado</label><select id="a-dest">${!edit && s.dest == null ? '<option value="?" selected>Escolher…</option>' : ''}<option value=""${edit && !s.dest || s.dest === '' ? ' selected' : ''}>Nenhum (conta como despesa)</option>${L.map(x => `<option value="${x.r.id}"${s.dest === x.r.id ? ' selected' : ''}>${h(pName(x.r))} · saldo ${eur(x.saldo)}</option>`).join('')}</select><small class="hint" data-dest-h></small></div>`;
        q('#a-dest').onchange = e => { s.dest = e.target.value === '?' ? undefined : e.target.value; destH(); }; } }
    const tem = id => s.items.find(i => i.productId === id);
    let ligar = null; // n.º do artigo importado à espera de ser ligado a um produto (próximo toque num resultado)
    const juntar = (pr, nome) => {
      if (ligar != null && pr && s.items[ligar]) { const i = s.items[ligar]; i.productId = pr.id; i.nome = pr.nome; delete i.novo; delete i.procura; ligar = null; busca = ''; q('#a-p').value = ''; toast(pr.nome + ' ligado'); drawItems(); drawRes(); return; }
      ligar = null;
      const ja = pr && tem(pr.id);
      if (ja) ja.q = r2((+ja.q || 0) + 1);
      else if (pr) s.items.push(C ? { productId: pr.id, nome: pr.nome, q: 1, preco: stockOf(pr.id).last || (pr.ini && +pr.ini.preco) || 0 } : { productId: pr.id, nome: pr.nome, q: 1 });
      else s.items.push({ productId: null, nome, q: 1, preco: 0 });
      toast((pr ? pr.nome : nome) + (ja ? ' · ' + qtxt(ja.q) + ' un.' : ' junto'));
      drawItems(); drawRes();
      // volta logo à pesquisa, com o texto e o cursor no fim (apagar o último número e escrever outro)
      const i = q('#a-p'); i.focus(); const n = i.value.length; try { i.setSelectionRange(n, n); } catch (e) {}
    };
    const drawRes = () => {
      const t = busca.trim(), L = achar(t), el = q('[data-res]');
      el.hidden = !t;
      if (!t) { el.innerHTML = ''; return; }
      el.innerHTML = (L.length ? L.map(p => { const so = stockOf(p.id), j = tem(p.id);
        return `<button class="li btnli res" data-rp="${p.id}"><span><b>${h(p.nome)}</b><small>${h(catKey(p))} · ${qtxt(emStock(p))} em stock${usoOf(p) ? ' + ' + qtxt(usoOf(p)) + ' a uso' : ''}${C && so.last ? ' · último ' + eur(so.last) : ''}</small></span><span class="res-add">${j ? '<i class="res-n">' + qtxt(j.q) + '</i>' : ''}${icon('plus', 20)}</span></button>`; }).join('')
        : `<p class="muted res-none">Nenhum produto com «${h(t)}».</p>`)
        + (C ? `<button class="li btnli res" data-rfora><span><b>Juntar «${h(t)}»</b><small>Fora do stock (ex.: toalhas, material de limpeza)</small></span><span class="res-add">${icon('plus', 20)}</span></button>` : '');
      const bs = el.querySelectorAll('.res'); sel = Math.min(sel, bs.length - 1);
      bs.forEach((b, n) => b.classList.toggle('sel', n === sel));
      el.querySelectorAll('[data-rp]').forEach(b => { b.tabIndex = -1; b.onmousedown = e => e.preventDefault(); b.onclick = () => juntar(product(b.dataset.rp)); });
      const fo = el.querySelector('[data-rfora]'); if (fo) { fo.tabIndex = -1; fo.onmousedown = e => e.preventDefault(); fo.onclick = () => juntar(null, t); }
    };
    const valor = i => (C ? (+i.q || 0) * (+i.preco || 0) : previewFifo(i.productId, +i.q).v);
    const drawItems = () => {
      const el = q('[data-items]');
      el.innerHTML = s.items.length ? `<div class="card it-list">${s.items.map((i, n) => { const pr = product(i.productId), f = !C && previewFifo(i.productId, +i.q).falta;
        return `<div class="li it-row"><span><b>${h(pr ? pr.nome : i.nome)}</b><small><span>${eur(valor(i))}</span>${C && i.oferta ? ' · oferta' : ''}${C && !i.productId ? ' · fora do stock' : ''}${f ? ' · sem stock suficiente' : ''}</small>${C && !i.productId && i.imp ? `<span class="it-lig"><button class="link" data-lig="${n}">${ligar === n ? 'Toca no produto na pesquisa' : 'Ligar a um produto'}</button>${i.novo ? `<button class="link" data-cria="${n}">Criar produto</button>` : ''}</span>` : ''}</span>
          <span class="it-ctl"><button class="icon-btn sm bd" data-dec="${n}" aria-label="Menos">−</button><input data-iq="${n}" inputmode="decimal" value="${qtxt(i.q)}" aria-label="Quantidade"><button class="icon-btn sm bd" data-inc="${n}" aria-label="Mais">+</button>${C ? `<input class="it-pr" data-ip="${n}" inputmode="decimal" value="${money(i.preco || 0)}" aria-label="Preço por unidade"><small class="it-eu">€</small>` : ''}<button class="icon-btn sm" data-rm="${n}" aria-label="Tirar">${icon('x', 16)}</button></span></div>`; }).join('')}</div>`
        : `<p class="muted">Ainda nada. Procura o produto e toca nele para o juntar (tocar outra vez soma mais 1).</p>`;
      const tot = r2(s.items.reduce((t, i) => t + valor(i), 0));
      q('[data-tot]').textContent = eur(tot); destH();
      const upd = () => { drawItems(); drawRes(); };
      el.querySelectorAll('[data-dec]').forEach(b => (b.onclick = () => { const i = s.items[+b.dataset.dec]; i.q = r2((+i.q || 0) - 1); if (i.q <= 0) s.items.splice(+b.dataset.dec, 1); upd(); }));
      el.querySelectorAll('[data-inc]').forEach(b => (b.onclick = () => { const i = s.items[+b.dataset.inc]; i.q = r2((+i.q || 0) + 1); upd(); }));
      el.querySelectorAll('[data-rm]').forEach(b => (b.onclick = () => { s.items.splice(+b.dataset.rm, 1); ligar = null; upd(); }));
      el.querySelectorAll('[data-lig]').forEach(b => (b.onclick = () => { const n = +b.dataset.lig, i = s.items[n]; ligar = n; busca = i.procura || i.nome; sel = 0; const p = q('#a-p'); p.value = busca; drawItems(); drawRes(); p.focus(); }));
      el.querySelectorAll('[data-cria]').forEach(b => (b.onclick = () => { const i = s.items[+b.dataset.cria]; productForm(null, { novo: i.novo, onSave: pr => { i.productId = pr.id; i.nome = pr.nome; delete i.novo; delete i.procura; drawItems(); drawRes(); } }); }));
      // escrever a quantidade ou o preço só atualiza os valores (sem redesenhar a lista enquanto se escreve)
      const conta = () => { s.items.forEach((i, n) => { const r = el.querySelector(`[data-iq="${n}"]`); if (r) r.closest('.it-row').querySelector('small>span').textContent = eur(valor(i)); }); q('[data-tot]').textContent = eur(r2(s.items.reduce((t, i) => t + valor(i), 0))); destH(); };
      el.querySelectorAll('[data-iq]').forEach(x => { x.onfocus = () => x.select(); x.oninput = () => { const v = num(x.value); if (v > 0) { s.items[+x.dataset.iq].q = v; conta(); } }; });
      el.querySelectorAll('[data-ip]').forEach(x => { x.onfocus = () => x.select(); x.oninput = () => { s.items[+x.dataset.ip].preco = Math.max(0, num(x.value)); conta(); }; });
    };
    q('#a-p').oninput = e => { busca = e.target.value; sel = 0; drawRes(); };
    // teclado (Mac): setas escolhem na lista, Enter junta o escolhido, Esc limpa a pesquisa
    q('#a-p').onkeydown = e => {
      const bs = [...body.querySelectorAll('[data-res] .res')];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!bs.length) return; e.preventDefault();
        sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length;
        bs.forEach((b, n) => b.classList.toggle('sel', n === sel)); bs[sel].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') { e.preventDefault(); if (bs[sel]) bs[sel].click(); }
      else if (e.key === 'Escape' && busca) { e.preventDefault(); e.stopPropagation(); busca = ''; e.target.value = ''; sel = 0; drawRes(); }
    };
    q('[data-np]').onclick = () => productForm(null, { nome: busca.trim(), onSave: pr => { busca = ''; draw(); juntar(pr); } });
    drawItems(); drawRes();
    q('[data-save]').onclick = async () => {
      if (!s.items.length) { toast('Junta pelo menos um produto'); return; }
      if (C && s.items.some(i => !(+i.preco > 0) && !i.oferta)) { toast('Falta o preço de ' + s.items.find(i => !(+i.preco > 0) && !i.oferta).nome); return; }
      if (C) s.items.forEach(i => { delete i.imp; delete i.novo; delete i.procura; });
      if (C && (q('#a-dest') || {}).value === '?') { toast('Escolhe de que valor sai esta compra'); q('#a-dest').focus(); return; }
      if (C && !s.dest) delete s.dest;
      if (C && s.dest && !(s.desc || '').trim()) s.desc = pName(db.get('purchases', s.dest));
      if (!s.criada) s.criada = Date.now();
      delete s.mesMao;
      if (C && s.mes === periodOf(parse(s.data)).ym) delete s.mes;
      await db.put(C ? 'purchases' : 'consumptions', s);
      toast(C ? 'Compras guardadas · ' + eur(pTotal(s)) : 'Gastos guardados'); pn.close();
      if (!C) fimDeStock(s.items.map(i => i.productId));
    };
    const d = q('[data-del]');
    if (d) d.onclick = async () => { if (await confirmBox(C ? 'Apagar esta compra? O stock volta a ser recalculado.' : 'Apagar este consumo? O stock volta a ser recalculado.', 'Apagar', true)) { await db.del(C ? 'purchases' : 'consumptions', s.id); toast('Apagado'); pn.close(); } };
  };
  pn.querySelectorAll('[data-k]').forEach(b => (b.onclick = () => { k = b.dataset.k; draw(); }));
  draw();
}

// ---------- Gráfico ----------
let gView = 'ambos', gMode = 'graf';
export function renderGrafico(el, [ano]) {
  const y = +ano || periodOf(today()).y, cur = periodOf(today());
  const rows = MF.map((n, m) => { const p = periodByYM(y, m), t = monthTotals(p); return { p, c: t.tComp, s: t.tCons, fut: p.a > todayIso(), now: p.ym === cur.ym }; });
  const done = rows.filter(r => !r.fut && !r.now), tc = rows.reduce((t, r) => t + r.c, 0), ts = rows.reduce((t, r) => t + r.s, 0);
  const mc = done.length ? done.reduce((t, r) => t + r.c, 0) / done.length : 0, msv = done.length ? done.reduce((t, r) => t + r.s, 0) / done.length : 0;
  const mx = Math.max(1, ...rows.map(r => Math.max(gView !== 'consumos' ? r.c : 0, gView !== 'compras' ? r.s : 0)));
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>Gráfico</h1><p class="sub">Compras e consumos de cada mês do ano</p></div></header>
    <div class="pager"><button class="icon-btn bd" data-y="${y - 1}" aria-label="Ano anterior">${icon('left')}</button><span>${y}</span><button class="icon-btn bd" data-y="${y + 1}" aria-label="Ano seguinte">${icon('right')}</button></div>
    <div class="seg"><button class="${gView === 'compras' ? 'on' : ''}" data-gv="compras">Compras</button><button class="${gView === 'consumos' ? 'on' : ''}" data-gv="consumos">Consumos</button><button class="${gView === 'ambos' ? 'on' : ''}" data-gv="ambos">Ambos</button></div>
    <div class="stats">${gView !== 'consumos' ? `<div class="stat"><small><i class="sw c"></i>Compras ${y}</small><b>${eur(tc)}</b><span>média ${eur(mc)}/mês</span></div>` : ''}${gView !== 'compras' ? `<div class="stat"><small><i class="sw s"></i>Consumos ${y}</small><b>${eur(ts)}</b><span>média ${eur(msv)}/mês</span></div>` : ''}</div>
    <div class="seg"><button class="${gMode === 'graf' ? 'on' : ''}" data-gm="graf">Gráfico</button><button class="${gMode === 'tab' ? 'on' : ''}" data-gm="tab">Tabela</button></div>
    ${gMode === 'graf' ? `<div class="card"><div class="gbars">${rows.map(r => `<div class="gcol${r.now ? ' cur' : ''}" title="${r.p.nome}: compras ${eur(r.c)}, consumos ${eur(r.s)}"><div class="gpair">${gView !== 'consumos' ? `<span class="c" style="height:${Math.round(r.c / mx * 140)}px"></span>` : ''}${gView !== 'compras' ? `<span class="s" style="height:${Math.round(r.s / mx * 140)}px"></span>` : ''}</div><i>${MS[r.p.m].charAt(0).toUpperCase() + MS[r.p.m].slice(1)}</i></div>`).join('')}</div>
      <p class="hint">O mês em curso aparece destacado. Toca em "Tabela" para ver os valores.</p></div>`
      : `<div class="card">${rows.filter(r => !r.fut).map(r => `<div class="li"><span>${r.p.nome}${r.now ? ' <small class="pill">em curso</small>' : ''}</span><span>${gView !== 'consumos' ? eur(r.c) : ''}${gView === 'ambos' ? ' · ' : ''}${gView !== 'compras' ? '<span class="muted">' + eur(r.s) + '</span>' : ''}</span></div>`).join('') || '<p class="muted">Este ano ainda não começou.</p>'}</div>`}`;
  el.querySelector('[data-back]').onclick = back;
  el.querySelectorAll('[data-y]').forEach(b => (b.onclick = () => go('grafico/' + b.dataset.y, true)));
  el.querySelectorAll('[data-gv]').forEach(b => (b.onclick = () => { gView = b.dataset.gv; renderGrafico(el, [y]); }));
  el.querySelectorAll('[data-gm]').forEach(b => (b.onclick = () => { gMode = b.dataset.gm; renderGrafico(el, [y]); }));
}
