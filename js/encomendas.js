// Encomendas (Stock › Encomendas): sugestões a partir dos produtos baixos em stock e do consumo médio por mês.
// Cada produto pode ficar «visto» e ter outra quantidade; fica em settings.enc[productId] = {em, at, ok?, q?} (sincroniza).
// Deixa de valer sozinho quando o stock do produto muda, quando se regista uma compra dele, ou ao fim de 45 dias.
import * as db from './db.js';
import * as S from './stock.js';
import { h, icon, eur, toast, confirmBox, dShort, todayIso, periodYM } from './util.js';
import { go, back } from './app.js';

const r2 = v => Math.round((v || 0) * 100) / 100;
const qtxt = q => String(r2(q)).replace('.', ',');
const marcaDe = p => p.sub || p.cat || 'Outros';
const VALE = 45 * 864e5;

// Consumo médio por mês: os últimos 3 meses já acabados com consumos registados (se ainda não houver nenhum, o mês atual)
export function mediaMes() {
  const atual = S.mesCons({ data: todayIso() }), M = {};
  S.consumptions().forEach(c => { const m = S.mesCons(c); if (m <= atual) (M[m] = M[m] || []).push(c); });
  const acabados = Object.keys(M).filter(m => m < atual).sort().slice(-3), meses = acabados.length ? acabados : Object.keys(M), T = {};
  meses.forEach(m => M[m].forEach(c => (c.items || []).forEach(i => { if (i.productId) T[i.productId] = (T[i.productId] || 0) + (+i.q || 0); })));
  for (const k in T) T[k] = r2(T[k] / meses.length);
  return { de: id => T[id] || 0, meses };
}
// Sugestões. tipo: 'baixo' (abaixo do mínimo), 'mes' (o que há não chega para um mês), 'base' (só falta para o stock base).
// Quantidade: o que falta para chegar ao maior destes valores: stock base, mínimo ou consumo de um mês.
export function sugestoes(med = mediaMes()) {
  return S.products().filter(S.renov).map(p => {
    const em = S.emStock(p), m = med.de(p.id), min = p.min == null ? 1 : +p.min || 0, base = +p.base || 0;
    const tipo = S.isLow(p) ? 'baixo' : em < m ? 'mes' : em < base ? 'base' : '';
    return tipo && { p, em, m, min, base, tipo, sug: Math.max(1, Math.ceil(Math.max(base, min, m) - em)) };
  }).filter(Boolean);
}

const guardado = () => db.settings().enc || {};
function valido(id, em, compras) {
  const g = guardado()[id];
  return g && g.em === em && Date.now() - g.at < VALE && !(compras[id] > g.at) ? g : null;
}
const ultCompra = () => { const U = {}; S.purchases().forEach(c => (c.items || []).forEach(i => { if (i.productId) U[i.productId] = Math.max(U[i.productId] || 0, c.criada || 0); })); return U; };
let fila = Promise.resolve(); // uma gravação de cada vez
function muda(fn) {
  fila = fila.catch(() => {}).then(() => {
    const E = JSON.parse(JSON.stringify(guardado())), uc = ultCompra();
    for (const id in E) { const p = S.product(id); if (!p || !valido(id, S.emStock(p), uc)) delete E[id]; }
    fn(E); return db.saveSettings({ enc: E });
  });
  return fila;
}
const poe = (id, fn) => muda(E => {
  const g = E[id] || {}; fn(g);
  if (g.ok || g.q != null) E[id] = Object.assign(g, { em: S.emStock(S.product(id)), at: Date.now() }); else delete E[id];
});

