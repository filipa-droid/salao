// Precificação: preço que cada serviço deve ter, a partir dos custos gerais (despesas da app), das horas de trabalho,
// dos produtos gastos (do stock) e do lucro que se quer.
// settings.precif = { ocup? (à mão; sem ela = a da agenda), horas?, acerto, lucroModo: 'base'|'hora', base (id do item de referência), lucroHora,
//   pump (ml por pump, por defeito), colher (ml por colher de sopa), itens: lista própria de serviços a precificar }
// item = { id, nome, preco, min, sid? (serviço do precário de onde veio), prods: [{ productId, q, un: 'g'|'ml'|'pump'|'colher' }] }
// g e ml contam igual (densidade ≈ 1). Custo de um produto = q × (ml da unidade) ÷ tamanho da embalagem × preço da embalagem.
// product.pumpMl = ml de um pump desse produto (se for diferente do valor geral)
// un 'uso' (styling: laca, spray, protetor térmico…): custo = q × preço da embalagem ÷ product.usos (utilizações por embalagem);
// estimaUsos(p) calcula a média pelos consumos registados e pelos serviços feitos que levam esse produto na precificação
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import { expenses, dIn } from './contab.js';
import { fora, h, icon, eur, num, money, sheet, sheetHead, toast, today, todayIso, addIso, periodOf, MS, toMin, norm, confirmBox } from './util.js';

const DEF = { despesas: false, acerto: 0, lucroModo: 'base', lucroHora: 25, pump: 3, colher: 15 };
export const conf = () => Object.assign({}, DEF, db.settings().precif || {});
const guarda = patch => db.saveSettings({ precif: Object.assign({}, db.settings().precif || {}, patch) });
const r2 = v => Math.round(v * 100) / 100;

