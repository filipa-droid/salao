// Precificação: preço que cada serviço deve ter, a partir dos custos gerais (despesas da app), das horas de trabalho,
// dos produtos gastos (do stock) e do lucro que se quer.
// settings.precif = { ocup? (à mão; sem ela = a da agenda), horas?, acerto, lucroModo: 'base' (cada categoria tem o seu serviço de referência)|'hora', lucroHora,
//   pump (ml por pump, por defeito), colher (ml por colher de sopa), itens: lista própria de serviços a precificar }
// item = { id, nome, preco, min, sid? (serviço do precário), cat? (só sem sid), todos? (não é standard), ref? (referência da categoria), incl?, prods: [{ productId, q, un: 'g'|'ml'|'pump'|'colher' }] }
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
export const conf = () => Object.assign({}, DEF, db.settings().precif || {}, { despesas: true }); // o custo do salão por hora conta sempre
const guarda = patch => db.saveSettings({ precif: Object.assign({}, db.settings().precif || {}, patch) });
const r2 = v => Math.round(v * 100) / 100;

// despesas gerais do mês atual (fixas, afetas à atividade e investimentos ÷ 12), como em Contabilidade › Despesas gerais
// o ordenado da dona não entra no custo do salão (o lucro por hora é o que ela ganha): por defeito ficam de fora as despesas
// com ordenado/salário/vencimento no nome; em Definições cada despesa pode passar a contar ou não (`precif.desp = {id: true|false}`)
const ORD = /ordenado|sal[aá]rio|vencimento|remunera/i;
export const contaDesp = x => { const o = ((db.settings().precif || {}).desp || {})[x.id]; return o === undefined ? !ORD.test(x.nome || '') : !!o; };
function despesasMes() {
  const p = periodOf(today()), ma = p.y * 12 + p.m;
  const L = expenses().map(x => ({ id: x.id, nome: x.nome, cat: x.cat, v: dIn(x, ma), conta: contaDesp(x) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  return { mes: MS[p.m] + ' ' + p.y, L, tot: L.reduce((t, x) => t + (x.conta ? x.v : 0), 0), fora: L.reduce((t, x) => t + (x.conta ? 0 : x.v), 0) };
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
// Horário do salão para as contas, em semanas alternadas (precif.semanas = [semana A, semana B], cada uma {1..6: 'HH:MM-HH:MM'};
// 0 = domingo). Por defeito o que a dona disse: A ter–sex 10:30–18:00, sáb 09:00–15:00; B ter–sex 10:30–20:30, sáb 09:00–20:00.
export const SEM_DEF = [{ 2: '10:30-18:00', 3: '10:30-18:00', 4: '10:30-18:00', 5: '10:30-18:00', 6: '09:00-15:00' },
  { 2: '10:30-20:30', 3: '10:30-20:30', 4: '10:30-20:30', 5: '10:30-20:30', 6: '09:00-20:00' }];
const minTxt = t => { const m = /^\s*(\d{1,2})[:h.]?(\d{2})?\s*[-–a]\s*(\d{1,2})[:h.]?(\d{2})?\s*$/.exec(t || ''); return m ? Math.max(0, (+m[3] * 60 + +(m[4] || 0)) - (+m[1] * 60 + +(m[2] || 0))) : 0; };
export const horasSemana = sem => Object.values(sem || {}).reduce((t, x) => t + minTxt(x), 0) / 60;
// horas abertas por mês = média das semanas × 52 ÷ 12
export const horasSalao = (c = conf()) => { const S2 = c.semanas || SEM_DEF; return S2.reduce((t, w) => t + horasSemana(w), 0) / S2.length * 52 / 12; };
export function base() {
  const c = conf(), d = despesasMes(), ag = daAgenda(), horario = horasAbertas(), abertas = horasSalao(c);
  const ocupAuto = ag ? ag.ocup : 80, ocup = c.ocup > 0 ? +c.ocup : ocupAuto;
  const horas = c.horas > 0 ? +c.horas : abertas * (ocup / 100);
  const custos = d.tot + (+c.acerto || 0);
  const custoMin = c.despesas && horas > 0 ? custos / (horas * 60) : 0; // por agora, por defeito, sem despesas do salão
  const B = { c, d, ag, horario, abertas, ocup, ocupAuto, horas, custos, custoMin };
  return B;
}
// Categoria de um item: a do serviço do precário; os escritos à mão têm a sua (`cat`)
export const catDe = it => { const s = it.sid && db.get('services', it.sid); return (s ? s.cat : it.cat) || 'Outros'; };
// serviço de referência de uma categoria (`ref: true`, escolhido pela dona); cortes comparam-se com cortes, balayage com balayage
export const refDe = cat => itens().find(x => x.ref && catDe(x) === cat) || null;
// lucro por hora com que se compara: o da referência da categoria, ou o valor escrito para tudo; null = sem comparação
function alvoDe(it, B) {
  if (B.c.lucroModo === 'hora') return +B.c.lucroHora || 0;
  const rf = refDe(catDe(it)); return rf && tempoDe(rf) > 0 ? contas(rf, B).lucroH : null;
}
export const precoUnProd = p => S.precoUn(p);
export const itens = () => (db.settings().precif || {}).itens || [];
const guardaItens = L => guarda({ itens: L });
// itens sem `todos` são os standard (estrela): os que a calculadora usa. Os serviços do precário precificados pela lista
// nascem com `todos` e id fixo 'sv-' + id do serviço (igual nos dois aparelhos)
export const standards = () => itens().filter(x => !x.todos);
const fixo = it => /^sv-/.test(it.id); // ligado ao precário: o nome vem de lá
const nomeDe = it => { const sv = fixo(it) && db.get('services', it.sid); return sv ? sv.nome : it.nome; };
const prodsDoServico = s => (s.custoProd || []).filter(x => +x.g > 0).map(x => ({ productId: x.productId, q: +x.g, un: 'g' }));
const novoTodos = s => ({ id: 'sv-' + s.id, todos: true, sid: s.id, nome: s.nome, preco: +s.preco || 0, min: +s.minCusto || +s.dur || 0, vt: 2, prods: prodsDoServico(s) });
// Conjuntos de produtos usados juntos (ex.: styling); juntam-se a um serviço como uma linha { kitId, q } (q = vezes)
export const kits = () => (db.settings().precif || {}).kits || [];
// (gravar é assíncrono: só depois de gravado é que itens()/kits() trazem o novo)
const guardaKits = async L => { await guarda({ kits: L }); const I = itens(), N = I.map(acerta); if (N.some((x, i) => x !== I[i])) await guardaItens(N); };
const kitDe = id => kits().find(k => k.id === id);
// etapa de uma linha { kitId, q, kit? }: `kit` = { nome, min, prods } personalizada só para esse serviço (a original não muda)
const etapaDe = x => x.kit || kitDe(x.kitId);
export const kitCusto = (k, c = conf()) => (k.prods || []).filter(x => !x.kitId).reduce((t, x) => t + linhaCusto(x, c), 0);
const usaProd = (it, pid) => (it.prods || []).some(x => x.productId === pid || (x.kitId && ((etapaDe(x) || {}).prods || []).some(y => y.productId === pid)));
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
  if (x.kitId) { const k = etapaDe(x); return k && x.q !== '' && x.q != null ? (+x.q || 0) * kitCusto(k, c) : 0; }
  const p = db.get('products', x.productId); if (!p || x.q === '' || x.q == null) return 0;
  if (x.un === 'uso') return +p.usos > 0 ? (+x.q || 0) * precoUnProd(p) / +p.usos : 0;
  const t = tamNum(p); return t > 0 ? (+x.q || 0) * fator(p, x.un, c) / t * precoUnProd(p) : 0;
}
const falta = x => { if (x.svc) { const sv = svcDe(x.svc); return !sv ? 'serviço' : !(+x.q > 0) ? 'quantidade' : ''; } if (x.man) return +x.custo > 0 ? '' : 'valor'; if (x.kitId) { const k = etapaDe(x); return !k ? 'etapa' : (k.prods || []).some(y => falta(y)) ? 'dados no conjunto' : !(+x.q > 0) ? 'quantidade' : ''; } const p = db.get('products', x.productId); return !p ? '' : x.un === 'uso' ? (!(+p.usos > 0) ? 'nº de usos' : !precoUnProd(p) ? 'preço' : !(+x.q > 0) ? 'quantidade' : '') : !tamNum(p) ? 'tamanho' : !precoUnProd(p) ? 'preço' : x.q === '' || x.q == null || !(+x.q > 0) ? 'quantidade' : ''; };
// tempo hands on: escrito no serviço, ou (balayages…) a soma dos minutos das etapas juntas a ele (× vezes)
// hands on do serviço = Σ minutos das etapas (o da etapa, ou o estimado nessa linha do serviço `x.min` se a etapa não tiver) × vezes
//   + «tempo acessório» (`it.min`, entre processos, no fim das etapas; sem etapas é o hands on todo)
// serviço dentro de serviço (como etapa): { svc: id do outro serviço da lista, q } → produtos e tempo dele × vezes
// (fundo limitado para um serviço que se inclua a si próprio, direta ou indiretamente)
const svcDe = id => itens().find(x => x.id === id);
let fundo = 0;
const comFundo = (f, zero) => { if (fundo > 6) return zero; fundo++; try { return f(); } finally { fundo--; } };
export const prodDe = (it, c = conf()) => comFundo(() => (it.prods || []).reduce((t, x) => t + linhaCusto(x, c), 0), 0);
export const minLinha = x => { if (x.svc) { const sv = svcDe(x.svc); return sv ? comFundo(() => minDe(sv), 0) : 0; } const kt = etapaDe(x) || {}; return +kt.min > 0 ? +kt.min : +x.min || 0; };
export const temEtapas = it => (it.prods || []).some(x => x.kitId || x.svc);
export const minEtapas = it => (it.prods || []).reduce((t, x) => (x.kitId || x.svc ? t + minLinha(x) * (+x.q || 0) : t), 0);
export const minDe = it => minEtapas(it) + (+it.min || 0);
// tempo que conta nas contas = o tempo que a cliente está no salão (não o hands on): o escrito no serviço (`dur`),
// ou a duração do precário, ou (escritos à mão sem duração) a soma antiga das etapas + `min`
export const tempoDe = it => { if (+it.dur > 0) return +it.dur; const s = it.sid && db.get('services', it.sid); return s && +s.dur > 0 ? +s.dur : minDe(it); };
const tempoIn = it => { const s = it.sid && db.get('services', it.sid), pad = s && +s.dur > 0 ? +s.dur : minDe(it);
  return `<label class="pr-ac">Tempo da cliente no salão <input data-f="dur" inputmode="numeric" value="${+it.dur > 0 ? +it.dur : ''}" placeholder="${pad || 0}"> min</label>${s ? `<small class="muted">Vazio = a duração do precário (${+s.dur || 0} min), com pausas.</small>` : ''}`; };
// produtos de uma lista com as etapas e os serviços juntos espalhados (× vezes): para fazer de um serviço uma etapa personalizada
const vezes = (x, n) => (x.man ? Object.assign({}, x, { custo: (+x.custo || 0) * n }) : Object.assign({}, x, { q: x.q === '' || x.q == null ? x.q : Math.round(+x.q * n * 1000) / 1000 }));
export const plana = (L, n = 1) => comFundo(() => (L || []).flatMap(x => {
  if (x.svc) { const sv = svcDe(x.svc); return sv ? plana(sv.prods, n * (+x.q || 0)) : []; }
  if (x.kitId) { const k = etapaDe(x); return k ? plana(k.prods, n * (+x.q || 0)) : []; }
  return [vezes(JSON.parse(JSON.stringify(x)), n)];
}), []);
// `incl` = minutos totais do serviço quando esse tempo já inclui as etapas: o tempo acessório é o que sobra; 0 = as etapas somam-se
function acerta(it) {
  if (!(+it.incl > 0)) return it;
  if (!temEtapas(it)) { const n = Object.assign({}, it, { min: +it.incl }); delete n.incl; return n; }
  const m = Math.max(0, +it.incl - minEtapas(it)); return m === +it.min ? it : Object.assign({}, it, { min: m });
}
// versão anterior: «tempo escrito» global ou «tempo por etapas» → passa a etapas + outro tempo, mantendo o total
function acertaTempos() {
  const L = itens(); if (!L.some(it => !it.vt)) return;
  guardaItens(L.map(it => { if (it.vt) return it; const n = Object.assign({}, it, { vt: 2 }), e = minEtapas(it);
    if (it.tEtapas) n.min = 0; else if (e && +it.min) n.min = Math.max(0, +it.min - e);
    delete n.tEtapas; return n; }));
}
function contas(it, B) {
  const min = tempoDe(it), prod = prodDe(it, B.c), tempo = min * B.custoMin, custo = tempo + prod, atual = +it.preco || 0;
  return { min, prod, tempo, custo, atual, lucro: atual - custo, lucroH: min > 0 ? (atual - custo) / (min / 60) : 0 };
}
// alvo null = ainda sem referência: não há «para igualar» nem cores
export function calcula(it, B = base()) {
  const r = contas(it, B), alvo = alvoDe(it, B), v = alvo == null || !r.min ? null : r.lucroH >= alvo - 0.5;
  return Object.assign(r, { alvo, cls: v == null ? '' : v ? 'pr-up' : 'pr-dn', sug: alvo == null ? 0 : arred(r.custo + alvo * r.min / 60) });
}

// produto fora do stock, escrito à mão, com valor estimado por vez: { man: true, nome, custo }
function svcRow(x, k, c, ml) {
  const sv = svcDe(x.svc), f = falta(x);
  return `<div class="pr-p" data-k="${k}"><div class="pr-pn">${sv ? `<button class="link pr-abre" data-abre>${h(nomeDe(sv))}</button>` : '<b>Serviço tirado da lista</b>'}<small>serviço${sv ? ` · ${minDe(sv)} min · produtos ${eur(prodDe(sv, c))}` : ''}</small></div>
    ${sv ? '<button class="btn sm pr-pers" data-pers>Personalizar</button>' : ''}
    <div class="pr-pq"><input data-q inputmode="decimal" value="${x.q === '' || x.q == null ? '' : ml(x.q)}" placeholder="1" aria-label="Vezes"><span class="pr-x">vez${+x.q === 1 ? '' : 'es'}</span>
    <span class="pr-pc">${f ? `<i class="pr-dn">falta ${f}</i>` : eur(linhaCusto(x, c))}</span><button class="icon-btn sm" data-pdel aria-label="Tirar serviço">${icon('x', 14)}</button></div></div>`;
}
function manRow(x, k, c) {
  return `<div class="pr-p" data-k="${k}"><div class="pr-pn"><b>${h(x.nome)}</b><small>fora do stock · valor estimado por vez</small></div>
    <div class="pr-pq"><input data-cu inputmode="decimal" value="${+x.custo > 0 ? money(x.custo) : ''}" placeholder="0,00" aria-label="Valor estimado"><span class="pr-x">€</span>
    <span class="pr-pc">${falta(x) ? '<i class="pr-dn">falta valor</i>' : eur(linhaCusto(x, c))}</span><button class="icon-btn sm" data-pdel aria-label="Tirar produto">${icon('x', 14)}</button></div></div>`;
}
function kitRow(x, k, c, ml) {
  const kt = etapaDe(x), f = falta(x);
  return `<div class="pr-p" data-k="${k}"><div class="pr-pn">${kt ? `<button class="link pr-abre" data-abre>${h(kt.nome)}</button>` : '<b>Etapa apagada</b>'}<small>etapa${x.kit ? ' personalizada' : ''}${kt ? ' · ' + (kt.prods || []).length + ((kt.prods || []).length === 1 ? ' produto · ' : ' produtos · ') + eur(kitCusto(kt, c)) + ' por vez' : ''}</small></div>
    ${kt ? `<button class="btn sm pr-pers" data-pers>${x.kit ? 'Mudar etapa' : 'Personalizar'}</button>` : ''}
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
    if (x.kitId) { const kt = etapaDe(x); if (!kt) return ''; const t = comTempo(x); return `<div class="li"><span>${vz(x)}${h(kt.nome)}${x.kit ? ' *' : ''} <small class="muted">(${t.det})</small></span><span>${t.v}</span></div>`; }
    const p = db.get('products', x.productId); return p ? `<div class="li"><span>${x.q === '' || x.q == null ? '?' : ml(x.q)} ${h(UN[x.un] || 'g')} ${h(p.nome)}</span><span>${falta(x) ? `<i class="pr-dn">falta ${falta(x)}</i>` : eur(linhaCusto(x, c))}</span></div>` : '';
  }).join('');
}
// fim do cartão da etapa: produtos e, se tiver tempo, o valor desse tempo (custo do salão, se contar, + lucro por hora de
// comparação, se houver: o escrito para tudo, ou o da categoria do serviço quando se personaliza a etapa nele)
function kitFim(k, c, B, alvo = c.lucroModo === 'hora' ? +c.lucroHora || 0 : null) {
  const prod = kitCusto(k, c), min = +k.min || 0, h0 = (alvo || 0) + B.custoMin * 60, tempo = h0 * min / 60;
  if (!min || !(h0 > 0)) return `<div class="li tot"><span>Custo de cada vez${min ? ` <small class="muted">(${min} min)</small>` : ''}</span><span>${eur(prod)}</span></div>`;
  const q = [alvo ? 'lucro por hora' : '', B.custoMin ? 'custo do salão' : ''].filter(Boolean).join(' + ');
  return `<div class="li"><span>Produtos</span><span>${eur(prod)}</span></div>
    <div class="li"><span>${min} min a ${eur(h0)}/h<small>${q}</small></span><span>${eur(tempo)}</span></div>
    <div class="li tot"><span>${alvo ? 'Preço' : 'Custo'} da etapa</span><span>${eur(prod + tempo)}</span></div>`;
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
    if (x.kit) return Object.assign({}, x, { kit: Object.assign({}, x.kit, { prods: (x.kit.prods || []).map(linha) }) });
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
// tempo de um serviço com etapas: se o total já as inclui, dizê-lo; se os minutos ainda são os do precário, oferecer a correção
function tempoHtml(it) {
  return ''; // o tempo é o da cliente no salão (duração do precário): as etapas já não somam
  const sv = it.sid && db.get('services', it.sid), e = temEtapas(it) ? minEtapas(it) : 0; if (!e) return '';
  if (+it.incl > 0) return `<small class="muted">O total de ${+it.incl} min já inclui as etapas. <button class="link" data-incl="0">Somar as próximas</button></small>`;
  return sv && it.incl === undefined && +it.min > 0 && +it.min === (+sv.minCusto || +sv.dur || 0)
    ? `<div class="pr-av pr-dup"><span>Os ${+it.min} min do precário somam-se às etapas (${e} min): ${minDe(it)} min ao todo.</span><button class="btn sm" data-incl="${+it.min}">O precário já inclui as etapas</button></div>` : '';
}
let foco = null; // depois de juntar um produto, o cursor vai para a quantidade dele
// Calculadora de preços: cópia de um serviço standard, editável (gramas, outra marca, etapas, tempo), só neste aparelho
// (localStorage 'salao.calc'); preço sugerido = custo da cópia + lucro por hora do standard × horas da cópia
// com cliente (Ficha › Calcular preço, #/calc/<id>) cada cliente tem o seu cálculo; «Guardar na ficha» grava em client.orcs
let calc = null, calcK = null;
function abreCalc(cid) {
  const k = 'salao.calc' + (cid ? '.' + cid : ''); if (k === calcK) return; calcK = k;
  try { calc = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { calc = null; }
}
const guardaCalc = () => { try { localStorage.setItem(calcK, JSON.stringify(calc)); } catch (e) { /* sem memória: fica só nesta sessão */ } };
const arred = v => Math.ceil(v * 2 - 1e-9) / 2;
function calcHtml(B, c, ml, cl) {
  const L = standards(), std = calc && L.find(x => x.id === calc.std);
  let h0 = `<div class="card pr-base"><div class="fld"><label for="pc-std">Tipo de serviço</label><select id="pc-std"><option value="">Escolhe um serviço standard…</option>${L.map(x => `<option value="${x.id}"${std && x.id === std.id ? ' selected' : ''}>${h(x.nome)}</option>`).join('')}</select></div>
    ${L.length ? '' : '<small class="muted">Ainda não há serviços standard: marca-os com a estrela em Serviços.</small>'}</div>`;
  if (!std || !calc.it) return h0;
  const it = calc.it, r0 = calcula(std, B), r = calcula(it, B), sug = arred(r.custo + r0.lucroH * r.min / 60), pr = +it.preco || 0;
  const lh = r.min > 0 ? (pr - r.custo) / (r.min / 60) : 0;
  return h0 + `<div class="card pr-it" data-calc="calc">
    <div class="pr-hd"><b class="pr-tit">${h(std.nome)} <small class="muted">· ${cl ? 'para ' + h(cl.nome) : 'para esta cliente'}</small></b><button class="btn sm" data-reset>Recomeçar</button></div>
    <small class="muted">Muda as quantidades, troca produtos (ex.: coloração de outra marca), junta ou tira etapas e acerta o tempo.</small>
    ${prodsHtml(it, c, ml, true)}
    ${tempoIn(it)}
    <div class="pr-av"><b>Avaliação de custos</b>
      ${linhasLista(it.prods, c, ml, 0)}
      <div class="li tot"><span>Custo produtos</span><span>${eur(r.prod)}</span></div>
      <div class="li"><span>Custo do salão <small class="muted">${r.min} min no salão a ${eur(B.custoMin * 60)}/h</small></span><span>${eur(r.tempo)}</span></div>
      <div class="li tot"><span>Custo total</span><span>${eur(r.custo)}</span></div></div>
    <div class="pr-av pr-res"><b>Quanto cobrar</b>
      <div class="li"><span>Standard «${h(std.nome)}»<small>${eur(r0.atual)} · ${r0.min} min · custo ${eur(r0.custo)}</small></span><span>${eur(r0.lucroH)}/h</span></div>
      <div class="li tot pr-sug"><span>Devias cobrar pelo menos<small>mesmo lucro por hora do standard (arredondado a 0,50 €)</small></span><span>${eur(sug)}</span></div>
      <label class="pr-ac">Quanto cobras agora a esta cliente <input data-f="preco" inputmode="decimal" value="${pr ? money(pr) : ''}" placeholder="0,00"> €</label>
      ${pr ? `<div class="li"><span>A ${eur(pr)} ficas com</span><span class="pr-v"><b class="${lh >= r0.lucroH - 0.5 ? 'pr-up' : 'pr-dn'}">${eur(lh)}/h</b><small>${sug - pr >= 0.5 ? 'abaixo do mínimo: sobe ' + eur(sug - pr) : pr - sug >= 0.5 ? eur(pr - sug) + ' acima do mínimo: mantém ✓' : 'no mínimo ✓'}</small></span></div>` : ''}
      ${cl ? `<label class="pr-nt">Notas do orçamento<textarea id="pc-notas" rows="2" placeholder="Ex.: cabelo muito comprido, usei outra marca…">${h(calc.notas || '')}</textarea></label>
      <button class="btn primary pr-gd" data-gficha data-sug="${sug}" data-min="${r.min}" data-custo="${r2(r.custo)}">Guardar na ficha de ${h(cl.nome.split(' ')[0])}</button>` : ''}
    </div></div>`;
}
// Lista de serviços: o precário inteiro por categoria + os escritos à mão; uma linha por serviço (ou por variante)
let filtro = '', ultimo = null; // pesquisa e último serviço aberto (para voltar à lista no mesmo sítio)
function linhasServ() {
  const TS = M.services(), I = itens(), ids = new Set(TS.map(s => s.id)), g = new Map();
  const junta2 = (k, it, novo) => { if (!g.has(k)) g.set(k, []); g.get(k).push({ it, novo }); };
  TS.forEach(s => { const L = I.filter(x => x.sid === s.id); if (L.length) L.forEach(it => junta2(s.cat || 'Outros', it)); else junta2(s.cat || 'Outros', novoTodos(s), true); });
  I.filter(x => !ids.has(x.sid)).forEach(it => junta2(catDe(it), it));
  // grupos dentro da categoria (`it.sub`, ex.: «Casos específicos»): depois dos outros, pela ordem em que aparecem
  for (const [k, L] of g) { const subs = [...new Set(L.map(x => x.it.sub || ''))]; g.set(k, subs.flatMap(sb => L.filter(x => (x.it.sub || '') === sb))); }
  return g;
}
function servicosHtml(g, B, abas) {
  const T = [...g.values()].flat(), feitos = T.filter(x => x.it.ok).length, hora = B.c.lucroModo === 'hora';
  const linha = ({ it, novo }) => { const r = calcula(it, B), n = nomeDe(it);
    return `<a class="li btnli pr-sv" href="#/precos/${it.id}" data-sv1="${it.id}" data-n="${h(norm(n + ' ' + catDe(it)))}"><span><b>${it.todos ? '' : '<i class="pr-st" role="img" aria-label="Standard">★</i> '}${h(n)}</b>${!hora && refDe(catDe(it)) === it ? '<small class="pill">referência</small>' : ''}<small>${eur(r.atual)} · ${r.min} min${novo ? '' : ' · custo ' + eur(r.custo)}</small></span>
      <span class="pr-v">${it.ok ? r.min ? `<b class="${r.cls}">${eur(r.lucroH)}/h</b>` : '<small class="muted">sem tempo</small>' : `<small class="muted">${novo ? 'por fazer' : 'por acabar'}</small>`}</span></a>`; };
  const semRef = !hora && [...g].some(([k, L]) => L.some(x => x.it.ok) && !refDe(k));
  return `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">${feitos} de ${T.length} serviços feitos · ★ = standard, usados na Calculadora</p></div></header>${abas}
    ${T.length ? `<input class="pr-fl" data-fl placeholder="Procurar serviço…" autocomplete="off" aria-label="Procurar serviço" value="${h(filtro)}">` : '<p class="muted">Ainda não há serviços no precário.</p>'}
    ${semRef ? '<a class="pr-av pr-dica" href="#/precos/definicoes">Escolhe o serviço de referência de cada categoria para veres o que está acima ou abaixo ›</a>' : ''}
    <button class="pr-nl" data-nvab>${icon('plus', 16)} Adicionar serviço fora do precário</button>
    <div class="pr-nvb" data-nvb hidden><input id="pr-nv" placeholder="Nome do serviço…" aria-label="Nome do serviço" autocomplete="off"></div>
    <div class="groups">${[...g].map(([k, l]) => `<div class="group" data-gr><div class="ghd"><span class="gn">${h(k)}</span><span>${l.length}</span></div>${l.map((x, i) => (x.it.sub && x.it.sub !== (l[i - 1] || { it: {} }).it.sub ? `<div class="pr-sub">${h(x.it.sub)}</div>` : '') + linha(x)).join('')}</div>`).join('')}</div>
    <p class="muted" data-nada hidden>Nenhum serviço com esse nome.</p>`;
}
function umServico(it, T, B, cartao) {
  const i = T.findIndex(x => x.it.id === it.id), a = T[i - 1], b = T[i + 1], s = it.sid && db.get('services', it.sid), cat = catDe(it);
  const dif = s && Math.abs((+it.preco || 0) - (+s.preco || 0)) >= 0.005, hora = B.c.lucroModo === 'hora', rf = refDe(cat), eRef = rf && rf.id === it.id;
  return `<a class="back" href="#/precos">‹ Serviços</a><header class="scr-hd"><div class="ttl"><h1>${h(nomeDe(it))}</h1><p class="sub">${h(cat)} · ${i + 1} de ${T.length}${dif ? ' · no precário: ' + eur(s.preco) : ''}</p></div></header>
    <div class="chips pr-mk"><button class="chip${it.todos ? '' : ' on'}" data-star aria-pressed="${!it.todos}">${it.todos ? '☆' : '★'} Standard</button>${!hora && (eRef || tempoDe(it) > 0) ? `<button class="chip${eRef ? ' on' : ''}" data-ref aria-pressed="${!!eRef}">Referência de ${h(cat)}</button>` : ''}</div>
    ${!hora && !eRef ? `<p class="muted">${rf ? `Compara-se com «${h(nomeDe(rf))}».` : `Ainda não há serviço de referência em ${h(cat)}.`}</p>` : ''}
    ${cartao(it)}
    <div class="row-btns pr-nav"><button class="btn" data-ir="${a ? a.it.id : ''}"${a ? '' : ' disabled'}>‹ Anterior</button><button class="btn" data-ir="${b ? b.it.id : ''}"${b ? '' : ' disabled'}>Seguinte ›</button></div>`;
}
const viaEd = new Set(); // cartões abertos com «Editar»
export function renderPrecos(el, args = []) {
  const aba = ['etapas', 'calc', 'defs'].includes(args[0]) ? args[0] : 'serv';
  const cid = aba === 'calc' ? args[1] || '' : '', cl = cid ? db.get('clients', cid) : null;
  if (aba === 'calc') abreCalc(cl ? cid : '');
  semeiaKits(); acertaTempos();
  const B = base(), c = B.c;
  const ml = v => money(v).replace(/,00$/, '');
  const abas = `<div class="chips pr-tabs">${[['serv', 'precos', 'Serviços'], ['etapas', 'etapas', 'Etapas'], ['calc', 'calc', 'Calculadora'], ['defs', 'precos/definicoes', 'Definições']].map(([k, to, t]) => `<a class="chip${aba === k ? ' on' : ''}" href="#/${to}">${t}</a>`).join('')}</div>`;
  // cartão de um serviço (na página dele)
  const cartao = it => {
      const r = calcula(it, B), tds = fixo(it), eRef = c.lucroModo !== 'hora' && (refDe(catDe(it)) || {}).id === it.id, dif = r.sug - r.atual;
      const av = `        <div class="pr-av"><b>Avaliação de custos</b>
          ${linhasLista(it.prods, c, ml, 0)}
          <div class="li tot"><span>Custo produtos</span><span>${eur(r.prod)}</span></div>
          <div class="li"><span>Custo do salão <small class="muted">${r.min || 0} min no salão a ${eur(B.custoMin * 60)}/h</small></span><span>${eur(r.tempo)}</span></div>
          <div class="li tot"><span>Custo total</span><span>${eur(r.custo)}</span></div>
          <div class="li tot"><span>Lucro <small>(${eur(r.atual)} − custo)</small></span><span>${eur(r.lucro)}</span></div>
          <div class="li"><span>Lucro por hora <small class="muted">o que ganhas por hora</small></span><span class="pr-v"><b class="${r.cls}">${eur(r.lucroH)}/h</b>${!eRef && r.min && r.alvo != null ? `<small>${Math.abs(dif) >= 0.5 ? 'para igualar: ' + eur(r.sug) : 'consistente ✓'}</small>` : ''}</span></div></div>`;
      if (it.ok) return `<div class="card pr-it pr-ok" data-it="${it.id}">
        <div class="pr-hd"><b class="pr-tit">${h(nomeDe(it))}</b><button class="btn sm" data-dup>Duplicar</button><button class="btn sm" data-ed>Editar</button></div>
        <small class="muted">Preço ${eur(r.atual)} · ${r.min || 0} min no salão</small>
        ${tempoHtml(it)}
        ${av}</div>`;
      return `<div class="card pr-it" data-it="${it.id}">
        <div class="pr-hd">${tds ? `<b class="pr-tit">${h(nomeDe(it))}</b>` : `<input class="pr-nome" data-f="nome" value="${h(it.nome)}" aria-label="Nome do serviço">`}${tds ? '' : `<button class="icon-btn sm" data-rm aria-label="Tirar da lista">${icon('x', 16)}</button>`}</div>
        <div class="pr-pm"><label>Preço <input data-f="preco" inputmode="decimal" value="${it.preco ? money(it.preco) : ''}" placeholder="0,00"> €</label></div>
        ${it.sid ? '' : `<label class="pr-ac">Categoria <select data-cat>${[...new Set(['Outros', ...M.services().map(x => x.cat || 'Outros'), catDe(it)])].map(x => `<option${x === catDe(it) ? ' selected' : ''}>${h(x)}</option>`).join('')}</select></label>`}
        <label class="pr-ac">Grupo <small class="muted">opcional</small> <input data-sub list="pr-subs" value="${h(it.sub || '')}" placeholder="ex.: Casos específicos" autocomplete="off"><datalist id="pr-subs">${[...new Set(itens().filter(x => x.sub && catDe(x) === catDe(it)).map(x => x.sub))].map(x => `<option value="${h(x)}">`).join('')}</datalist></label>
        ${prodsHtml(it, c, ml, true)}
        ${tempoIn(it)}
        ${tempoHtml(it)}
        ${av}
        <button class="btn primary pr-gd" data-gd>Guardar</button>
      </div>`;
  };
  const G = aba === 'serv' ? linhasServ() : null, T = G ? [...G.values()].flat() : [];
  // página de um serviço; o que ainda não foi precificado (novoTodos) só se grava com a primeira alteração
  const pg = aba === 'serv' && args[1] ? (T.find(x => x.it.id === args[1]) || T.find(x => args[1] === 'sv-' + x.it.sid) || {}).it : null;
  if (aba === 'serv' && args[1] && !pg) history.replaceState(null, '', '#/precos'); // apagado: fica a lista
  const refs = () => [...linhasServ()].map(([k, L]) => [k, L.filter(x => !x.novo && tempoDe(x.it) > 0).map(x => x.it)]).filter(x => x[1].length);
  el.innerHTML = aba === 'serv' ? (pg ? umServico(pg, T, B, cartao) : servicosHtml(G, B, abas))
    : aba === 'calc'
    ? args[2] === 'pop' ? `${cl ? `<p class="muted">Para ${h(cl.nome)}</p>` : ''}${calcHtml(B, c, ml, cl)}` : `<header class="scr-hd"><div class="ttl"><h1>${cl ? 'Calculadora de preços' : 'Precificação'}</h1><p class="sub">${cl ? 'Para ' + h(cl.nome) + ' · ' : ''}Orçamento a partir de um serviço standard (★)</p></div></header>${cl ? '' : abas}${cl ? `<a class="back" href="#/cliente/${cl.id}">‹ Ficha de ${h(cl.nome)}</a>` : ''}${calcHtml(B, c, ml, cl)}`
    : aba === 'etapas'
    ? `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">Produtos e tempo de cada etapa (lavagem, styling…)</p></div></header>
    ${abas}
    <p class="muted">Cada etapa (lavagem, styling…) tem os produtos que gastas nela. Não são serviços: juntam-se a um serviço em Serviços, na pesquisa «+ Juntar produto, etapa ou serviço» desse serviço.</p>
    ${kits().map(k => { const usos = itens().filter(it => (it.prods || []).some(x => x.kitId === k.id)).length, emN = usos ? `<small class="muted">Em ${usos} serviço${usos > 1 ? 's' : ''} da precificação</small>` : '';
      return k.ok ? `<div class="card pr-kit pr-ok" data-kit="${k.id}">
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
    <div class="card pr-add"><input id="pr-nk" placeholder="+ Nova etapa (escreve o nome)…" autocomplete="off"></div>`
    : `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">Como se fazem as contas</p></div></header>
    ${abas}
    <div class="card pr-base"><div class="fld"><label>Comparar o lucro por hora</label><div class="chips" data-lm><button class="chip${c.lucroModo !== 'hora' ? ' on' : ''}" data-m="base">Por categoria</button><button class="chip${c.lucroModo === 'hora' ? ' on' : ''}" data-m="hora">Um valor para tudo</button></div></div>
      ${c.lucroModo === 'hora'
        ? `<div class="li in"><label for="pr-lh">Lucro que queres por hora</label><span><input id="pr-lh" inputmode="decimal" value="${money(c.lucroHora)}"> €</span></div>`
        : refs().map(([k, I], i) => { const rf = refDe(k); return `<div class="fld"><label for="pr-rf${i}">${h(k)}${rf && tempoDe(rf) ? ` <small class="muted">· ${eur(contas(rf, B).lucroH)}/h</small>` : ''}</label><select id="pr-rf${i}" data-rfc="${h(k)}"><option value="">Sem comparação</option>${I.concat(rf && !I.includes(rf) ? [rf] : []).map(x => `<option value="${x.id}"${rf === x ? ' selected' : ''}>${h(nomeDe(x))}</option>`).join('')}</select></div>`; }).join('') || '<p class="muted">Ainda não há serviços precificados para servir de referência.</p>'}
      <small class="muted">${c.lucroModo === 'hora' ? 'Todos os serviços se comparam com este valor.' : 'Cada serviço só se compara com o de referência da sua categoria.'} Verde = dá o mesmo lucro por hora ou mais; vermelho = menos. «Para igualar» = preço que daria o mesmo (arredondado a 0,50 €, sem IVA).</small></div>
    <div class="card pr-base"><b>Conversões</b>
      <div class="li in"><label for="pr-cl">1 colher de sopa</label><span><input id="pr-cl" inputmode="decimal" value="${ml(c.colher)}"> ml</span></div>
      <div class="li in"><label for="pr-pp">1 pump<small>por defeito; cada produto pode ter o seu</small></label><span><input id="pr-pp" inputmode="decimal" value="${ml(c.pump)}"> ml</span></div>
      <small class="muted">Gramas e ml contam igual (em cremes, máscaras e champôs a diferença é pequena). Para acertar um pump: carrega 5 vezes para uma colher de sopa (15 ml) e vê quantas enche.</small></div>
    <div class="card pr-base"><b>Custo do salão por hora</b>
      <small class="muted">Conta sempre em cada serviço, pelo tempo que a cliente está no salão. O teu ordenado não entra: o lucro por hora é o que ganhas. Toca numa despesa para a pôr a contar ou não.</small>
      ${B.d.L.map(x => `<button class="li btnli pr-desp${x.conta ? '' : ' fora'}" data-desp="${x.id}"><span>${h(x.nome)}<small>${x.conta ? 'conta' : 'não conta' + (ORD.test(x.nome || '') ? ' (ordenado)' : '')}</small></span><span>${eur(x.v)}</span></button>`).join('')}
    ${`
      <div class="li"><span><b>Custos gerais por mês</b><small>Despesas de ${h(B.d.mes)} que contam${B.d.L.length ? '' : ' · ainda sem despesas'}${B.d.fora ? ' · sem ' + eur(B.d.fora) + ' que não contam' : ''} · <a href="#/despesas">ver</a></small></span><span>${eur(B.d.tot)}</span></div>
      <div class="li in"><label for="pr-ac">Outros custos por mês<small>que não estão nas despesas (sem o teu ordenado)</small></label><span><input id="pr-ac" inputmode="decimal" value="${c.acerto ? money(c.acerto) : ''}" placeholder="0,00"> €</span></div>
      <div class="li"><span><b>Horas abertas por mês</b><small>Pelo horário do salão, semanas alternadas (média × 52 ÷ 12)</small></span><span>${ml(Math.round(B.abertas * 10) / 10)} h</span></div>
      <div class="pr-sem">${(c.semanas || SEM_DEF).map((w, i) => `<div class="pr-sw"><b>Semana ${i ? 'B' : 'A'} <small class="muted">${ml(horasSemana(w))} h</small></b>${[[2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [1, 'Seg'], [0, 'Dom']].map(([d, n]) => `<label>${n} <input data-sem="${i}:${d}" value="${h(w[d] || '')}" placeholder="fechado" autocomplete="off"></label>`).join('')}</div>`).join('')}</div>
      <div class="li in"><label for="pr-oc">Ocupação<small>${B.ag ? 'pela agenda: ' + B.ocupAuto + ' %' : 'sem dados da agenda: 80 %'}${c.ocup > 0 ? ' · escrita à mão' : ''}</small></label><span><input id="pr-oc" inputmode="numeric" value="${c.ocup > 0 ? c.ocup : ''}" placeholder="${B.ocupAuto}"> %</span></div>
      <div class="li in"><label for="pr-hr">Horas com clientes por mês</label><span><input id="pr-hr" inputmode="decimal" value="${c.horas > 0 ? ml(c.horas) : ''}" placeholder="${ml(B.horas)}"> h</span></div>
      <div class="li tot"><span>Custo do salão por hora</span><span>${eur(B.custoMin * 60)}</span></div>`}</div>`;
  const q = s => el.querySelector(s);
  const ao = (sel, k, f) => { const i = q(sel); if (i) i.onchange = () => guarda({ [k]: f(i.value) }); };
  ao('#pr-ac', 'acerto', v => Math.max(0, num(v)));
  ao('#pr-oc', 'ocup', v => (v.trim() ? Math.min(100, Math.max(1, Math.round(num(v)))) : 0));
  ao('#pr-hr', 'horas', v => Math.max(0, num(v)));
  el.querySelectorAll('[data-sem]').forEach(i => (i.onchange = () => { const [w, d] = i.dataset.sem.split(':'), S2 = JSON.parse(JSON.stringify(conf().semanas || SEM_DEF)), v = i.value.trim();
    if (v && !minTxt(v)) { toast('Escreve assim: 10:30-18:00'); return; } if (v) S2[+w][d] = v.replace(/\s+/g, ''); else delete S2[+w][d]; guarda({ semanas: S2 }); }));
  ao('#pr-lh', 'lucroHora', v => Math.max(0, num(v)));
  ao('#pr-cl', 'colher', v => num(v) > 0 ? num(v) : 15);
  ao('#pr-pp', 'pump', v => num(v) > 0 ? num(v) : 3);
  el.querySelectorAll('[data-desp]').forEach(b => (b.onclick = () => { const x = expenses().find(e => e.id === b.dataset.desp); if (x) guarda({ desp: Object.assign({}, conf().desp || {}, { [x.id]: !contaDesp(x) }) }); }));
  if (q('[data-dp]')) q('[data-dp]').onclick = e => { const b = e.target.closest('[data-v]'); if (b) guarda({ despesas: b.dataset.v === '1' }); };
  const lm = q('[data-lm]'); if (lm) lm.onclick = e => { const b = e.target.closest('[data-m]'); if (b) guarda({ lucroModo: b.dataset.m }); };

  // referência de cada categoria (uma só por categoria)
  const poeRef = (cat, id) => guardaItens(lista().map(x => { if (catDe(x) !== cat || !!x.ref === (x.id === id)) return x; const n = Object.assign({}, x); if (x.id === id) n.ref = true; else delete n.ref; return n; }));
  el.querySelectorAll('[data-rfc]').forEach(i => (i.onchange = () => poeRef(i.dataset.rfc, i.value)));
  const st = q('[data-star]'); if (st) st.onclick = () => guardaItens(lista().map(x => { if (x.id !== pg.id) return x; const n = Object.assign({}, x); if (x.todos) delete n.todos; else n.todos = true; return n; }));
  const rfb = q('[data-ref]'); if (rfb) rfb.onclick = () => poeRef(catDe(pg), (refDe(catDe(pg)) || {}).id === pg.id ? '' : pg.id);
  // serviço fora do precário: uma linha só; ao tocar abre a caixa do nome e, com o nome escrito, a página dele
  const nv = q('#pr-nv'), nva = q('[data-nvab]'), nvb = q('[data-nvb]');
  if (nva) { nva.onclick = () => { nva.hidden = true; nvb.hidden = false; nv.focus(); };
    nv.onblur = () => { if (!nv.value.trim()) { nvb.hidden = true; nva.hidden = false; } };
    nv.onkeydown = e => { if (e.key === 'Escape') { nv.value = ''; nv.blur(); } else if (e.key === 'Enter') nv.blur(); };
    nv.onchange = async () => { const t = nv.value.trim(); if (!t) return; const id = db.uid(); await guardaItens(itens().concat([{ id, nome: t, preco: 0, min: 0, vt: 2, prods: [] }])); location.hash = '#/precos/' + id; }; }

  // cada serviço da lista e cada conjunto: campos, produtos
  const ligar = (card, id, getL, setL, comKits) => {
    let fechou = false; // depois de Guardar, o «change» de um campo que perde o foco já não mexe (reabria o cartão)
    const qq = s => card.querySelector(s), grava = f => setL(getL().map(x => (x.id === id ? acerta(f(JSON.parse(JSON.stringify(x))) || x) : x))), muda = (_, f) => !fechou && grava(f);
    const campo = (it, i) => { const k = i.dataset.f, v = k === 'nome' ? i.value.trim() || it.nome : Math.max(0, num(i.value)); if (k === 'min' && v !== (+it.min || 0) && +it.incl > 0) it.incl = 0; it[k] = v; };
    // a primeira etapa com tempo num serviço que já tem minutos: perguntar se esse tempo já a inclui (senão contava a dobrar)
    const antes = () => { const it = getL().find(x => x.id === id); return { m: +it.min || 0, p: comKits && it.incl === undefined && !minEtapas(it) }; };
    const tempo = async (a, gravado) => { await gravado; const it = getL().find(x => x.id === id); if (!a.p || !a.m || !it || !minEtapas(it)) return;
      const sim = await confirmBox(`«${nomeDe(it)}» tem ${a.m} min. Esse tempo já inclui as etapas?`, 'Já inclui', false, 'Não, soma'); grava(z => { z.incl = sim ? a.m : 0; return z; }); };
    const ti = qq('[data-incl]'); if (ti) ti.onclick = () => grava(z => { z.incl = +ti.dataset.incl; return z; });
    const ct = qq('[data-cat]'); if (ct) ct.onchange = () => muda(id, it => { it.cat = ct.value; delete it.ref; return it; });
    const sb = qq('[data-sub]'); if (sb) sb.onchange = () => muda(id, it => { const v = sb.value.trim(); if (v) it.sub = v; else delete it.sub; return it; });
    const dup = qq('[data-dup]'); if (dup) dup.onclick = async () => { const L0 = getL().slice(), i = L0.findIndex(x => x.id === id), cp = JSON.parse(JSON.stringify(L0[i])); cp.id = db.uid(); cp.nome = nomeDe(L0[i]) + ' (cópia)'; delete cp.ok; delete cp.ref; if (temEtapas(cp)) cp.incl = 0; L0.splice(i + 1, 0, cp); await setL(L0.slice()); toast('Duplicado: muda o nome e as etapas'); location.hash = '#/precos/' + cp.id; };
    const ed = qq('[data-ed]'); if (ed) { ed.onclick = () => { viaEd.add(id); muda(id, it => { delete it.ok; return it; }); }; return; }
    // Guardar: lê o que está escrito nos campos (mesmo sem ter saído do campo) e passa a lista
    const gd = qq('[data-gd]'); let feito = false;
    if (gd) gd.onpointerdown = gd.onclick = e => { if (feito) return; feito = true; e.preventDefault();
      muda(id, it => {
        card.querySelectorAll('[data-f]').forEach(i => campo(it, i));
        card.querySelectorAll('[data-k]').forEach(row => { const x = it.prods[+row.dataset.k], qi = row.querySelector('[data-q]'), ci = row.querySelector('[data-cu]'), mi = row.querySelector('[data-km]'); if (x && mi) x.min = Math.max(0, Math.round(num(mi.value))); if (x && qi) x.q = qi.value.trim() ? Math.max(0, num(qi.value)) : x.q; if (x && ci) x.custo = Math.max(0, num(ci.value)); });
        it.ok = true; return it; }); fechou = true; };
    // aberto com «Editar»: tocar fora do cartão guarda e fecha (como o botão Guardar)
    if (gd && viaEd.has(id)) fora(card, () => card.isConnected, () => { viaEd.delete(id); gd.click(); });
    card.querySelectorAll('[data-f]').forEach(i => (i.onchange = () => muda(id, it => { campo(it, i); return it; })));
    const rmb = qq('[data-rm]'); if (rmb) rmb.onclick = async () => { const it = getL().find(x => x.id === id); if (await confirmBox(comKits ? 'Tirar «' + it.nome + '» da lista da precificação? (o precário não muda)' : 'Apagar a etapa «' + it.nome + '»? (sai dos serviços onde estiver)', comKits ? 'Tirar' : 'Apagar', true)) setL(getL().filter(x => x.id !== id)); };
    card.querySelectorAll('[data-k]').forEach(row => {
      const k = +row.dataset.k, r = s => row.querySelector(s);
      const km = r('[data-km]'); if (km) km.onchange = e => { if (fechou) return; const a = antes(); tempo(a, muda(id, it => { it.prods[k].min = Math.max(0, Math.round(num(e.target.value))); return it; })); };
      const cu = r('[data-cu]'); if (cu) cu.onchange = e => muda(id, it => { it.prods[k].custo = Math.max(0, num(e.target.value)); return it; });
      const rq = r('[data-q]'); if (rq) rq.onchange = e => muda(id, it => { it.prods[k].q = e.target.value.trim() ? Math.max(0, num(e.target.value)) : ''; return it; });
      const su = r('[data-un]'); if (su) su.onchange = e => muda(id, it => { it.prods[k].un = e.target.value; return it; });
      const pe = r('[data-pers]'); if (pe) { pe.onmousedown = e => e.preventDefault(); pe.onclick = async () => { if (card.contains(document.activeElement)) document.activeElement.blur();
        const x = getL().find(z => z.id === id).prods[k];
        if (x.svc) { const sv = svcDe(x.svc); if (!sv) return; // serviço dentro deste → etapa só deste serviço, com os produtos e o tempo dele
          await muda(id, it => { it.prods[k] = { kitId: 'svc:' + sv.id, q: x.q, kit: { nome: nomeDe(sv), min: minDe(sv), prods: plana(sv.prods) } }; return it; }); }
        personaliza(getL, id, k, n => muda(id, n)); }; }
      const ab = r('[data-abre]'); if (ab) { ab.onmousedown = e => e.preventDefault(); ab.onclick = () => { if (card.contains(document.activeElement)) document.activeElement.blur();
        const x = getL().find(z => z.id === id).prods[k];
        if (x.svc) abreServ(x.svc); else if (x.kit) personaliza(getL, id, k, n => muda(id, n)); else abreEtapa(x.kitId); }; }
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
      pr.innerHTML = RS.map(z => `<button class="li btnli res" data-sv2="${z.id}"><span>${h(nomeDe(z))}<small>serviço · ${minDe(z)} min · produtos ${eur(prodDe(z, c))}</small></span></button>`).join('') + RK.map(k => `<button class="li btnli res" data-kt="${k.id}"><span>${h(k.nome)}<small>etapa · ${(k.prods || []).length} produto${(k.prods || []).length === 1 ? '' : 's'} · ${eur(kitCusto(k, c))}</small></span></button>`).join('') + R.map(p => `<button class="li btnli res" data-p="${p.id}"><span>${h(p.nome)}<small>${h(S.catKey(p))}${precoUnProd(p) ? ' · ' + eur(precoUnProd(p)) : ''}${tamNum(p) ? ' / ' + ml(tamNum(p)) + ' ml' : ''}</small></span></button>`).join('') + (w.length ? `<button class="li btnli res res-add" data-man>${icon('plus', 16)} Juntar «${h(ps.value.trim())}» (fora do stock, com valor estimado)</button>` : '');
      pr.hidden = !w.length;
    };
    pr.onclick = async e => {
      const bs = e.target.closest('[data-sv2]'); if (bs) { let k = -1; const a = antes(), g = muda(id, it => { it.prods = it.prods || []; it.prods.push({ svc: bs.dataset.sv2, q: 1 }); k = it.prods.length - 1; return it; }); foco = { id, k }; tempo(a, g); return; }
      const bk = e.target.closest('[data-kt]'); if (bk) { let k = -1; const a = antes(), g = muda(id, it => { it.prods = it.prods || []; it.prods.push({ kitId: bk.dataset.kt, q: 1 }); k = it.prods.length - 1; return it; }); foco = { id, k }; tempo(a, g); return; }
      if (e.target.closest('[data-man]')) { const t = ps.value.trim(); let k = -1; muda(id, it => { it.prods = it.prods || []; it.prods.push({ man: true, nome: t, custo: '' }); k = it.prods.length - 1; return it; }); foco = { id, k }; return; }
      const b = e.target.closest('[data-p]'); if (!b) return; let p = db.get('products', b.dataset.p);
      if (!tamNum(p)) { await perguntaTam(p); p = db.get('products', p.id); } // não se sabe quanto vem na embalagem: pergunta
      let k = -1; muda(id, it => { it.prods = it.prods || []; it.prods.push({ productId: p.id, q: STY.test(norm(p.nome + ' ' + (p.cat || ''))) ? estML(p) : '', un: unDef(p) }); k = it.prods.length - 1; return it; }); foco = { id, k }; };
  };
  // um serviço ainda por fazer só se grava com a primeira alteração (ou Guardar)
  const lista = () => (pg && !itens().some(x => x.id === pg.id) ? itens().concat([pg]) : itens());
  // personalizar a etapa k do serviço `id`: folha com a etapa toda (nome, tempo, produtos). Cada alteração grava logo no serviço
  function personaliza(getL, id, k, muda2) {
    const x0 = getL().find(x => x.id === id).prods[k], kid = x0.kitId, KP = 'kitp';
    let tmp = Object.assign({ id: KP }, JSON.parse(JSON.stringify({ nome: etapaDe(x0).nome, min: +etapaDe(x0).min || +x0.min || 0, prods: etapaDe(x0).prods || [] })));
    let pessoal = !!x0.kit, vivo = true;
    const pn = sheet(sheetHead('Personalizar etapa') + '<div data-kp></div>', { onClose: () => { vivo = false; larga(); } }), box = pn.querySelector('[data-kp]');
    const doSvc = /^svc:/.test(kid) ? svcDe(kid.slice(4)) : null; // etapa feita a partir de um serviço da lista
    const grava = kit => muda2(it => { const x = it.prods[k]; if (!x || x.kitId !== kid) return it; if (kit) x.kit = kit; else if (doSvc) it.prods[k] = { svc: doSvc.id, q: x.q }; else delete x.kit; return it; });
    const desenha = () => {
      if (!vivo) return;
      const B2 = base(), c2 = B2.c, y = pn.scrollTop, or = kitDe(kid);
      box.innerHTML = `<div class="pr-kit pr-kp" data-kit="${KP}"><p class="muted">Só muda neste serviço${or ? ': a etapa «' + h(or.nome) + '» fica igual nos outros' : doSvc ? ': o serviço «' + h(nomeDe(doSvc)) + '» fica igual' : ''}.</p>
        <div class="pr-hd"><input class="pr-nome" data-f="nome" value="${h(tmp.nome)}" aria-label="Nome da etapa"></div>
        <div class="pr-pm"><label>Tempo <input data-f="min" inputmode="numeric" value="${tmp.min || ''}" placeholder="—"> min</label></div>
        ${prodsHtml(tmp, c2, ml, false)}
        ${kitFim(tmp, c2, B2, alvoDe(getL().find(x => x.id === id), B2))}
        <button class="btn primary pr-gd" data-gd>Guardar</button>${pessoal && or ? '<button class="link" data-orig>Voltar à etapa original</button>' : doSvc ? `<button class="link" data-orig>Voltar ao serviço «${h(nomeDe(doSvc))}»</button>` : ''}</div>`;
      pn.scrollTop = y;
      const cd = box.firstElementChild;
      ligar(cd, KP, () => [tmp], L2 => { const n = JSON.parse(JSON.stringify(L2[0])), fim = n.ok; delete n.ok; tmp = n; pessoal = true;
        const kit = Object.assign({}, n); delete kit.id; grava(kit);
        if (fim) pn.close(); else setTimeout(desenha); }, false);
      const gd = cd.querySelector('[data-gd]'); gd.onpointerdown = null; gd.onmousedown = e => e.preventDefault(); // só no clique: a folha fecha e o toque não pode passar para baixo
      const og = cd.querySelector('[data-orig]'); if (og) og.onclick = () => { grava(null); pn.close(); toast(doSvc ? 'Serviço reposto' : 'Etapa original reposta'); };
      if (foco && foco.id === KP) { const i = cd.querySelector(`[data-k="${foco.k}"] :is([data-q],[data-cu])`); foco = null; if (i) { i.focus(); i.scrollIntoView({ block: 'center' }); } }
    };
    // tamanho da embalagem, usos… gravam-se no produto: volta a desenhar (sem interromper quem está a escrever)
    const larga = db.onChange(() => { if (!box.contains(document.activeElement) || !/^(INPUT|SELECT)$/.test(document.activeElement.tagName)) desenha(); });
    desenha();
  }
  // tocar no nome de um serviço junto: abre a página dele
  function abreServ(sid) { location.hash = '#/precos/' + sid; }
  // tocar no nome de uma etapa: folha para editar a etapa original (muda em todos os serviços onde está)
  function abreEtapa(kid) {
    if (!kitDe(kid)) return;
    const k0ok = !!kitDe(kid).ok; let vivo = true;
    const pn = sheet(sheetHead('Editar etapa') + '<div data-kp></div>', { onClose: () => { vivo = false; larga(); } }), box = pn.querySelector('[data-kp]');
    const getK = () => kits().map(x => { if (x.id !== kid) return x; const n = Object.assign({}, x); delete n.ok; return n; });
    const desenha = () => {
      if (!vivo) return;
      const k = getK().find(x => x.id === kid); if (!k) { pn.close(); return; }
      const B2 = base(), c2 = B2.c, y = pn.scrollTop, usos = itens().filter(it => (it.prods || []).some(x => x.kitId === kid && !x.kit)).length;
      box.innerHTML = `<div class="pr-kit pr-kp" data-kit="${h(kid)}"><p class="muted">Muda em todos os serviços com esta etapa${usos ? ` (${usos})` : ''}. Para mudar só num serviço, usa «Personalizar».</p>
        <div class="pr-hd"><input class="pr-nome" data-f="nome" value="${h(k.nome)}" aria-label="Nome da etapa"></div>
        <div class="pr-pm"><label>Tempo <input data-f="min" inputmode="numeric" value="${k.min || ''}" placeholder="—"> min</label></div>
        ${prodsHtml(k, c2, ml, false)}
        ${kitFim(k, c2, B2)}
        <button class="btn primary pr-gd" data-gd>Guardar</button></div>`;
      pn.scrollTop = y;
      const cd = box.firstElementChild;
      ligar(cd, kid, getK, async L2 => { const n = L2.find(x => x.id === kid), fim = !!(n && n.ok); if (n && k0ok) n.ok = true;
        await guardaKits(L2); if (fim) pn.close(); else setTimeout(desenha); }, false);
      const gd = cd.querySelector('[data-gd]'); gd.onpointerdown = null; gd.onmousedown = e => e.preventDefault();
      if (foco && foco.id === kid) { const i = cd.querySelector(`[data-k="${foco.k}"] :is([data-q],[data-cu])`); foco = null; if (i) { i.focus(); i.scrollIntoView({ block: 'center' }); } }
    };
    const larga = db.onChange(() => { if (!box.contains(document.activeElement) || !/^(INPUT|SELECT)$/.test(document.activeElement.tagName)) desenha(); });
    desenha();
  }
  el.querySelectorAll('[data-it]').forEach(card => ligar(card, card.dataset.it, lista, guardaItens, true));
  if (pg) {
    ultimo = pg.id;
    el.querySelectorAll('[data-ir]').forEach(b => {
      b.onmousedown = e => e.preventDefault(); // o campo só perde o foco no clique (senão o ecrã redesenhava-se e o clique perdia-se)
      b.onclick = () => { if (document.activeElement) document.activeElement.blur(); location.hash = '#/precos/' + b.dataset.ir; };
    });
  }
  const fl = q('[data-fl]');
  if (fl) {
    const filtra = () => { const w = norm(filtro).split(/\s+/).filter(Boolean); let n = 0; el.querySelectorAll('.pr-sub').forEach(x => (x.hidden = w.length > 0));
      el.querySelectorAll('[data-gr]').forEach(g => { let m = 0; g.querySelectorAll('[data-sv1]').forEach(x => { x.hidden = !w.every(y => x.dataset.n.includes(y)); if (!x.hidden) m++; }); g.hidden = !m; n += m; });
      q('[data-nada]').hidden = n > 0; };
    fl.oninput = () => { filtro = fl.value; filtra(); }; filtra();
    if (ultimo) { const u = ultimo; ultimo = null; requestAnimationFrame(() => { const x = el.querySelector(`[data-sv1="${CSS.escape(u)}"]`); if (x && !x.hidden) x.scrollIntoView({ block: 'center' }); }); }
  }
  el.querySelectorAll('[data-kit]').forEach(card => ligar(card, card.dataset.kit, kits, guardaKits, false));
  // calculadora
  const rc = () => renderPrecos(el, ['calc', cl ? cid : '', args[2] || '']);
  // «quanto cobras agora»: com cliente, o preço dela para esse serviço do precário (pessoal ou do precário)
  const precoCli = sd => (cl && sd.sid && db.get('services', sd.sid) ? M.priceFor(cl.id, sd.sid, cl.famId).preco : 0);
  const novaCalc = id => { const sd = itens().find(x => x.id === id); calc = sd ? { std: id, it: Object.assign(JSON.parse(JSON.stringify(sd)), { id: 'calc', preco: precoCli(sd), incl: 0 }) } : null; if (calc) delete calc.it.ok; guardaCalc(); rc(); };
  const gf = q('[data-gficha]'); if (gf) gf.onclick = () => { const c2 = db.get('clients', cid), sd = itens().find(x => x.id === calc.std); if (!c2 || !sd) return;
    c2.orcs = [{ id: db.uid(), em: todayIso(), nome: nomeDe(sd), sug: +gf.dataset.sug, preco: +calc.it.preco || 0, min: +gf.dataset.min, custo: +gf.dataset.custo, ...((q('#pc-notas').value || '').trim() ? { notas: q('#pc-notas').value.trim() } : {}) }].concat(c2.orcs || []).slice(0, 20);
    db.put('clients', c2); toast('Guardado na ficha'); };
  const nt = q('#pc-notas'); if (nt) nt.oninput = () => { calc.notas = nt.value; guardaCalc(); };
  const cs = q('#pc-std'); if (cs) cs.onchange = () => novaCalc(cs.value);
  const cr = q('[data-reset]'); if (cr) cr.onclick = () => novaCalc(calc.std);
  const cc = q('[data-calc]'); if (cc) ligar(cc, 'calc', () => [calc.it], L2 => { calc.it = L2[0]; guardaCalc(); setTimeout(rc); }, true);
  const nk = q('#pr-nk'); if (nk) nk.onchange = () => { const t = nk.value.trim(); if (t) guardaKits(kits().concat([{ id: db.uid(), nome: t, prods: [] }])); };
  if (foco && foco.id !== 'kitp') { const f = foco; foco = null; requestAnimationFrame(() => { const i = el.querySelector(`[data-it="${f.id}"] [data-k="${f.k}"] :is([data-q],[data-cu]), [data-calc="${f.id}"] [data-k="${f.k}"] :is([data-q],[data-cu]), [data-kit="${f.id}"] [data-k="${f.k}"] :is([data-q],[data-cu])`); if (i) { i.focus(); i.scrollIntoView({ block: 'center' }); } }); }
}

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