let marca = '', comBase = false;
export function renderEncomendas(el, [ym]) {
  const mes = /^\d{4}-\d{2}$/.test(ym || '') ? ym : '', med = mediaMes(), uc = ultCompra();
  const tudo = sugestoes(med).map(x => { const g = valido(x.p.id, x.em, uc) || {}; return Object.assign(x, { ok: !!g.ok, q: g.q != null ? g.q : x.sug }); });
  const nBase = tudo.filter(x => x.tipo === 'base').length, L = tudo.filter(x => comBase || x.tipo !== 'base');
  const marcas = [...new Set(L.map(x => marcaDe(x.p)))]; if (!marcas.includes(marca)) marca = '';
  const V = L.filter(x => !marca || marcaDe(x.p) === marca), nv = V.filter(x => x.ok).length;
  const un = V.reduce((t, x) => t + x.q, 0), val = V.reduce((t, x) => t + x.q * S.precoUn(x.p), 0);
  const porque = x => {
    const a = x.tipo === 'baixo' ? `<em class="red">Baixo: tem ${qtxt(x.em)}</em>` : x.tipo === 'mes' ? `<em class="red">Não chega para um mês: tem ${qtxt(x.em)}</em>` : `Tem ${qtxt(x.em)}`;
    return [a, S.usoOf(x.p) ? qtxt(S.usoOf(x.p)) + ' a uso' : '', x.m ? 'gastas ' + qtxt(x.m) + ' por mês' : '', x.base ? 'base ' + qtxt(x.base) : x.min ? 'mínimo ' + qtxt(x.min) : ''].filter(Boolean).join(' · ');
  };
  const linha = x => `<div class="fc-dia en-l${x.ok ? ' ok' : ''}"><button class="fc-v" data-visto="${x.p.id}" aria-pressed="${x.ok}" aria-label="${h(x.p.nome)} visto">${x.ok ? icon('check', 16) : ''}</button>
    <button class="li btnli" data-p="${x.p.id}"><span><b>${h(x.p.nome)}</b><small>${porque(x)}</small></span></button>
    <span class="en-q"><button class="icon-btn sm bd" data-q="-1" data-id="${x.p.id}" aria-label="Menos ${h(x.p.nome)}"${x.q ? '' : ' disabled'}>−</button><b aria-label="Quantidade">${x.q}</b><button class="icon-btn sm bd" data-q="1" data-id="${x.p.id}" aria-label="Mais ${h(x.p.nome)}">+</button></span></div>`;
  // Não renováveis que já se usaram: não se encomendam, mas ficam em nota (vão acabar e ser substituídos por outro)
  const ult = {}; S.consumptions().forEach(c => (c.items || []).forEach(i => { if (i.productId && !(ult[i.productId] >= c.data)) ult[i.productId] = c.data; }));
  const NR = S.products().filter(p => !S.renov(p) && ult[p.id]).sort((a, b) => S.stockOf(a.id).q - S.stockOf(b.id).q || S.ordemNome(a.nome, b.nome));
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>${S.tabs('encomendas')}
    <header class="scr-hd"><div class="ttl"><h1>Encomendas</h1><p class="sub">${L.length ? `${V.length} ${V.length === 1 ? 'sugestão' : 'sugestões'} · ${nv} ${nv === 1 ? 'vista' : 'vistas'}` : 'Sugestões pelo stock e pelo consumo'}</p></div></header>
    ${mes ? `<p class="hint">A compra que registares aqui conta em ${h(periodYM(mes).nome.toLowerCase())}, no fecho do mês.</p>` : ''}
    ${L.length ? `<p class="hint">Toca na bola para marcares como visto. Se não quiseres encomendar um produto, põe a quantidade a 0.</p>
    ${marcas.length > 1 ? `<div class="chips scroll-x"><button class="chip${marca ? '' : ' on'}" data-m="">Todas</button>${marcas.map(m => `<button class="chip${m === marca ? ' on' : ''}" data-m="${h(m)}">${h(m)}</button>`).join('')}</div>` : ''}
    ${marcas.filter(m => !marca || m === marca).map(m => { const G = V.filter(x => marcaDe(x.p) === m); return `<div class="card fc-dias"><div class="ghd">${h(m)}<span>${G.filter(x => x.ok).length} de ${G.length}</span></div>${G.map(linha).join('')}</div>`; }).join('')}` : `<p class="ok-line">${icon('check', 16)} Nada baixo em stock, e o que tens chega para um mês.</p>`}
    ${nBase ? `<button class="link" data-base>${comBase ? 'Esconder' : 'Mostrar também'} os que só faltam para o stock base (${nBase})</button>` : ''}
    ${V.length ? `<div class="card"><div class="li tot"><span>${un} ${un === 1 ? 'unidade' : 'unidades'}${marca ? ' · ' + h(marca) : ''}</span><span>${val ? 'cerca de ' + eur(val) : ''}</span></div>
      <p class="hint">A lista leva todos os produtos com quantidade${marca ? ' desta marca' : ''}, vistos ou não.</p>
      <div class="row-btns"><button class="btn primary big" data-cp>Copiar lista</button>${navigator.share ? '<button class="btn big" data-sh>Partilhar</button>' : ''}</div>
      <button class="btn" data-reg>Já encomendei: registar nas compras</button></div>` : ''}
    ${tudo.some(x => x.ok) ? '<button class="link" data-limpa>Limpar os vistos</button>' : ''}
    ${NR.length ? `<div class="card enc-nr"><h3>Nota · não renováveis em uso</h3><p class="hint">Não entram na encomenda. Vão acabar: pensa no produto que os vai substituir.</p>${NR.map(p => `<button class="li btnli" data-p="${p.id}"><span><b>${h(p.nome)}</b><small>${h(S.catKey(p))} · usado a ${h(dShort(ult[p.id]))}</small></span><span class="${S.stockOf(p.id).q ? '' : 'red'}">${S.stockOf(p.id).q ? qtxt(S.emStock(p)) + ' em stock' + (S.usoOf(p) ? ' + ' + qtxt(S.usoOf(p)) + ' a uso' : '') : 'acabou'}</span></button>`).join('')}</div>` : ''}
    <p class="hint">${med.meses.length ? `Consumo por mês: ${med.meses.length === 1 ? 'só há um mês com consumos registados (' + h(periodYM(med.meses[0]).nome.toLowerCase()) + ')' : 'média de ' + med.meses.map(m => h(periodYM(m).nome.toLowerCase())).join(', ')}. Quantos mais meses registares, mais certa fica a sugestão.` : 'Ainda não há consumos registados: por agora as sugestões contam só com o stock.'}</p>`;
  const q = s => el.querySelector(s), todos = (s, fn) => el.querySelectorAll(s).forEach(fn), redesenha = () => { const t = el.scrollTop; renderEncomendas(el, [ym]); el.scrollTop = t; };
  S.wireCommon(el);
  todos('[data-p]', b => (b.onclick = () => go('produto/' + b.dataset.p)));
  todos('[data-m]', b => (b.onclick = () => { marca = b.dataset.m; redesenha(); }));
  todos('[data-visto]', b => (b.onclick = () => poe(b.dataset.visto, g => { if (b.getAttribute('aria-pressed') === 'true') delete g.ok; else g.ok = true; })));
  todos('[data-q]', b => (b.onclick = () => { const x = L.find(y => y.p.id === b.dataset.id); poe(x.p.id, g => { const n = Math.max(0, (g.q != null ? g.q : x.sug) + +b.dataset.q); if (n === x.sug) delete g.q; else g.q = n; }); }));
  const lig = (s, fn) => { const b = q(s); if (b) b.onclick = fn; };
  lig('[data-base]', () => { comBase = !comBase; redesenha(); });
  lig('[data-limpa]', async () => { if (await confirmBox('Tirar o visto de todos os produtos? As quantidades que mudaste ficam.', 'Limpar os vistos')) muda(E => { for (const id in E) { delete E[id].ok; if (E[id].q == null) delete E[id]; } }); });
  const leva = () => V.filter(x => x.q > 0);
  const texto = () => 'Encomenda ' + new Date().toLocaleDateString('pt-PT') + '\n' + marcas.map(m => { const G = leva().filter(x => marcaDe(x.p) === m); return G.length ? '\n' + m + '\n' + G.map(x => `- ${x.p.nome}${x.p.tam ? ' (' + x.p.tam + ')' : ''}: ${x.q}`).join('\n') + '\n' : ''; }).join('');
  const com = fn => () => (leva().length ? fn() : toast('Não há nada com quantidade'));
  lig('[data-cp]', com(async () => { (await import('./lembretes.js')).copiar(texto()); toast('Lista copiada'); }));
  lig('[data-sh]', com(() => navigator.share({ title: 'Encomenda', text: texto() }).catch(() => {})));
  // passa as quantidades para uma compra nova, com o último preço de cada produto, para corrigir
  lig('[data-reg]', com(() => S.addSheet('compras', null, Object.assign(mes ? { mes } : {}, { items: leva().map(x => ({ productId: x.p.id, nome: x.p.nome, q: x.q, preco: S.precoUn(x.p) || 0 })) }))));
}