// despesas gerais do mês atual (fixas, afetas à atividade e investimentos ÷ 12), como em Contabilidade › Despesas gerais
function despesasMes() {
  const p = periodOf(today()), ma = p.y * 12 + p.m;
  const L = expenses().map(x => ({ nome: x.nome, cat: x.cat, v: dIn(x, ma) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  return { mes: MS[p.m] + ' ' + p.y, L, tot: L.reduce((t, x) => t + x.v, 0) };
}
// horas de abertura por mês, pelo horário de trabalho (semana × 52 ÷ 12)
function horasAbertas() {
  const min = M.horarioSemana().reduce((t, x) => t + (x ? Math.max(0, toMin(x.fim) - toMin(x.ini)) : 0), 0);
  return min / 60 * 52 / 12;
}
// Pela agenda dos últimos 90 dias (até ontem): horas abertas reais (horário do dia sem dias fechados, feriados e bloqueios)
// e ocupação = tempo com clientes (sem faltas nem desmarcações; sobrepostas contam uma vez) ÷ horas abertas reais
export const DIAS = 90;
const junta = L => { L.sort((a, b) => a[0] - b[0]); const R = []; for (const x of L) { const u = R[R.length - 1]; if (u && x[0] <= u[1]) u[1] = Math.max(u[1], x[1]); else R.push(x.slice()); } return R; };
const soma = L => L.reduce((t, x) => t + x[1] - x[0], 0);
export function daAgenda() {
  const fim = addIso(todayIso(), -1), ini = addIso(fim, -(DIAS - 1)), porDia = {};
  for (const b of M.bookings()) if (b.data >= ini && b.data <= fim && M.active(b) && b.estado !== 'falta') (porDia[b.data] = porDia[b.data] || []).push(b);
  let aberto = 0, ocup = 0, nb = 0;
  for (let d = ini; d <= fim; d = addIso(d, 1)) {
    const hr = M.horario(d); if (!hr.aberto) continue;
    const blq = junta(M.dayBlocks(d).map(k => [Math.max(hr.ini, toMin(k.inicio)), Math.min(hr.fim, toMin(k.fim))]).filter(x => x[1] > x[0]));
    const ab = hr.fim - hr.ini - soma(blq); if (ab <= 0) continue;
    aberto += ab;
    const bs = porDia[d] || []; nb += bs.length;
    // tempo com clientes dentro do horário aberto (fora dos bloqueios)
    let oc = junta(bs.flatMap(M.partes).map(x => [Math.max(hr.ini, x.ini), Math.min(hr.fim, x.fim)]).filter(x => x[1] > x[0]));
    ocup += soma(oc) - soma(junta(oc.flatMap(o => blq.map(k => [Math.max(o[0], k[0]), Math.min(o[1], k[1])]).filter(x => x[1] > x[0]))));
  }
  if (!aberto || !nb) return null;
  return { horasMes: aberto / 60 * (365 / 12) / DIAS, ocup: Math.min(100, Math.round(ocup / aberto * 100)), nb, ini, fim };
}
export function base() {
  const c = conf(), d = despesasMes(), ag = daAgenda(), horario = horasAbertas(), abertas = ag ? ag.horasMes : horario;
  const ocupAuto = ag ? ag.ocup : 80, ocup = c.ocup > 0 ? +c.ocup : ocupAuto;
  const horas = c.horas > 0 ? +c.horas : abertas * (ocup / 100);
  const custos = d.tot + (+c.acerto || 0);
  const custoMin = c.despesas && horas > 0 ? custos / (horas * 60) : 0; // por agora, por defeito, sem despesas do salão
  const B = { c, d, ag, horario, abertas, ocup, ocupAuto, horas, custos, custoMin };
  B.alvoH = 0; // já não há serviço base: cada classe de lucro vale por si (a calculadora usa a classe escolhida)
  return B;
}
export const precoUnProd = p => S.precoUn(p);
export const itens = () => (db.settings().precif || {}).itens || [];
const guardaItens = L => guarda({ itens: L });
// Conjuntos de produtos usados juntos (ex.: styling); juntam-se a um serviço como uma linha { kitId, q } (q = vezes)
export const kits = () => (db.settings().precif || {}).kits || [];
const guardaKits = L => guarda({ kits: L });
const kitDe = id => kits().find(k => k.id === id);
export const kitCusto = (k, c = conf()) => (k.prods || []).filter(x => !x.kitId).reduce((t, x) => t + linhaCusto(x, c), 0);
const usaProd = (it, pid) => (it.prods || []).some(x => x.productId === pid || (x.kitId && ((kitDe(x.kitId) || {}).prods || []).some(y => y.productId === pid)));
// conjunto pedido pela dona: criado uma vez (id fixo, igual no Mac e no iPhone), à procura dos produtos no stock pelo nome
const SEMENTE = { id: 'kit-styling-liso', nome: 'Styling básico liso', prods: [
  ['One United Redken', [['one', 'united']], 1.5], ['Spray Osis Body', [['osis', 'body']], 1.5], ['Laca Freeze', [['laca', 'freeze'], ['freeze']], 2],
  ['Spray brilho Subrina', [['subrina', 'brilho'], ['subrina', 'shine'], ['subrina', 'spray']], 1], ['Sérum Oil Reflections', [['oil', 'reflection']], 0.5]] };
// ml (≈ g) estimados numa utilização de styling num cabelo médio (a dona pode mudar)
export function estML(p) {
  const n = norm(p.nome + ' ' + (p.cat || ''));
  return /serum|oleo|oil|elixir/.test(n) ? 0.5 : /laca|freeze|fix/.test(n) ? 2 : /mousse|espuma/.test(n) ? 3 : /cera|pasta|pomada/.test(n) ? 1 : /gel\b/.test(n) ? 3 : /brilho|shine/.test(n) ? 1 : /protet|termic/.test(n) ? 2 : 1.5;
}
function acha(alts) { const P = S.products(); for (const w of alts) { const p = P.find(p => { const t = norm(p.nome + ' ' + S.catKey(p)); return w.every(x => t.includes(x)); }); if (p) return p; } return null; }
function semeiaKits() {
  const pc = db.settings().precif || {}; if (!S.products().length) return;
  let k = (pc.kits || []).find(x => x.id === SEMENTE.id);
  // versão anterior: produtos em «utilização» → ml estimados
  if (k && !k.v) { k = Object.assign({}, k, { v: 2, prods: k.prods.map(x => { const pp = db.get('products', x.productId); return x.un === 'uso' && pp ? { productId: x.productId, q: (SEMENTE.prods.find(z => acha(z[1]) === pp) || [])[2] || estML(pp), un: 'ml' } : x; }) }); guardaKits(pc.kits.map(x => (x.id === k.id ? k : x))); }
  if (pc.kits && (!k || !(k.falta || []).length)) return;
  const prods = k ? k.prods.slice() : [], falta = [];
  for (const [n, alts, mlU] of SEMENTE.prods) { if (k && !k.falta.includes(n)) continue; const p = acha(alts); if (p && !prods.some(y => y.productId === p.id)) prods.push({ productId: p.id, q: mlU, un: 'ml' }); else if (!p) falta.push(n); }
  if (!k) guardaKits([{ id: 'kit-lavagem', v: 2, nome: 'Lavagem', prods: [] }, { id: SEMENTE.id, v: 2, nome: SEMENTE.nome, prods, falta }]);
  else if (falta.length !== k.falta.length) guardaKits(pc.kits.map(x => (x.id === k.id ? Object.assign({}, k, { prods, falta }) : x)));
}
// tamanho da embalagem em g/ml: do campo «Tamanho» do produto (ex.: «60 ml», «1 L», «500gr»), senão do nome
export function tamNum(p) {
  for (const t of [p && p.tam, p && p.nome]) {
    const m = String(t || '').match(/(\d+(?:[.,]\d+)?)\s*(ml|gr|g|kg|lt|l)\b/i) || (t === (p && p.tam) ? String(t || '').match(/^\s*(\d+(?:[.,]\d+)?)\s*$/) : null);
    if (m) { const v = parseFloat(m[1].replace(',', '.')) * (/^(kg|l|lt)$/i.test(m[2] || '') ? 1000 : 1); if (v > 0) return v; }
  }
  return 0;
}
export const UN = { g: 'g', ml: 'ml', pump: 'pump', colher: 'colher de sopa', uso: 'utilização' };
// ml (≈ g) de uma unidade
export function fator(p, un, c = conf()) { return un === 'pump' ? (+(p && p.pumpMl) || +c.pump || 3) : un === 'colher' ? (+c.colher || 15) : 1; }
// unidade por defeito ao juntar: champô → pump; máscara/tratamento/condicionador → colher; o resto em gramas
const STY = /laca|spray|protet|termic|mousse|espuma|cera|gel\b|brilho|styling|finaliz|texturiz|fixa|serum|oleo|oil\b/;
const unDef = p => { const n = norm(p.nome + ' ' + (p.cat || '')); return STY.test(n) ? 'ml' : /champ|shamp/.test(n) ? 'pump' : /mascar|tratament|condicion|amaciad|mask/.test(n) ? 'colher' : 'g'; };
// Utilizações por embalagem pelos registos: embalagens gastas (consumos do último ano) ÷ serviços feitos desde o 1.º consumo
// que levam este produto na precificação (a embalagem em uso conta meia)
export function estimaUsos(p) {
  const ini = addIso(todayIso(), -365), fim = addIso(todayIso(), -1);
  const cs = db.all('consumptions').filter(c => c.data >= ini && c.data <= fim);
  let n = 0, d0 = null;
  for (const c of cs) for (const i of c.items || []) if (i.productId === p.id && +i.q > 0) { n += +i.q; if (!d0 || c.data < d0) d0 = c.data; }
  if (!n) return null;
  const its = itens().filter(it => usaProd(it, p.id));
  const casa = i => its.some(it => (it.sid && i.serviceId === it.sid) || (it.nome && norm(i.nome || '') && (norm(i.nome).includes(norm(it.nome)) || norm(it.nome).includes(norm(i.nome)))));
  let serv = 0;
  for (const b of M.bookings()) if (b.data >= d0 && b.data <= fim && M.active(b) && b.estado !== 'falta') serv += (b.items || []).filter(casa).length;
  if (!serv) return { n, d0, serv: 0, usos: 0 };
  return { n, d0, serv, usos: Math.max(1, Math.round(serv / Math.max(0.5, n - 0.5))) };
}
export function linhaCusto(x, c = conf()) {
  if (x.man) return +x.custo || 0;
  if (x.svc) { const sv = svcDe(x.svc); return sv && x.q !== '' && x.q != null ? (+x.q || 0) * prodDe(sv, c) : 0; }
  if (x.kitId) { const k = kitDe(x.kitId); return k && x.q !== '' && x.q != null ? (+x.q || 0) * kitCusto(k, c) : 0; }
  const p = db.get('products', x.productId); if (!p || x.q === '' || x.q == null) return 0;
  if (x.un === 'uso') return +p.usos > 0 ? (+x.q || 0) * precoUnProd(p) / +p.usos : 0;
  const t = tamNum(p); return t > 0 ? (+x.q || 0) * fator(p, x.un, c) / t * precoUnProd(p) : 0;
}
const falta = x => { if (x.svc) { const sv = svcDe(x.svc); return !sv ? 'serviço' : !(+x.q > 0) ? 'quantidade' : ''; } if (x.man) return +x.custo > 0 ? '' : 'valor'; if (x.kitId) { const k = kitDe(x.kitId); return !k ? 'etapa' : (k.prods || []).some(y => falta(y)) ? 'dados no conjunto' : !(+x.q > 0) ? 'quantidade' : ''; } const p = db.get('products', x.productId); return !p ? '' : x.un === 'uso' ? (!(+p.usos > 0) ? 'nº de usos' : !precoUnProd(p) ? 'preço' : !(+x.q > 0) ? 'quantidade' : '') : !tamNum(p) ? 'tamanho' : !precoUnProd(p) ? 'preço' : x.q === '' || x.q == null || !(+x.q > 0) ? 'quantidade' : ''; };
// tempo hands on: escrito no serviço, ou (balayages…) a soma dos minutos das etapas juntas a ele (× vezes)
// hands on do serviço = Σ minutos das etapas (o da etapa, ou o estimado nessa linha do serviço `x.min` se a etapa não tiver) × vezes
//   + «tempo acessório» (`it.min`, entre processos, no fim das etapas; sem etapas é o hands on todo)
// serviço dentro de serviço (como etapa): { svc: id do outro serviço da lista, q } → produtos e tempo dele × vezes
// (fundo limitado para um serviço que se inclua a si próprio, direta ou indiretamente)
const svcDe = id => itens().find(x => x.id === id);
let fundo = 0;
const comFundo = (f, zero) => { if (fundo > 6) return zero; fundo++; try { return f(); } finally { fundo--; } };
export const prodDe = (it, c = conf()) => comFundo(() => (it.prods || []).reduce((t, x) => t + linhaCusto(x, c), 0), 0);
export const minLinha = x => { if (x.svc) { const sv = svcDe(x.svc); return sv ? comFundo(() => minDe(sv), 0) : 0; } const kt = kitDe(x.kitId) || {}; return +kt.min > 0 ? +kt.min : +x.min || 0; };
export const temEtapas = it => (it.prods || []).some(x => x.kitId || x.svc);
export const minEtapas = it => (it.prods || []).reduce((t, x) => (x.kitId || x.svc ? t + minLinha(x) * (+x.q || 0) : t), 0);
export const minDe = it => minEtapas(it) + (+it.min || 0);
// versão anterior: «tempo escrito» global ou «tempo por etapas» → passa a etapas + outro tempo, mantendo o total
function acertaTempos() {
  const L = itens(); if (!L.some(it => !it.vt)) return;
  guardaItens(L.map(it => { if (it.vt) return it; const n = Object.assign({}, it, { vt: 2 }), e = minEtapas(it);
    if (it.tEtapas) n.min = 0; else if (e && +it.min) n.min = Math.max(0, +it.min - e);
    delete n.tEtapas; return n; }));
}
export function calcula(it, B = base()) {
  const c = B.c, min = minDe(it), prod = prodDe(it, c), tempo = min * B.custoMin, custo = tempo + prod;
  const preco = custo + B.alvoH * min / 60, atual = +it.preco || 0;
  return { min, prod, tempo, custo, atual, lucro: atual - custo, lucroH: min > 0 ? (atual - custo) / (min / 60) : 0, preco, sug: Math.ceil(preco * 2 - 1e-9) / 2 };
}

// produto fora do stock, escrito à mão, com valor estimado por vez: { man: true, nome, custo }
function svcRow(x, k, c, ml) {
  const sv = svcDe(x.svc), f = falta(x);
  return `<div class="pr-p" data-k="${k}"><div class="pr-pn"><b>${h(sv ? sv.nome : 'Serviço tirado da lista')}</b><small>serviço${sv ? ` · ${minDe(sv)} min · produtos ${eur(prodDe(sv, c))}` : ''}</small></div>
    <div class="pr-pq"><input data-q inputmode="decimal" value="${x.q === '' || x.q == null ? '' : ml(x.q)}" placeholder="1" aria-label="Vezes"><span class="pr-x">vez${+x.q === 1 ? '' : 'es'}</span>
    <span class="pr-pc">${f ? `<i class="pr-dn">falta ${f}</i>` : eur(linhaCusto(x, c))}</span><button class="icon-btn sm" data-pdel aria-label="Tirar serviço">${icon('x', 14)}</button></div></div>`;
}
function manRow(x, k, c) {
  return `<div class="pr-p" data-k="${k}"><div class="pr-pn"><b>${h(x.nome)}</b><small>fora do stock · valor estimado por vez</small></div>
    <div class="pr-pq"><input data-cu inputmode="decimal" value="${+x.custo > 0 ? money(x.custo) : ''}" placeholder="0,00" aria-label="Valor estimado"><span class="pr-x">€</span>
    <span class="pr-pc">${falta(x) ? '<i class="pr-dn">falta valor</i>' : eur(linhaCusto(x, c))}</span><button class="icon-btn sm" data-pdel aria-label="Tirar produto">${icon('x', 14)}</button></div></div>`;
}
function kitRow(x, k, c, ml) {
  const kt = kitDe(x.kitId), f = falta(x);
  return `<div class="pr-p" data-k="${k}"><div class="pr-pn">${kt ? `<button class="link pr-abk" data-abk="${kt.id}">${h(kt.nome)} ›</button>` : '<b>Etapa apagada</b>'}<small>etapa${kt ? ' · ' + (kt.prods || []).length + ((kt.prods || []).length === 1 ? ' produto · ' : ' produtos · ') + eur(kitCusto(kt, c)) + ' por vez' : ''}</small></div>
    ${kt ? (+kt.min > 0 ? `<small class="muted">${kt.min} min (da etapa)</small>` : `<label class="pr-tam">Tempo estimado <input data-km inputmode="numeric" value="${+x.min > 0 ? x.min : ''}" placeholder="0"> min</label>`) : ''}
    <div class="pr-pq"><input data-q inputmode="decimal" value="${x.q === '' || x.q == null ? '' : ml(x.q)}" placeholder="1" aria-label="Vezes"><span class="pr-x">vez${+x.q === 1 ? '' : 'es'}</span>
    <span class="pr-pc">${f ? `<i class="pr-dn">falta ${f}</i>` : eur(linhaCusto(x, c))}</span><button class="icon-btn sm" data-pdel aria-label="Tirar etapa">${icon('x', 14)}</button></div></div>`;
}
function prodsHtml(it, c, ml, comKits) {
  return `<div class="pr-prods">${(it.prods || []).map((x, k) => { if (x.svc) return svcRow(x, k, c, ml); if (x.man) return manRow(x, k, c); if (x.kitId) return kitRow(x, k, c, ml); const p = db.get('products', x.productId), f = falta(x), un = p ? precoUnProd(p) : 0, t = p ? tamNum(p) : 0;
          return `<div class="pr-p" data-k="${k}"><div class="pr-pn"><b>${h(p ? p.nome : 'Produto apagado')}</b><small>${p ? (un ? eur(un) : 'sem preço') + (t ? ' / ' + ml(t) + ' ml' : '') : ''}${x.un === 'pump' || x.un === 'colher' ? ` · 1 ${UN[x.un]} = ${ml(fator(p, x.un, c))} ml` : ''}</small>
            ${p && x.un === 'uso' ? (() => { const e = estimaUsos(p), dd = d => d.split('-').reverse().slice(0, 2).join('/');
              return `<label class="pr-tam">1 embalagem dá para <input data-usos inputmode="numeric" value="${+p.usos > 0 ? p.usos : ''}" placeholder="${e && e.usos ? e.usos : '?'}"> usos</label>
              <small class="pr-est">${!e ? 'Sem consumos registados no último ano: escreve quantas clientes dá uma embalagem.' : !e.serv ? `${ml(e.n)} embal. gastas desde ${dd(e.d0)}, mas sem serviços feitos com este nome no precário.` : `Pelos registos: ${ml(e.n)} embal. desde ${dd(e.d0)} em ${e.serv} serviços → ~${e.usos} usos${t ? ` (≈ ${ml(Math.round(t / e.usos * 10) / 10)} ml por uso)` : ''}${+p.usos !== e.usos ? ` <button class="lnk" data-usaest="${e.usos}">Usar</button>` : ''}${e.n < 2 ? ' · ainda poucos dados' : ''}`}</small>`; })() : ''}
            ${p && !t && x.un !== 'uso' ? `<label class="pr-tam">Embalagem de <input data-tam inputmode="decimal" placeholder="ex.: 1000"> g/ml</label>` : ''}
            ${p && x.un === 'pump' ? `<label class="pr-tam">1 pump deste = <input data-pump inputmode="decimal" value="${p.pumpMl ? ml(p.pumpMl) : ''}" placeholder="${ml(c.pump)}"> ml</label>` : ''}</div>
            <div class="pr-pq"><input data-q inputmode="decimal" value="${x.q === '' || x.q == null ? '' : ml(x.q)}" placeholder="0" aria-label="Quantidade"><select data-un aria-label="Unidade">${Object.entries(UN).map(([k2, v]) => `<option value="${k2}"${x.un === k2 ? ' selected' : ''}>${v}</option>`).join('')}</select>
            <span class="pr-pc">${f ? `<i class="pr-dn">falta ${f}</i>` : eur(linhaCusto(x, c))}</span><button class="icon-btn sm" data-pdel aria-label="Tirar produto">${icon('x', 14)}</button></div></div>`; }).join('')}
          <input class="pr-ps" data-ps placeholder="${comKits ? '+ Juntar produto, etapa ou serviço…' : '+ Juntar produto do stock…'}" autocomplete="off"><div class="card res-list" data-pres hidden></div></div>`;
}
// linhas «quantidade unidade produto … custo» (lista guardada e avaliação de custos)
// cm = custo de cada minuto (só na avaliação do serviço, com «Despesas do salão: Contar»): o tempo de cada etapa/serviço
// entra no custo dessa linha
function linhasLista(prods, c, ml, cm = 0) {
  const vz = x => (x.q === '' || x.q == null ? '?' : ml(x.q)) + '× ';
  const comTempo = (x, nota) => { const mn = minLinha(x) * (+x.q || 0), pr = linhaCusto(x, c), tp = mn * cm;
    const det = mn ? (cm ? `${mn} min · produtos ${eur(pr)} + tempo ${eur(tp)}` : `${mn} min`) : 'sem tempo';
    return { det: (nota ? nota + ', ' : '') + det, v: falta(x) ? '—' : eur(pr + tp) }; };
  return (prods || []).map(x => {
    if (x.svc) { const sv = svcDe(x.svc); if (!sv) return ''; const t = comTempo(x, 'serviço'); return `<div class="li"><span>${vz(x)}${h(sv.nome)} <small class="muted">(${t.det})</small></span><span>${t.v}</span></div>`; }
    if (x.man) return `<div class="li"><span>${h(x.nome)} <small class="muted">(estimado)</small></span><span>${falta(x) ? '<i class="pr-dn">falta valor</i>' : eur(linhaCusto(x, c))}</span></div>`;
    if (x.kitId) { const kt = kitDe(x.kitId); if (!kt) return ''; const t = comTempo(x); return `<div class="li"><span>${vz(x)}<button class="link pr-abk" data-abk="${kt.id}">${h(kt.nome)} ›</button> <small class="muted">(${t.det})</small></span><span>${t.v}</span></div>`; }
    const p = db.get('products', x.productId); return p ? `<div class="li"><span>${x.q === '' || x.q == null ? '?' : ml(x.q)} ${h(UN[x.un] || 'g')} ${h(p.nome)}</span><span>${falta(x) ? `<i class="pr-dn">falta ${falta(x)}</i>` : eur(linhaCusto(x, c))}</span></div>` : '';
  }).join('');
}
// fim do cartão da etapa: custo dos produtos e, se tiver tempo, o valor desse tempo à hora de referência (+ salão, se contar)
function kitFim(k, c, B) {
  const prod = kitCusto(k, c), min = +k.min || 0;
  if (!min) return `<div class="li tot"><span>Custo de cada vez</span><span>${eur(prod)}</span></div>`;
  const h0 = c.despesas ? B.custoMin * 60 : 0, tempo = h0 * min / 60; // sem serviço base: o tempo só tem valor com o custo do salão
  if (!(h0 > 0)) return `<div class="li tot"><span>Custo de cada vez</span><span>${eur(prod)}</span></div><small class="pr-est">${min} min (entram no lucro por hora do serviço).</small>`;
  return `<div class="li"><span>Produtos</span><span>${eur(prod)}</span></div>
    <div class="li"><span>${min} min a ${eur(h0)}/h<small>custo do salão</small></span><span>${eur(tempo)}</span></div>
    <div class="li tot"><span>Preço da etapa</span><span>${eur(prod + tempo)}</span></div>`;
}
// Importar só a precificação de uma cópia de segurança completa (ex.: da app do GitHub para a nativa). Não mexe em clientes,
// marcações nem quantidades de stock. Produtos e serviços ligam-se pelo id e, se não der, pelo nome (os aparelhos podem ter
// ids diferentes). Serviços/etapas com o mesmo id ficam como no ficheiro; os que só existem aqui mantêm-se.
export function lerPrecif(data) {
  const D = data && data.app === 'salao' && data.dados, set = D && (D.settings || []).find(x => x && x.id === 'main'), pc = set && set.precif;
  if (!pc || !((pc.itens || []).length || (pc.kits || []).length)) return null;
  const lig = (store, chave) => {
    const de = new Map((D[store] || []).map(x => [x.id, x])), nm = x => norm(x.nome).trim().replace(/\s+/g, ' ');
    return id => {
      const aqui = db.get(store, id), o = de.get(id); if (aqui) return aqui; if (!o) return null;
      const L = db.all(store).filter(x => nm(x) === nm(o)), M2 = L.filter(x => norm(x[chave]) === norm(o[chave]));
      return M2.length === 1 ? M2[0] : L.length === 1 ? L[0] : null;
    };
  };
  const prodDaqui = lig('products', 'sub'), servDaqui = lig('services', 'cat'), dele = new Map((D.products || []).map(x => [x.id, x]));
  const faltam = new Set(), campos = new Map();
  const linha = x => {
    if (!x.productId) return x;
    const p = prodDaqui(x.productId), o = dele.get(x.productId);
    if (!p) { // não existe aqui: fica como produto fora do stock, à espera do valor
      const nome = o ? o.nome : 'Produto apagado'; faltam.add(nome);
      return { man: true, nome: nome + (+x.q > 0 ? ` (${money(x.q).replace(/,00$/, '')} ${UN[x.un] || 'g'})` : ''), custo: 0 };
    }
    return Object.assign({}, x, { productId: p.id });
  };
  const com = it => Object.assign({}, it, { prods: (it.prods || []).map(linha) });
  const its = (pc.itens || []).map(it => { const n = com(it); if (n.sid) { const s = servDaqui(n.sid); if (s) n.sid = s.id; else delete n.sid; } return n; });
  const ks = (pc.kits || []).map(com);
  // tamanho da embalagem, utilizações e ml por pump escritos na precificação (ficam no produto)
  for (const o of D.products || []) {
    const v = {}; for (const k of ['tam', 'usos', 'pumpMl']) if (o[k]) v[k] = o[k];
    const p = Object.keys(v).length && prodDaqui(o.id);
    if (p && Object.keys(v).some(k => p[k] !== v[k])) campos.set(p.id, v);
  }
  const mais = (novos, meus) => novos.concat(meus.filter(x => !novos.some(y => y.id === x.id)));
  return { its, ks, faltam: [...faltam], campos, precif: Object.assign({}, db.settings().precif || {}, pc, { itens: mais(its, itens()), kits: mais(ks, kits()) }) };
}
export async function gravarPrecif(r) {
  for (const [id, v] of r.campos) { const p = db.get('products', id); if (p) await db.put('products', Object.assign({}, p, v)); }
  await db.saveSettings({ precif: r.precif });
}
let foco = null; // depois de juntar um produto, o cursor vai para a quantidade dele
// Calculadora de preços: cópia de um serviço, editável (gramas, outra marca, etapas, tempo), só neste aparelho
// (localStorage 'salao.calc'); preço sugerido = custo da cópia + lucro por hora da classe de lucro × horas da cópia
// com cliente (Ficha › Calcular preço, #/calc/<id>) cada cliente tem o seu cálculo; «Guardar na ficha» grava em client.orcs
let calc = null, calcK = null;
function abreCalc(cid) {
  const k = 'salao.calc' + (cid ? '.' + cid : ''); if (k === calcK) return; calcK = k;
  try { calc = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { calc = null; }
}
const guardaCalc = () => { try { localStorage.setItem(calcK, JSON.stringify(calc)); } catch (e) { /* sem memória: fica só nesta sessão */ } };
const arred = v => Math.ceil(v * 2 - 1e-9) / 2;
// Na calculadora entram todos os serviços do precário, por categoria. Um serviço que é classe de lucro (sid) abre a cópia
// da classe (com as etapas e produtos dela); os outros (id 's:<serviceId>') começam com o preço e a duração do precário.
// Classes sem serviço no precário aparecem num grupo à parte.
const svcStd = s => ({ id: 's:' + s.id, nome: s.nome, preco: +s.preco || 0, min: +s.minCusto || +s.dur || 0, sid: s.id, vt: 2, prods: (s.custoProd || []).filter(x => +x.g > 0).map(x => ({ productId: x.productId, q: +x.g, un: 'g' })) });
const stdDe = id => { if (!id) return null; if (id.startsWith('s:')) { const s = db.get('services', id.slice(2)), g = servsG().find(x => x.id === id); return s ? Object.assign(svcStd(s), g || {}, { nome: s.nome, preco: +s.preco || 0 }) : null; } return itens().find(x => x.id === id) || null; };
// classe de lucro por defeito: a do próprio serviço, ou uma da mesma categoria, ou a primeira
function clsDe(std) {
  const L = itens(); if (!L.length || !std) return null;
  if (!std.id.startsWith('s:')) { const sv = std.sid && db.get('services', std.sid); return (sv && sv.cls && L.find(x => x.id === sv.cls)) || L.find(x => x.id === std.id); }
  const sv = db.get('services', std.sid), cat = sv && sv.cat;
  return (sv && sv.cls && L.find(x => x.id === sv.cls)) || L.find(x => x.sid === std.sid) || (cat && L.find(x => { const s2 = x.sid && db.get('services', x.sid); return s2 && s2.cat === cat; })) || L[0];
}
function calcHtml(B, c, ml, cl) {
  const L = itens(), std = calc && stdDe(calc.std), sel = v => (calc && calc.std === v ? ' selected' : '');
  const porCat = {}; M.services().filter(s => !s.zappy).forEach(s => (porCat[s.cat || 'Outros'] = porCat[s.cat || 'Outros'] || []).push(s));
  let h0 = `<div class="card pr-base"><div class="fld"><label for="pc-std">Tipo de serviço</label><select id="pc-std"><option value="">Escolhe um serviço…</option>
    ${Object.keys(porCat).map(k => `<optgroup label="${h(k)}">${porCat[k].map(s => { const cl = L.find(x => x.sid === s.id), v = cl ? cl.id : 's:' + s.id; return `<option value="${v}"${sel(v)}>${h(s.nome)} · ${eur(s.preco)}${cl ? ' · classe de lucro' : ''}</option>`; }).join('')}</optgroup>`).join('')}
    ${L.some(x => !x.sid || !db.get('services', x.sid)) ? `<optgroup label="Classes de lucro fora do precário">${L.filter(x => !x.sid || !db.get('services', x.sid)).map(x => `<option value="${x.id}"${sel(x.id)}>${h(x.nome)}</option>`).join('')}</optgroup>` : ''}</select></div></div>`;
  if (!std || !calc.it) return h0;
  // classe de lucro: dá o lucro por hora alvo (calc.cls; por defeito clsDe)
  const ref = (calc.cls && L.find(x => x.id === calc.cls)) || clsDe(std) || std;
  const it = calc.it, r0 = calcula(ref, B), r = calcula(it, B), sug = arred(r.custo + r0.lucroH * r.min / 60), pr = +it.preco || 0;
  const clsSel = L.length ? `<label class="pr-cls">Classe de lucro <select id="pc-cls">${L.map(x => `<option value="${x.id}"${x.id === ref.id ? ' selected' : ''}>${h(x.nome)} · ${eur(calcula(x, B).lucroH)}/h</option>`).join('')}</select></label>` : '';
  const lh = r.min > 0 ? (pr - r.custo) / (r.min / 60) : 0;
  return h0 + `<div class="card pr-it" data-calc="calc">
    <div class="pr-hd"><b class="pr-tit">${h(std.nome)} <small class="muted">· ${cl ? 'para ' + h(cl.nome) : 'para esta cliente'}</small></b><button class="btn sm" data-reset>Recomeçar</button></div>
    <small class="muted">Muda as quantidades, troca produtos (ex.: coloração de outra marca), junta ou tira etapas e acerta o tempo.</small>
    ${prodsHtml(it, c, ml, true)}
    <label class="pr-ac">${temEtapas(it) ? 'Tempo acessório <small class="muted">entre processos</small>' : 'Hands on'} <input data-f="min" inputmode="numeric" value="${it.min || ''}" placeholder="0"> min</label>
    <div class="pr-av"><b>Avaliação de custos</b>
      ${linhasLista(it.prods, c, ml, c.despesas ? B.custoMin : 0)}
      ${temEtapas(it) && +it.min ? `<div class="li"><span>Tempo acessório <small class="muted">(${+it.min} min)</small></span><span>${c.despesas ? eur(+it.min * B.custoMin) : '—'}</span></div>` : ''}
      <div class="li"><span>Hands on total</span><span>${r.min} min</span></div>
      <div class="li tot"><span>Custo produtos</span><span>${eur(r.prod)}</span></div>
      <div class="li"><span>Custo tempo</span><span>${c.despesas ? eur(r.tempo) : '—'}</span></div>
      <div class="li tot"><span>Custo total</span><span>${eur(r.custo)}</span></div></div>
    <div class="pr-av pr-res"><b>Quanto cobrar</b>
      ${clsSel}
      <div class="li"><span>${ref.id.startsWith("s:") ? "Preço normal" : "Classe"} «${h(ref.nome)}»<small>${eur(r0.atual)} · ${r0.min} min · custo ${eur(r0.custo)}</small></span><span>${eur(r0.lucroH)}/h</span></div>
      <div class="li tot pr-sug"><span>Devias cobrar<small>mesmo lucro por hora ${ref.id.startsWith("s:") ? "do preço normal" : "desta classe"} (arredondado a 0,50 €)</small></span><span>${eur(sug)}</span></div>
      <label class="pr-ac">Quanto cobras agora a esta cliente <input data-f="preco" inputmode="decimal" value="${pr ? money(pr) : ''}" placeholder="0,00"> €</label>
      ${pr ? `<div class="li"><span>A ${eur(pr)} ficas com</span><span class="pr-v"><b class="${lh >= r0.lucroH - 0.5 ? 'pr-up' : 'pr-dn'}">${eur(lh)}/h</b><small>${sug - pr >= 0.5 ? 'sobe ' + eur(sug - pr) : pr - sug >= 0.5 ? 'acima da classe' : 'alinhado ✓'}</small></span></div>` : ''}
      ${cl ? `<label class="pr-nt">Notas do orçamento<textarea id="pc-notas" rows="2" placeholder="Ex.: cabelo muito comprido, usei outra marca…">${h(calc.notas || '')}</textarea></label>
      <button class="btn primary pr-gd" data-gficha data-sug="${sug}" data-min="${r.min}" data-custo="${r2(r.custo)}">Guardar na ficha de ${h(cl.nome.split(' ')[0])}</button>` : ''}
    </div></div>`;
}
const viaEd = new Set(); // cartões abertos com «Editar»
export function renderPrecos(el, args = []) {
  const aba = args[0] === 'etapas' ? 'etapas' : args[0] === 'calc' ? 'calc' : args[0] === 'todos' ? 'todos' : 'serv';
  const soK = aba === 'etapas' && args[2] === 'pop' ? args[1] : ''; // abrir uma etapa num pop-up (abreEtapa)
  const cid = aba === 'calc' ? args[1] || '' : '', cl = cid ? db.get('clients', cid) : null;
  if (aba === 'calc') abreCalc(cl ? cid : '');
  semeiaKits(); acertaTempos();
  const B = base(), c = B.c, L = itens();
  const ml = v => money(v).replace(/,00$/, '');
  el.innerHTML = aba === 'calc'
    ? args[2] === 'pop' ? `${cl ? `<p class="muted">Para ${h(cl.nome)}</p>` : ''}${calcHtml(B, c, ml, cl)}` : `<header class="scr-hd"><div class="ttl"><h1>Calculadora de preços</h1><p class="sub">${cl ? 'Para ' + h(cl.nome) + ' · ' : ''}Orçamento a partir de qualquer serviço</p></div></header>${cl ? `<a class="back" href="#/cliente/${cl.id}">‹ Ficha de ${h(cl.nome)}</a>` : ''}${calcHtml(B, c, ml, cl)}`
    : aba === 'todos'
    ? `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">Todos os serviços do precário: custo, lucro por hora e comparação com a classe de lucro</p></div></header>
    <div class="chips pr-tabs"><a class="chip" href="#/precos">Classes de lucro</a><a class="chip" href="#/etapas">Etapas</a><a class="chip on" href="#/precserv">Serviços</a></div>
    ${(() => { const SL = servsLista(), porCat = {}; M.services().filter(sv => !sv.zappy).forEach(sv => { const cl = L.find(x => x.sid === sv.id), it = cl || SL.find(x => x.sid === sv.id); if (it) (porCat[sv.cat || 'Outros'] = porCat[sv.cat || 'Outros'] || []).push(cl ? itemCard(cl, B, c, ml) : itemCard(it, B, c, ml, sv)); });
      return Object.keys(porCat).length ? Object.keys(porCat).map(k => `<h3 class="pr-cat">${h(k)}</h3>${porCat[k].join('')}`).join('') : '<p class="muted">Ainda não há serviços no precário (Menu › Serviços).</p>'; })()}`
    : aba === 'etapas'
    ? `${soK ? '' : `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">${aba === 'etapas' ? 'Produtos gastos em cada etapa (lavagem, styling…)' : 'Classes de lucro: serviços que servem de referência de lucro por hora aos outros'}</p></div></header>
    <div class="chips pr-tabs"><a class="chip${aba === 'etapas' ? '' : ' on'}" href="#/precos">Classes de lucro</a><a class="chip${aba === 'etapas' ? ' on' : ''}" href="#/etapas">Etapas</a><a class="chip" href="#/precserv">Serviços</a></div>
    <p class="muted">Cada etapa (lavagem, styling…) tem os produtos que gastas nela. Não são serviços: juntam-se a um serviço em Serviços, na pesquisa «+ Juntar produto ou etapa» desse serviço.</p>`}
    ${(soK ? kits().filter(k => k.id === soK) : kits()).map(k => { const usos = itens().filter(it => (it.prods || []).some(x => x.kitId === k.id)).length, emN = usos ? `<small class="muted">Em ${usos} serviço${usos > 1 ? 's' : ''} da precificação</small>` : '';
      return k.ok && !soK ? `<div class="card pr-kit pr-ok" data-kit="${k.id}">
      <div class="pr-hd"><b class="pr-tit">${h(k.nome)}</b><button class="btn sm" data-ed>Editar</button></div>
      <div class="pr-av">${linhasLista(k.prods, c, ml) || '<p class="muted">Sem produtos</p>'}
      ${kitFim(k, c, B)}</div>${emN}</div>`
      : `<div class="card pr-kit" data-kit="${k.id}">
      <div class="pr-hd"><input class="pr-nome" data-f="nome" value="${h(k.nome)}" aria-label="Nome da etapa"><button class="icon-btn sm" data-rm aria-label="Apagar etapa">${icon('x', 16)}</button></div>
      <div class="pr-pm"><label>Tempo <input data-f="min" inputmode="numeric" value="${k.min || ''}" placeholder="—"> min</label><small class="muted">só se fizer sentido</small></div>
      ${(k.falta || []).length ? `<small class="pr-est pr-dn">Não encontrei no stock: ${h(k.falta.join(', '))}. Junta à mão abaixo (ou junta o produto ao stock).</small>` : ''}
      ${k.id === 'kit-styling-liso' ? '<small class="pr-est">Quantidades em ml por utilização, estimadas para um cabelo médio. Muda se gastares mais ou menos.</small>' : ''}
      ${prodsHtml(k, c, ml, false)}
      ${kitFim(k, c, B)}${emN}
      <button class="btn primary pr-gd" data-gd>Guardar</button></div>`; }).join('')}
    ${soK ? '' : `<div class="card pr-add"><input id="pr-nk" placeholder="+ Nova etapa (escreve o nome)…" autocomplete="off"></div>
    <div class="card pr-base"><b>Conversões</b>
      <div class="li in"><label for="pr-cl">1 colher de sopa</label><span><input id="pr-cl" inputmode="decimal" value="${ml(c.colher)}"> ml</span></div>
      <div class="li in"><label for="pr-pp">1 pump<small>por defeito; cada produto pode ter o seu</small></label><span><input id="pr-pp" inputmode="decimal" value="${ml(c.pump)}"> ml</span></div>
      <small class="muted">Gramas e ml contam igual (em cremes, máscaras e champôs a diferença é pequena). Para acertar um pump: carrega 5 vezes para uma colher de sopa (15 ml) e vê quantas enche.</small></div>`}`
    : `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">${aba === 'etapas' ? 'Produtos gastos em cada etapa (lavagem, styling…)' : 'Classes de lucro: serviços que servem de referência de lucro por hora aos outros'}</p></div></header>
    <div class="chips pr-tabs"><a class="chip${aba === 'etapas' ? '' : ' on'}" href="#/precos">Classes de lucro</a><a class="chip${aba === 'etapas' ? ' on' : ''}" href="#/etapas">Etapas</a><a class="chip" href="#/precserv">Serviços</a></div>
    <div class="card pr-add"><label for="pr-nv"><b>Juntar classe de lucro</b></label><input id="pr-nv" placeholder="Do precário ou escreve um novo…" autocomplete="off"><div class="card res-list" data-nvres hidden></div></div>
    ${L.length ? '' : '<p class="muted">A lista está vazia. Junta serviços acima: do precário (vêm com o preço e a duração) ou escritos à mão.</p>'}
    ${L.map(it => itemCard(it, B, c, ml)).join('')}
    <div class="card pr-base"><b>Conversões</b>
      <div class="li in"><label for="pr-cl">1 colher de sopa</label><span><input id="pr-cl" inputmode="decimal" value="${ml(c.colher)}"> ml</span></div>
      <div class="li in"><label for="pr-pp">1 pump<small>por defeito; cada produto pode ter o seu</small></label><span><input id="pr-pp" inputmode="decimal" value="${ml(c.pump)}"> ml</span></div>
      <small class="muted">Gramas e ml contam igual (em cremes, máscaras e champôs a diferença é pequena). Para acertar um pump: carrega 5 vezes para uma colher de sopa (15 ml) e vê quantas enche.</small></div>
    <div class="card pr-base"><div class="fld"><label>Despesas do salão</label><div class="chips" data-dp><button class="chip${c.despesas ? '' : ' on'}" data-v="0">Não contar</button><button class="chip${c.despesas ? ' on' : ''}" data-v="1">Contar</button></div></div>
      <small class="muted">${c.despesas ? 'Conta o custo por hora do salão (renda, luz…) em cada serviço.' : 'Só conta o preço, o tempo e os produtos de cada serviço.'}</small>
    ${c.despesas ? `
      <div class="li"><span><b>Custos gerais por mês</b><small>Despesas gerais de ${h(B.d.mes)}${B.d.L.length ? '' : ' · ainda sem despesas'} · <a href="#/despesas">ver</a></small></span><span>${eur(B.d.tot)}</span></div>
      <div class="li in"><label for="pr-ac">Outros custos por mês<small>que não estão nas despesas (ex.: o teu ordenado)</small></label><span><input id="pr-ac" inputmode="decimal" value="${c.acerto ? money(c.acerto) : ''}" placeholder="0,00"> €</span></div>
      <div class="li"><span><b>Horas abertas por mês</b><small>${B.ag ? `Pela agenda dos últimos ${DIAS} dias (sem dias fechados, feriados e bloqueios)` : 'Pelo horário de trabalho'}</small></span><span>${ml(B.abertas)} h</span></div>
      <div class="li in"><label for="pr-oc">Ocupação<small>${B.ag ? 'pela agenda: ' + B.ocupAuto + ' %' : 'sem dados da agenda: 80 %'}${c.ocup > 0 ? ' · escrita à mão' : ''}</small></label><span><input id="pr-oc" inputmode="numeric" value="${c.ocup > 0 ? c.ocup : ''}" placeholder="${B.ocupAuto}"> %</span></div>
      <div class="li in"><label for="pr-hr">Horas com clientes por mês</label><span><input id="pr-hr" inputmode="decimal" value="${c.horas > 0 ? ml(c.horas) : ''}" placeholder="${ml(B.horas)}"> h</span></div>
      <div class="li tot"><span>Custo do salão por hora</span><span>${eur(B.custoMin * 60)}</span></div>` : ''}</div>`;
  const q = s => el.querySelector(s);
  const ao = (sel, k, f) => { const i = q(sel); if (i) i.onchange = () => guarda({ [k]: f(i.value) }); };
  ao('#pr-ac', 'acerto', v => Math.max(0, num(v)));
  ao('#pr-oc', 'ocup', v => (v.trim() ? Math.min(100, Math.max(1, Math.round(num(v)))) : 0));
  ao('#pr-hr', 'horas', v => Math.max(0, num(v)));
  ao('#pr-cl', 'colher', v => num(v) > 0 ? num(v) : 15);
  ao('#pr-pp', 'pump', v => num(v) > 0 ? num(v) : 3);
  if (q('[data-dp]')) q('[data-dp]').onclick = e => { const b = e.target.closest('[data-v]'); if (b) guarda({ despesas: b.dataset.v === '1' }); };
  const lm = q('[data-lm]'); if (lm) lm.onclick = e => { const b = e.target.closest('[data-m]'); if (b) guarda({ lucroModo: b.dataset.m }); };

  // juntar serviço: do precário (com preço, duração e produtos que já tenha) ou escrito à mão
  const nv = q('#pr-nv'), nvr = q('[data-nvres]');
  const juntar = it => { guardaItens(itens().concat([Object.assign({ id: db.uid(), prods: [], vt: 2 }, it)])); toast('Juntado: ' + it.nome); };
  if (nv) nv.oninput = () => {
    const t = nv.value.trim(), w = norm(t).split(/\s+/).filter(Boolean);
    const R = w.length ? M.services().filter(s => { const n = norm(s.nome + ' ' + (s.cat || '')); return w.every(x => n.includes(x)); }).slice(0, 12) : [];
    nvr.innerHTML = R.map(s => `<button class="li btnli res" data-sv="${s.id}"><span>${h(s.nome)}<small>${h(s.cat || '')} · ${eur(s.preco)} · ${+s.dur || 0} min</small></span></button>`).join('')
      + (t ? `<button class="li btnli res res-add" data-txt>${icon('plus', 16)} Juntar «${h(t)}» (escrito à mão)</button>` : '');
    nvr.hidden = !t;
  };
  if (nvr) nvr.onclick = e => {
    const b = e.target.closest('[data-sv],[data-txt]'); if (!b) return;
    if (b.dataset.sv) { const s = db.get('services', b.dataset.sv); juntar({ nome: s.nome, preco: +s.preco || 0, min: +s.minCusto || +s.dur || 0, sid: s.id, prods: (s.custoProd || []).filter(x => +x.g > 0).map(x => ({ productId: x.productId, q: +x.g, un: 'g' })) }); }
    else juntar({ nome: nv.value.trim(), preco: 0, min: 0 });
  };

  // cada serviço da lista e cada conjunto: campos, produtos
  const ligar = (card, id, getL, setL, comKits) => {
    let fechou = false; // depois de Guardar, o «change» de um campo que perde o foco já não mexe (reabria o cartão)
    const qq = s => card.querySelector(s), muda = (_, f) => !fechou && setL(getL().map(x => (x.id === id ? f(JSON.parse(JSON.stringify(x))) || x : x)));
    const dup = qq('[data-dup]'); if (dup) dup.onclick = () => { const L0 = getL(), i = L0.findIndex(x => x.id === id), cp = JSON.parse(JSON.stringify(L0[i])); cp.id = db.uid(); cp.nome += ' (cópia)'; delete cp.ok; L0.splice(i + 1, 0, cp); setL(L0.slice()); toast('Duplicado: muda o nome e as etapas'); };
    const ed = qq('[data-ed]'); if (ed) { ed.onclick = () => { viaEd.add(id); muda(id, it => { delete it.ok; return it; }); }; return; }
    // Guardar: lê o que está escrito nos campos (mesmo sem ter saído do campo) e passa a lista
    const gd = qq('[data-gd]'); let feito = false;
    if (gd) gd.onpointerdown = gd.onclick = e => { if (feito) return; feito = true; e.preventDefault();
      muda(id, it => {
        card.querySelectorAll('[data-f]').forEach(i => { it[i.dataset.f] = i.dataset.f === 'nome' ? i.value.trim() || it.nome : Math.max(0, num(i.value)); });
        card.querySelectorAll('[data-k]').forEach(row => { const x = it.prods[+row.dataset.k], qi = row.querySelector('[data-q]'), ci = row.querySelector('[data-cu]'), mi = row.querySelector('[data-km]'); if (x && mi) x.min = Math.max(0, Math.round(num(mi.value))); if (x && qi) x.q = qi.value.trim() ? Math.max(0, num(qi.value)) : x.q; if (x && ci) x.custo = Math.max(0, num(ci.value)); });
        it.ok = true; return it; }); fechou = true; };
    // aberto com «Editar»: tocar fora do cartão guarda e fecha (como o botão Guardar)
    if (gd && viaEd.has(id)) fora(card, () => card.isConnected, () => { viaEd.delete(id); gd.click(); });
    card.querySelectorAll('[data-f]').forEach(i => (i.onchange = () => muda(id, it => { it[i.dataset.f] = i.dataset.f === 'nome' ? i.value.trim() || it.nome : Math.max(0, num(i.value)); return it; })));
    const rmb = qq('[data-rm]'); if (rmb) rmb.onclick = async () => { const it = getL().find(x => x.id === id); if (await confirmBox(comKits ? 'Tirar «' + it.nome + '» da lista da precificação? (o precário não muda)' : 'Apagar a etapa «' + it.nome + '»? (sai dos serviços onde estiver)', comKits ? 'Tirar' : 'Apagar', true)) setL(getL().filter(x => x.id !== id)); };
    card.querySelectorAll('[data-k]').forEach(row => {
      const k = +row.dataset.k, r = s => row.querySelector(s);
      const km = r('[data-km]'); if (km) km.onchange = e => muda(id, it => { it.prods[k].min = Math.max(0, Math.round(num(e.target.value))); return it; });
      const cu = r('[data-cu]'); if (cu) cu.onchange = e => muda(id, it => { it.prods[k].custo = Math.max(0, num(e.target.value)); return it; });
      const rq = r('[data-q]'); if (rq) rq.onchange = e => muda(id, it => { it.prods[k].q = e.target.value.trim() ? Math.max(0, num(e.target.value)) : ''; return it; });
      const su = r('[data-un]'); if (su) su.onchange = e => muda(id, it => { it.prods[k].un = e.target.value; return it; });
      r('[data-pdel]').onclick = () => muda(id, it => { it.prods.splice(k, 1); return it; });
      const pid = getL().find(x => x.id === id).prods[k].productId;
      const tm = r('[data-tam]'); if (tm) tm.onchange = () => { const p = db.get('products', pid), v = num(tm.value); if (p && v > 0) db.put('products', Object.assign(p, { tam: ml(v) + ' ml' })); };
      const pu = r('[data-usos]'); if (pu) pu.onchange = () => { const p = db.get('products', pid), v = Math.round(num(pu.value)); if (!p) return; if (v > 0) p.usos = v; else delete p.usos; db.put('products', p); };
      const ue = r('[data-usaest]'); if (ue) ue.onclick = () => { const p = db.get('products', pid); if (p) db.put('products', Object.assign(p, { usos: +ue.dataset.usaest })); };
      const pp = r('[data-pump]'); if (pp) pp.onchange = () => { const p = db.get('products', pid), v = num(pp.value); if (!p) return; if (v > 0) p.pumpMl = v; else delete p.pumpMl; db.put('products', p); };
    });
    const ps = qq('[data-ps]'), pr = qq('[data-pres]');
    ps.oninput = () => {
      const w = norm(ps.value.trim()).split(/\s+/).filter(Boolean);
      const R = w.length ? S.products().filter(p => { const t = norm(p.nome + ' ' + S.catKey(p)); return w.every(x => t.includes(x)); }).slice(0, 12) : [];
      const RK = comKits && w.length ? kits().filter(k => w.every(x => norm(k.nome + ' etapa').includes(x))) : [];
      const RS = comKits && w.length ? itens().filter(z => z.id !== id && w.every(x => norm(z.nome + ' servico').includes(x))) : [];
      pr.innerHTML = RS.map(z => `<button class="li btnli res" data-sv2="${z.id}"><span>${h(z.nome)}<small>serviço · ${minDe(z)} min · produtos ${eur(prodDe(z, c))}</small></span></button>`).join('') + RK.map(k => `<button class="li btnli res" data-kt="${k.id}"><span>${h(k.nome)}<small>etapa · ${(k.prods || []).length} produto${(k.prods || []).length === 1 ? '' : 's'} · ${eur(kitCusto(k, c))}</small></span></button>`).join('') + R.map(p => `<button class="li btnli res" data-p="${p.id}"><span>${h(p.nome)}<small>${h(S.catKey(p))}${precoUnProd(p) ? ' · ' + eur(precoUnProd(p)) : ''}${tamNum(p) ? ' / ' + ml(tamNum(p)) + ' ml' : ''}</small></span></button>`).join('') + (w.length ? `<button class="li btnli res res-add" data-man>${icon('plus', 16)} Juntar «${h(ps.value.trim())}» (fora do stock, com valor estimado)</button>` : '');
      pr.hidden = !w.length;
    };
    pr.onclick = async e => {
      const bs = e.target.closest('[data-sv2]'); if (bs) { let k = -1; muda(id, it => { it.prods = it.prods || []; it.prods.push({ svc: bs.dataset.sv2, q: 1 }); k = it.prods.length - 1; return it; }); foco = { id, k }; return; }
      const bk = e.target.closest('[data-kt]'); if (bk) { let k = -1; muda(id, it => { it.prods = it.prods || []; it.prods.push({ kitId: bk.dataset.kt, q: 1 }); k = it.prods.length - 1; return it; }); foco = { id, k }; return; }
      if (e.target.closest('[data-man]')) { const t = ps.value.trim(); let k = -1; muda(id, it => { it.prods = it.prods || []; it.prods.push({ man: true, nome: t, custo: '' }); k = it.prods.length - 1; return it; }); foco = { id, k }; return; }
      const b = e.target.closest('[data-p]'); if (!b) return; let p = db.get('products', b.dataset.p);
      if (!tamNum(p)) { await perguntaTam(p); p = db.get('products', p.id); } // não se sabe quanto vem na embalagem: pergunta
      let k = -1; muda(id, it => { it.prods = it.prods || []; it.prods.push({ productId: p.id, q: STY.test(norm(p.nome + ' ' + (p.cat || ''))) ? estML(p) : '', un: unDef(p) }); k = it.prods.length - 1; return it; }); foco = { id, k }; };
  };
  el.querySelectorAll('[data-it]').forEach(card => card.dataset.it.startsWith('s:') ? ligar(card, card.dataset.it, servsLista, guardaServs, true) : ligar(card, card.dataset.it, itens, guardaItens, true));
  el.querySelectorAll('[data-kit]').forEach(card => ligar(card, card.dataset.kit, kits, guardaKits, false));
  // calculadora
  const rc = () => renderPrecos(el, ['calc', cl ? cid : '', args[2] || '']);
  // «quanto cobras agora»: com cliente, o preço dela para esse serviço do precário (pessoal ou do precário)
  const precoCli = sd => (cl && sd.sid && db.get('services', sd.sid) ? M.priceFor(cl.id, sd.sid, cl.famId).preco : 0);
  const novaCalc = id => { const sd = stdDe(id); calc = sd ? { std: id, it: Object.assign(JSON.parse(JSON.stringify(sd)), { id: 'calc', preco: precoCli(sd) }) } : null; if (calc) delete calc.it.ok; guardaCalc(); rc(); };
  const gf = q('[data-gficha]'); if (gf) gf.onclick = () => { const c2 = db.get('clients', cid), sd = stdDe(calc.std); if (!c2 || !sd) return;
    c2.orcs = [{ id: db.uid(), em: todayIso(), nome: sd.nome, sug: +gf.dataset.sug, preco: +calc.it.preco || 0, min: +gf.dataset.min, custo: +gf.dataset.custo, ...((q('#pc-notas').value || '').trim() ? { notas: q('#pc-notas').value.trim() } : {}) }].concat(c2.orcs || []).slice(0, 20);
    db.put('clients', c2); toast('Guardado na ficha'); };
  const nt = q('#pc-notas'); if (nt) nt.oninput = () => { calc.notas = nt.value; guardaCalc(); };
  const ck = q('#pc-cls'); if (ck) ck.onchange = () => { calc.cls = ck.value; guardaCalc(); rc(); };
  const cs = q('#pc-std'); if (cs) cs.onchange = () => novaCalc(cs.value);
  const cr = q('[data-reset]'); if (cr) cr.onclick = () => novaCalc(calc.std);
  const cc = q('[data-calc]'); if (cc) ligar(cc, 'calc', () => [calc.it], L2 => { calc.it = L2[0]; guardaCalc(); setTimeout(rc); }, true);
  const nk = q('#pr-nk'); if (nk) nk.onchange = () => { const t = nk.value.trim(); if (t) guardaKits(kits().concat([{ id: db.uid(), nome: t, prods: [] }])); };
  if (foco) { const f = foco; foco = null; requestAnimationFrame(() => { const i = el.querySelector(`[data-it="${f.id}"] [data-k="${f.k}"] :is([data-q],[data-cu]), [data-calc="${f.id}"] [data-k="${f.k}"] :is([data-q],[data-cu]), [data-kit="${f.id}"] [data-k="${f.k}"] :is([data-q],[data-cu])`); if (i) { i.focus(); i.scrollIntoView({ block: 'center' }); } }); }
}

// Cartão de um serviço da precificação (classe de lucro, ou serviço do precário com sv)
function itemCard(it, B, c, ml, sv) {
      const r = calcula(it, B); // cada classe de lucro vale por si: sem serviço base nem comparação
      const av = `        <div class="pr-av"><b>Avaliação de custos</b>
          ${linhasLista(it.prods, c, ml, c.despesas ? B.custoMin : 0)}
          ${temEtapas(it)
            ? `${+it.min ? `<div class="li"><span>Tempo acessório <small class="muted">(${+it.min} min entre processos)</small></span><span>${c.despesas ? eur(+it.min * B.custoMin) : '—'}</span></div>` : ''}
          <div class="li"><span>Hands on total</span><span>${r.min || 0} min</span></div>`
            : `<div class="li"><span>${r.min || 0} minutos hands on</span><span>${c.despesas ? eur(r.tempo) : '—'}</span></div>`}
          <div class="li tot"><span>Custo produtos</span><span>${eur(r.prod)}</span></div>
          <div class="li"><span>Custo tempo <small class="muted">${c.despesas ? `${r.min || 0} min a ${eur(B.custoMin * 60)}/h` : 'despesas do salão não contam'}</small></span><span>${c.despesas ? eur(r.tempo) : '—'}</span></div>
          <div class="li tot"><span>Custo total</span><span>${eur(r.custo)}</span></div>
          <div class="li tot"><span>Lucro <small>(${eur(r.atual)} − custo)</small></span><span>${eur(r.lucro)}</span></div>
          <div class="li"><span>Lucro por hora hands on</span><span class="pr-v"><b>${eur(r.lucroH)}/h</b></span></div></div>`;
      // serviço do precário (sv): nome e preço vêm do precário; no fim compara com a sua classe de lucro
      const cmp = sv ? (() => { const ref = clsDe(it); if (!ref || !r.min) return ''; const lh = calcula(ref, B).lucroH, sug = arred(r.custo + lh * r.min / 60), d = sug - r.atual;
        return `<div class="pr-av pr-res"><div class="li"><span>Classe de lucro «${h(ref.nome)}»</span><span>${eur(lh)}/h</span></div>
          <div class="li tot"><span>Devias cobrar<small>mesmo lucro por hora da classe</small></span><span class="pr-v"><b class="${Math.abs(d) < 0.5 ? 'pr-up' : d > 0 ? 'pr-dn' : 'pr-up'}">${eur(sug)}</b><small>${Math.abs(d) < 0.5 ? 'alinhado ✓' : d > 0 ? 'sobe ' + eur(d) : 'acima da classe'}</small></span></div></div>`; })() : '';
      if (it.ok) return `<div class="card pr-it pr-ok" data-it="${it.id}">
        <div class="pr-hd"><b class="pr-tit">${h(it.nome)}</b>${sv ? '' : '<button class="btn sm" data-dup>Duplicar</button>'}<button class="btn sm" data-ed>Editar</button></div>
        <small class="muted">Preço ${eur(r.atual)} · ${r.min || 0} min hands on</small>
        ${av}${cmp}</div>`;
      return `<div class="card pr-it" data-it="${it.id}">
        <div class="pr-hd">${sv ? `<b class="pr-tit">${h(it.nome)}</b>` : `<input class="pr-nome" data-f="nome" value="${h(it.nome)}" aria-label="Nome do serviço"><button class="icon-btn sm" data-rm aria-label="Tirar da lista">${icon('x', 16)}</button>`}</div>
        <div class="pr-pm">${sv ? `<span class="muted">Preço ${eur(it.preco)} <small>(do precário)</small></span>` : `<label>Preço <input data-f="preco" inputmode="decimal" value="${it.preco ? money(it.preco) : ''}" placeholder="0,00"> €</label>`}${temEtapas(it) ? '' : `<label>Hands on <input data-f="min" inputmode="numeric" value="${it.min || ''}" placeholder="0"> min</label>`}</div>
        ${prodsHtml(it, c, ml, true)}
        ${temEtapas(it) ? `<label class="pr-ac">Tempo acessório <small class="muted">entre processos</small> <input data-f="min" inputmode="numeric" value="${it.min || ''}" placeholder="0"> min</label>
        <div class="pr-me">Hands on total <b>${minDe(it)} min</b><small class="muted">= etapas ${minEtapas(it)} + tempo acessório ${+it.min || 0}</small></div>` : ''}
        ${av}${cmp}
        <button class="btn primary pr-gd" data-gd>Guardar</button>
      </div>`;
}

// Aba «Serviços»: todos os serviços do precário com os mesmos cálculos. Os que são classe de lucro usam a classe;
// os outros guardam-se em precif.servs = [{id:'s:<serviceId>', sid, min, prods, ok}] (nome e preço vêm sempre do precário).
export const servsG = () => (db.settings().precif || {}).servs || [];
// só se guardam os que mudaram em relação ao que vem do precário (assim a duração do precário continua a valer nos outros)
const guardaServs = L => guarda({ servs: L.map(x => { const y = Object.assign({}, x); delete y.preco; delete y.nome; delete y.mexido; return y; }).filter(y => {
  const s = db.get('services', y.sid), d = s ? Object.assign(svcStd(s), { ok: true }) : null; return !d || JSON.stringify([+y.min || 0, y.prods || [], !!y.ok]) !== JSON.stringify([+d.min || 0, d.prods, true]); }) });
function servsLista() {
  const G = servsG(); return M.services().filter(s => !s.zappy && !itens().some(x => x.sid === s.id)).map(s => {
    const g = G.find(x => x.id === 's:' + s.id); return Object.assign(svcStd(s), g ? {} : { ok: true }, g || {}, { nome: s.nome, preco: +s.preco || 0, mexido: true }); });
}

// Abrir e editar uma etapa num pop-up (tocar no nome da etapa num serviço, na calculadora ou na avaliação de custos)
export function abreEtapa(kid) {
  if (!kitDe(kid)) return;
  const pn = sheet(sheetHead('Etapa') + '<div class="et-pop"></div>', { wide: true, onClose: () => off() });
  const box = pn.querySelector('.et-pop'), draw = () => { if (!kitDe(kid)) { pn.close(); return; } renderPrecos(box, ['etapas', kid, 'pop']);
    const gd = box.querySelector('[data-gd]'); if (gd) gd.addEventListener('click', () => setTimeout(() => pn.close(), 30)); };
  const off = db.onChange(draw); draw();
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-abk]'); if (!b) return; e.preventDefault(); e.stopPropagation(); abreEtapa(b.dataset.abk); }, true);

// Pergunta quanto vem na embalagem (quando o produto não tem tamanho no stock nem no nome); grava em product.tam
function perguntaTam(p) {
  return new Promise(res => {
    let feito = false;
    const pn = sheet(sheetHead('Quanto vem na embalagem?') + `<div class="form"><p><b>${h(p.nome)}</b><br><small class="muted">${h(S.catKey(p))}</small></p>
      <div class="row2"><div class="fld"><label for="pt-v">Quantidade</label><input id="pt-v" inputmode="decimal" placeholder="ex.: 1000" autofocus></div>
      <div class="fld"><label for="pt-u">Unidade</label><select id="pt-u"><option value="ml">ml</option><option value="g">g</option><option value="L">L</option><option value="kg">kg</option></select></div></div>
      <button class="btn primary big" data-ok>Guardar</button><button class="link" data-close>Não sei agora</button></div>`, { onClose: () => { if (!feito) res(false); } });
    pn.querySelector('[data-ok]').onclick = async () => {
      const v = num(pn.querySelector('#pt-v').value), u = pn.querySelector('#pt-u').value;
      if (!(v > 0)) { toast('Escreve quanto vem na embalagem'); return; }
      await db.put('products', Object.assign(p, { tam: money(v).replace(/,00$/, '') + ' ' + u })); feito = true; toast('Guardado no produto: ' + p.tam); res(true); pn.close();
    };
  });
}
