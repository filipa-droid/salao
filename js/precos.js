// Precificação: preço que cada serviço deve ter, a partir dos custos gerais (despesas da app), das horas de trabalho,
// dos produtos gastos (do stock) e do lucro que se quer.
// settings.precif = { ocup? (à mão; sem ela = a da agenda), horas?, acerto, tempoModo: 'salao'|'etapas',
//   pump (ml por pump, por defeito), colher (ml por colher de sopa), kits: etapas guardadas, itens: lista própria de serviços a precificar }
// item = { id, nome, preco, dur?, min, et0?, sid? (serviço do precário), cat? (só sem sid), sub?, ok?, prods: [{ productId, q, un: 'g'|'ml'|'pump'|'colher' } | { kitId, q, kit? } | { svc, q }] }
// Um serviço é uma lista de etapas (etapasDe): os produtos soltos + `min` são uma etapa (nome em `et0`), cada { kitId } e { svc } é outra.
// Rende por hora = (preço − produtos − salão por hora × horas) ÷ horas. Sem objetivo nem comparação entre serviços (a dona não quis).
// Só na Calculadora há mínimo: o que a cópia custa + o que o serviço de partida rende por hora × horas, para cima a 0,50 €.
// g e ml contam igual (densidade ≈ 1). Custo de um produto = q × (ml da unidade) ÷ tamanho da embalagem × preço da embalagem.
// product.pumpMl = ml de um pump desse produto (se for diferente do valor geral)
// un 'uso' (styling: laca, spray, protetor térmico…): custo = q × preço da embalagem ÷ product.usos (utilizações por embalagem);
// estimaUsos(p) calcula a média pelos consumos registados e pelos serviços feitos que levam esse produto na precificação
import { tamConhecido } from './tamanhos.js';
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import { expenses, dIn } from './contab.js';
import { fora, h, icon, eur, num, money, sheet, sheetHead, toast, today, todayIso, addIso, periodOf, MS, toMin, norm, confirmBox } from './util.js';

const DEF = { despesas: false, acerto: 0, tempoModo: 'salao', pump: 3, colher: 15 };
export const conf = () => Object.assign({}, DEF, db.settings().precif || {}, { despesas: true }); // o custo do salão por hora conta sempre
let fila = Promise.resolve(); // última gravação: quem lê a seguir espera por ela
const guarda = patch => (fila = db.saveSettings({ precif: Object.assign({}, db.settings().precif || {}, patch) }));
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
// Pela agenda dos 90 dias até ao fim do mês passado (assim o custo por hora só muda uma vez por mês): horas abertas reais (horário do dia sem dias fechados, feriados e bloqueios)
// e ocupação = tempo com clientes (sem faltas nem desmarcações; sobrepostas contam uma vez) ÷ horas abertas reais
export const DIAS = 90;
const junta = L => { L.sort((a, b) => a[0] - b[0]); const R = []; for (const x of L) { const u = R[R.length - 1]; if (u && x[0] <= u[1]) u[1] = Math.max(u[1], x[1]); else R.push(x.slice()); } return R; };
const soma = L => L.reduce((t, x) => t + x[1] - x[0], 0);
export function daAgenda() {
  const fim = addIso(todayIso().slice(0, 8) + '01', -1), ini = addIso(fim, -(DIAS - 1)), porDia = {};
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
// valor hora de referência para orçamentos (€ por hora, já sem produtos nem salão): o do serviço, senão o da categoria; 0 = sem valor
const metas = () => Object.assign({ cat: {}, sid: {} }, conf().metas || {});
export const metaServ = sid => { const s = sid && db.get('services', sid), m = metas(); return s ? +m.sid[sid] || +m.cat[s.cat || 'Outros'] || 0 : 0; };
const poeMeta = (tipo, k, v) => { const m = JSON.parse(JSON.stringify(metas())); if (v > 0) m[tipo][k] = v; else delete m[tipo][k]; return guarda({ metas: m }); };
export const precoUnProd = p => S.precoUn(p);
export const itens = () => (db.settings().precif || {}).itens || [];
const guardaItens = L => guarda({ itens: L });
// serviços do precário: id fixo 'sv-' + id do serviço (igual nos dois aparelhos)
const fixo = it => /^sv-/.test(it.id); // ligado ao precário: o nome vem de lá
const nomeDe = it => { const sv = fixo(it) && db.get('services', it.sid); return sv ? sv.nome : it.nome; };
const prodsDoServico = s => (s.custoProd || []).filter(x => +x.g > 0).map(x => ({ productId: x.productId, q: +x.g, un: 'g' }));
const novoTodos = s => ({ id: 'sv-' + s.id, todos: true, sid: s.id, nome: s.nome, preco: +s.preco || 0, min: +s.minCusto || +s.dur || 0, vt: 2, prods: prodsDoServico(s) });
// Conjuntos de produtos usados juntos (ex.: styling); juntam-se a um serviço como uma linha { kitId, q } (q = vezes)
export const kits = () => (db.settings().precif || {}).kits || [];
// (gravar é assíncrono: só depois de gravado é que itens()/kits() trazem o novo)
const guardaKits = L => guarda({ kits: L });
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
export const unDef = p => { const n = norm(p.nome + ' ' + (p.cat || '')); return STY.test(n) ? 'ml' : /champ|shamp/.test(n) ? 'pump' : /mascar|tratament|condicion|amaciad|mask/.test(n) ? 'colher' : 'g'; };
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
export const falta = x => { if (x.svc) { const sv = svcDe(x.svc); return !sv ? 'serviço' : !(+x.q > 0) ? 'quantidade' : ''; } if (x.man) return +x.custo > 0 ? '' : 'valor'; if (x.kitId) { const k = etapaDe(x); return !k ? 'etapa' : (k.prods || []).some(y => falta(y)) ? 'dados no conjunto' : !(+x.q > 0) ? 'quantidade' : ''; } const p = db.get('products', x.productId); return !p ? '' : x.un === 'uso' ? (!(+p.usos > 0) ? 'nº de usos' : !precoUnProd(p) ? 'preço' : !(+x.q > 0) ? 'quantidade' : '') : !tamNum(p) ? 'tamanho' : !precoUnProd(p) ? 'preço' : x.q === '' || x.q == null || !(+x.q > 0) ? 'quantidade' : ''; };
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
// tempo que conta nas contas = o tempo que a cliente está no salão: o escrito no serviço (`dur`), ou a duração do precário,
// ou (escritos à mão sem duração) a soma das etapas. Com `precif.tempoModo` 'etapas' é sempre a soma das etapas.
export const tempoDe = it => { const s = it.sid && db.get('services', it.sid), pd = s && +s.dur > 0 ? +s.dur : 0, e = minDe(it);
  return conf().tempoModo === 'etapas' ? e || +it.dur || pd : +it.dur > 0 ? +it.dur : pd || e; };
// produtos de uma lista com as etapas e os serviços juntos espalhados (× vezes): para fazer de um serviço uma etapa personalizada
const vezes = (x, n) => (x.man ? Object.assign({}, x, { custo: (+x.custo || 0) * n }) : Object.assign({}, x, { q: x.q === '' || x.q == null ? x.q : Math.round(+x.q * n * 1000) / 1000 }));
export const plana = (L, n = 1) => comFundo(() => (L || []).flatMap(x => {
  if (x.svc) { const sv = svcDe(x.svc); return sv ? plana(sv.prods, n * (+x.q || 0)) : []; }
  if (x.kitId) { const k = etapaDe(x); return k ? plana(k.prods, n * (+x.q || 0)) : []; }
  return [vezes(JSON.parse(JSON.stringify(x)), n)];
}), []);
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
// alvo (só na Calculadora) = € por hora do serviço de partida: sug = valor mínimo, falta = quanto tem de subir (0 = já chega lá)
export function calcula(it, B = base(), alvo = null) {
  const r = contas(it, B), sug = alvo == null ? 0 : arred(r.custo + Math.max(0, alvo) * r.min / 60);
  return Object.assign(r, { sug, falta: Math.max(0, r2(sug - r.atual)), cls: r.min && r.lucroH < 0 ? 'pr-dn' : '' });
}
// Etapas de um serviço, por ordem: { key, nome, min, prods, q, … }. key = índice da linha em `prods`, ou 'p' para os produtos soltos.
const soltos = it => (it.prods || []).filter(x => !x.kitId && !x.svc);
export function etapasDe(it) {
  const ps = soltos(it), tem = temEtapas(it), L = [];
  (it.prods || []).forEach((x, k) => {
    if (x.svc) { const sv = svcDe(x.svc); L.push({ key: String(k), x, q: +x.q || 0, nome: sv ? nomeDe(sv) : 'Serviço tirado da lista', min: minLinha(x), prods: sv ? plana(sv.prods) : [], sv }); }
    else if (x.kitId) { const kt = etapaDe(x); L.push({ key: String(k), x, q: +x.q || 0, nome: kt ? kt.nome : 'Etapa apagada', min: minLinha(x), prods: kt ? kt.prods || [] : [], orig: kitDe(x.kitId), pessoal: !!x.kit, sv: /^svc:/.test(x.kitId) ? svcDe(x.kitId.slice(4)) : null }); }
  });
  const p = { key: 'p', q: 1, nome: it.et0 || (ps.length || !tem ? (/colora/.test(norm(catDe(it))) ? 'Cor' : 'Produtos') : 'Entre processos'), min: +it.min || 0, prods: ps };
  if (ps.length || !tem) L.unshift(p); else if (p.min) L.push(p);
  return L;
}
// grava o conteúdo de uma etapa no serviço: muda só neste serviço (a etapa guardada e os outros serviços ficam iguais)
function poeEtapa(it, key, n) {
  delete it.incl;
  if (key === 'p') { const e = etapasDe(it).find(z => z.key === 'p'); if (e && n.nome !== e.nome) it.et0 = n.nome; it.min = +n.min || 0; it.prods = n.prods.concat((it.prods || []).filter(x => x.kitId || x.svc)); return it; }
  const x = it.prods[+key]; if (!x) return it;
  it.prods[+key] = { kitId: x.svc ? 'svc:' + x.svc : x.kitId, q: x.q, kit: { nome: n.nome, min: +n.min || 0, prods: n.prods } };
  const m0 = x.min0 || (!x.kit && +x.min) || 0; if (m0) it.prods[+key].min0 = m0; // minutos estimados desta linha, para «Repor original»
  return it;
}

// produto fora do stock, escrito à mão, com valor estimado por vez: { man: true, nome, custo }
function manRow(x, k, c) {
  return `<div class="pr-p" data-k="${k}"><div class="pr-pn"><b>${h(x.nome)}</b><small>fora do stock · valor estimado por vez</small></div>
    <div class="pr-pq"><input data-cu inputmode="decimal" value="${+x.custo > 0 ? money(x.custo) : ''}" placeholder="0,00" aria-label="Valor estimado"><span class="pr-x">€</span>
    <span class="pr-pc">${falta(x) ? '<i class="pr-dn">falta valor</i>' : eur(linhaCusto(x, c))}</span><button class="icon-btn sm" data-pdel aria-label="Tirar produto">${icon('x', 14)}</button></div></div>`;
}
function prodsHtml(it, c, ml) {
  return `<div class="pr-prods">${(it.prods || []).map((x, k) => { if (x.man) return manRow(x, k, c); const p = db.get('products', x.productId), f = falta(x), un = p ? precoUnProd(p) : 0, t = p ? tamNum(p) : 0;
          return `<div class="pr-p" data-k="${k}"><div class="pr-pn"><b>${h(p ? p.nome : 'Produto apagado')}</b><small>${p ? (un ? eur(un) : 'sem preço') + (t ? ' / ' + ml(t) + ' ml' : '') : ''}${x.un === 'pump' || x.un === 'colher' ? ` · 1 ${UN[x.un]} = ${ml(fator(p, x.un, c))} ml` : ''}</small>
            ${p && x.un === 'uso' ? (() => { const e = estimaUsos(p), dd = d => d.split('-').reverse().slice(0, 2).join('/');
              return `<label class="pr-tam">1 embalagem dá para <input data-usos inputmode="numeric" value="${+p.usos > 0 ? p.usos : ''}" placeholder="${e && e.usos ? e.usos : '?'}"> usos</label>
              <small class="pr-est">${!e ? 'Sem consumos registados no último ano: escreve quantas clientes dá uma embalagem.' : !e.serv ? `${ml(e.n)} embal. gastas desde ${dd(e.d0)}, mas sem serviços feitos com este nome no precário.` : `Pelos registos: ${ml(e.n)} embal. desde ${dd(e.d0)} em ${e.serv} serviços → ~${e.usos} usos${t ? ` (≈ ${ml(Math.round(t / e.usos * 10) / 10)} ml por uso)` : ''}${+p.usos !== e.usos ? ` <button class="lnk" data-usaest="${e.usos}">Usar</button>` : ''}${e.n < 2 ? ' · ainda poucos dados' : ''}`}</small>`; })() : ''}
            ${p && !t && x.un !== 'uso' ? `<label class="pr-tam">Embalagem de <input data-tam inputmode="decimal" placeholder="ex.: 1000"> g/ml</label>` : ''}
            ${p && x.un === 'pump' ? `<label class="pr-tam">1 pump deste = <input data-pump inputmode="decimal" value="${p.pumpMl ? ml(p.pumpMl) : ''}" placeholder="${ml(c.pump)}"> ml</label>` : ''}</div>
            <button class="btn sm pr-tr" data-troca>Trocar</button><button class="icon-btn sm" data-pdel aria-label="Tirar produto">${icon('x', 14)}</button>
            <div class="pr-pq"><input data-q inputmode="decimal" value="${x.q === '' || x.q == null ? '' : ml(x.q)}" placeholder="0" aria-label="Quantidade"><select data-un aria-label="Unidade">${Object.entries(UN).map(([k2, v]) => `<option value="${k2}"${x.un === k2 ? ' selected' : ''}>${v}</option>`).join('')}</select>
            <span class="pr-pc">${f ? `<i class="pr-dn">falta ${f}</i>` : eur(linhaCusto(x, c))}</span></div></div>`; }).join('')}
          <input class="pr-ps" data-ps placeholder="+ Juntar produto…" autocomplete="off"><div class="card res-list" data-pres hidden></div></div>`;
}
// linhas «quantidade unidade produto … custo» (etapa guardada, só de leitura)
const linhaTxt = (x, ml) => { if (x.man) return x.nome; const p = db.get('products', x.productId); return p ? `${x.q === '' || x.q == null ? '?' : ml(x.q)} ${UN[x.un] || 'g'} ${p.nome}` : 'Produto apagado'; };
const linhasLista = (prods, c, ml) => (prods || []).map(x => `<div class="li"><span>${h(linhaTxt(x, ml))}</span><span>${falta(x) ? `<i class="pr-dn">falta ${falta(x)}</i>` : eur(linhaCusto(x, c))}</span></div>`).join('');
// fim do cartão da etapa guardada: produtos + custo do salão nesse tempo
function kitFim(k, c, B) {
  const prod = kitCusto(k, c), min = +k.min || 0, h0 = B.custoMin * 60;
  if (!min) return `<div class="li tot"><span>Produtos de cada vez</span><span>${eur(prod)}</span></div>`;
  return `<div class="li"><span>Produtos</span><span>${eur(prod)}</span></div>
    <div class="li"><span>${min} min a ${eur(h0)}/h<small>custo do salão</small></span><span>${eur(h0 * min / 60)}</span></div>
    <div class="li tot"><span>Custo da etapa</span><span>${eur(prod + h0 * min / 60)}</span></div>`;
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
  if (pc.metas) { const sid = {}; for (const [k, v] of Object.entries(pc.metas.sid || {})) { const s = servDaqui(k); if (s) sid[s.id] = v; } const meu = metas(); pc.metas = { cat: Object.assign({}, meu.cat, pc.metas.cat), sid: Object.assign({}, meu.sid, sid) }; }
  return { its, ks, faltam: [...faltam], campos, precif: Object.assign({}, db.settings().precif || {}, pc, { itens: mais(its, itens()), kits: mais(ks, kits()) }) };
}
export async function gravarPrecif(r) {
  for (const [id, v] of r.campos) { const p = db.get('products', id); if (p) await db.put('products', Object.assign({}, p, v)); }
  await db.saveSettings({ precif: r.precif });
}
// Lista das etapas de um serviço (ou da cópia da calculadora): fechada mostra nome, tempo e produtos; aberta muda-se tudo ali
let aberta = null; // etapa aberta: '<id do serviço>|<key>'
let detAb = false;
function etapasHtml(it, c, ml, guardar) {
  const L = etapasDe(it);
  return `<div class="pr-ets">${L.map((e, i) => {
    const cu = e.prods.reduce((t, x) => t + linhaCusto(x, c), 0) * e.q, fl = e.prods.some(x => falta(x)), nota = e.sv ? (e.pessoal ? 'mudada só aqui' : 'serviço') : e.pessoal && e.orig ? 'mudada só aqui' : '';
    return `<section class="card pr-et${aberta === it.id + '|' + e.key ? ' ab' : ''}" data-et="et:${e.key}">
      <div class="pr-eh"><button class="pr-en" data-abre aria-label="Abrir etapa ${h(e.nome)}"><b>${i + 1} · ${h(e.nome)}${e.q !== 1 ? ` <small>× ${ml(e.q)}</small>` : ''}</b><small>${e.prods.length ? h(e.prods.map(x => linhaTxt(x, ml)).join(' · ')) : 'sem produtos'}</small></button>
        <span class="pr-ev"><label><input data-f="min" inputmode="numeric" value="${e.min || ''}" placeholder="0" aria-label="Minutos de ${h(e.nome)}"> min</label><small>${fl ? '<i class="pr-dn">falta preencher</i>' : eur(cu)}</small></span></div>
      <div class="pr-eb"><label class="pr-ac">Nome <input data-f="nome" value="${h(e.nome)}" autocomplete="off"></label>
        ${prodsHtml(e, c, ml)}
        ${nota ? `<small class="muted">${e.sv ? (e.pessoal ? `Mudada só aqui: «${h(nomeDe(e.sv))}» fica igual.` : 'Vem de outro serviço. O que mudares aqui não muda esse serviço.') : 'Mudada só neste serviço.'}</small>` : e.orig ? '<small class="muted">O que mudares aqui fica só neste serviço.</small>' : ''}
        <div class="pr-ea">${e.key !== 'p' ? `<label class="pr-vz">Vezes <input data-vz inputmode="decimal" value="${ml(e.q)}"></label>${i ? '<button class="btn sm" data-sobe>↑ Subir</button>' : ''}` : ''}
          ${e.pessoal && (e.orig || e.sv) ? '<button class="btn sm" data-orig>Repor original</button>' : ''}
          ${guardar && e.pessoal ? `<button class="btn sm" data-todos>${e.orig ? 'Mudar em todos' : 'Guardar para outros serviços'}</button>` : ''}
          <button class="btn sm" data-etdel>Tirar etapa</button></div></div></section>`; }).join('')}
    <div class="card pr-je" data-je><input data-js type="search" placeholder="+ Juntar etapa…" autocomplete="off" aria-label="Juntar etapa"><div class="res-list" data-jr hidden></div></div></div>`;
}
// «Cobras · Custo · Rende por hora» + conta explicada; na Calculadora (partida = serviço de onde se copiou) o meio é o mínimo
function resumoHtml(it, r, B, c, partida) {
  const s = it.sid && db.get('services', it.sid), pad = s && +s.dur > 0 ? +s.dur : minDe(it), e = minDe(it), sum = c.tempoModo === 'etapas', porH = r.min && r.atual;
  return `<div class="pr-3"><label><small>Cobras</small><span><input data-f="preco" inputmode="decimal" value="${r.atual ? money(r.atual) : ''}" placeholder="0,00"> €</span></label>
      <div><small>${partida ? 'Pelo menos' : 'Custo'}</small><b>${eur(partida ? r.sug : r.custo)}</b></div>
      <div><small>Rende/hora</small><b class="${porH ? r.cls : ''}">${porH ? eur(r.lucroH) : '—'}</b></div></div>
    ${!r.min ? '<p class="pr-vd pr-dn">Falta o tempo do serviço.</p>' : !partida || !r.atual ? '' : r.falta ? `<p class="pr-vd pr-dn">Sobe ${eur(r.falta)} para renderes o mesmo por hora</p>` : `<p class="pr-vd pr-up">✓ ${r2(r.atual - r.sug) >= 0.5 ? eur(r.atual - r.sug) + ' acima do mínimo: mantém' : 'No mínimo'}</p>`}
    ${partida ? `<small class="muted">«Pelo menos» = o preço que rende o mesmo por hora que «${h(nomeDe(partida.it))}» (${eur(Math.max(0, partida.r.lucroH))}/h).</small>` : ''}
    ${sum ? `<p class="muted">${r.min} min, a soma das etapas.</p>` : `<label class="pr-ac">Tempo no salão <input data-f="dur" inputmode="numeric" value="${+it.dur > 0 ? +it.dur : ''}" placeholder="${pad || 0}"> min <small class="muted">${s && !(+it.dur > 0) ? 'do precário' : ''}${e ? ` · etapas ${e} min` : ''}</small></label>`}
    <details class="pr-det"${detAb ? ' open' : ''}><summary>Ver a conta</summary>
      <div class="li"><span>Preço</span><span>${eur(r.atual)}</span></div>
      <div class="li"><span>− Produtos</span><span>${eur(r.prod)}</span></div>
      <div class="li"><span>− Despesas do salão <small class="muted">${r.min} min a ${eur(B.custoMin * 60)}/h</small></span><span>${eur(r.tempo)}</span></div>
      <div class="li tot"><span>Fica para ti</span><span>${eur(r.lucro)}</span></div>
      <div class="li tot"><span>Por hora <small class="muted">÷ ${ml2(r.min / 60)} h</small></span><span>${r.min ? eur(r.lucroH) : '—'}</span></div></details>`;
}
const ml2 = v => money(v).replace(/,00$/, '');
let foco = null; // depois de juntar um produto, o cursor vai para a quantidade dele
// Calculadora de preços: cópia de um serviço da lista, editável (gramas, outra marca, etapas, tempo), só neste aparelho
// (localStorage 'salao.calc'); mínimo = o que rende o mesmo por hora que o serviço de partida
// com cliente (Ficha › Calcular preço, #/calc/<id>) cada cliente tem o seu cálculo; «Guardar na ficha» grava em client.orcs
let calc = null, calcK = null;
function abreCalc(cid) {
  const k = 'salao.calc' + (cid ? '.' + cid : ''); if (k === calcK) return; calcK = k;
  try { calc = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { calc = null; }
}
const guardaCalc = () => { try { localStorage.setItem(calcK, JSON.stringify(calc)); } catch (e) { /* sem memória: fica só nesta sessão */ } };
export const arred = v => Math.ceil(v * 2 - 1e-9) / 2;
function calcHtml(G, B, c, ml, cl) {
  const T = [...G.values()].flat().map(x => x.it), std = calc && T.find(x => x.id === calc.std);
  const h0 = `<div class="card pr-base"><div class="fld"><label for="pc-std">Que serviço?</label><select id="pc-std"><option value="">Escolhe um serviço…</option>${[...G].map(([k, L]) => `<optgroup label="${h(k)}">${L.map(({ it: x }) => `<option value="${x.id}"${std && x.id === std.id ? ' selected' : ''}>${h(nomeDe(x))}</option>`).join('')}</optgroup>`).join('')}</select></div></div>`;
  if (!std || !calc.it) return h0;
  const it = calc.it, r0 = calcula(std, B), r = calcula(it, B, r0.lucroH);
  return h0 + `<div class="card pr-it" data-calc="calc">
    <div class="pr-hd"><b class="pr-tit">${h(nomeDe(std))} <small class="muted">· ${cl ? 'para ' + h(cl.nome) : 'para esta cliente'}</small></b><button class="btn sm" data-reset>Recomeçar</button></div>
    ${resumoHtml(it, r, B, c, { it: std, r: r0 })}</div>
    <h3 class="pr-h3">Etapas <small class="muted">Muda o que for diferente nesta cliente. O serviço fica igual.</small></h3>
    ${etapasHtml(it, c, ml, false)}
    ${cl ? `<div class="card pr-it"><label class="pr-nt">Notas do orçamento<textarea id="pc-notas" rows="2" placeholder="Ex.: cabelo muito comprido, usei outra marca…">${h(calc.notas || '')}</textarea></label>
      <button class="btn primary pr-gd" data-gficha>Guardar na ficha de ${h(cl.nome.split(' ')[0])}</button></div>` : ''}`;
}
// Lista de serviços: o precário inteiro por categoria + os escritos à mão; uma linha por serviço (ou por variante)
let filtro = '', porRende = false, ultimo = null; // pesquisa e último serviço aberto (para voltar à lista no mesmo sítio)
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
  const T = [...g].flatMap(([k, l]) => l.map(x => Object.assign(x, { k, r: calcula(x.it, B) }))), F = T.filter(x => x.it.ok);
  const linha = ({ it, novo, r, k }, comCat) => { const n = nomeDe(it);
    return `<a class="li btnli pr-sv" href="#/precos/${it.id}" data-sv1="${it.id}" data-n="${h(norm(n + ' ' + catDe(it) + ' ' + (it.sub || '')))}"><span><b>${h(n)}</b><small>${comCat ? h(k) + ' · ' : ''}${eur(r.atual)} · ${r.min} min${novo ? '' : ' · custo ' + eur(r.custo)}</small></span>
      <span class="pr-v">${it.ok ? r.min && r.atual ? `<b class="pr-rh ${r.cls}">${eur(r.lucroH)}</b><small>por hora</small>` : `<small class="muted">sem ${r.min ? 'preço' : 'tempo'}</small>` : `<small class="muted">${novo ? 'por fazer' : 'por acabar'}</small>`}</span></a>`; };
  const R = F.filter(x => x.r.min && x.r.atual).sort((a, b) => b.r.lucroH - a.r.lucroH);
  const grupo = (n, L, corpo) => `<div class="group" data-gr><div class="ghd"><span class="gn">${h(n)}</span><span>${L.length}</span></div>${corpo}</div>`;
  return `<header class="scr-hd"><div class="ttl"><h1>Preços</h1><p class="sub">Quanto rende cada serviço por hora, já sem produtos nem despesas do salão (${eur(B.custoMin * 60)}/h)</p></div></header>${abas}
    ${T.length ? `<input class="pr-fl" data-fl placeholder="Procurar serviço…" autocomplete="off" aria-label="Procurar serviço" value="${h(filtro)}">` : '<p class="muted">Ainda não há serviços no precário.</p>'}
    ${R.length ? `<div class="chips pr-mk"><button class="chip${porRende ? '' : ' on'}" data-so="0">Por categoria</button><button class="chip${porRende ? ' on' : ''}" data-so="1">Os que rendem mais</button></div>` : ''}
    <div class="groups">${porRende && R.length ? grupo('Do que rende mais para o que rende menos', R, R.map(x => linha(x, true)).join(''))
      : [...g].map(([k, l]) => grupo(k, l, l.map((x, i) => (x.it.sub && x.it.sub !== (l[i - 1] || { it: {} }).it.sub ? `<div class="pr-sub">${h(x.it.sub)}</div>` : '') + linha(x)).join(''))).join('')}</div>
    <p class="muted" data-nada hidden>Nenhum serviço com esse nome.</p>
    <button class="pr-nl" data-nvab>${icon('plus', 16)} Adicionar serviço fora do precário</button>
    <div class="pr-nvb" data-nvb hidden><input id="pr-nv" placeholder="Nome do serviço…" aria-label="Nome do serviço" autocomplete="off"></div>`;
}
function umServico(it, T, B, c, ml) {
  const i = T.findIndex(x => x.it.id === it.id), a = T[i - 1], b = T[i + 1], s = it.sid && db.get('services', it.sid), r = calcula(it, B);
  const dif = s && Math.abs((+it.preco || 0) - (+s.preco || 0)) >= 0.005;
  return `<a class="back" href="#/precos">‹ Preços</a><header class="scr-hd"><div class="ttl"><h1>${h(nomeDe(it))}</h1><p class="sub">${h(catDe(it))}${it.sub ? ' · ' + h(it.sub) : ''}${dif ? ' · no precário: ' + eur(s.preco) : ''}</p></div></header>
    <div class="card pr-it" data-it="${it.id}">${resumoHtml(it, r, B, c)}
      ${s ? `<label class="pr-ac">Valor hora para orçamentos <input data-ms inputmode="decimal" value="${metas().sid[s.id] ? ml(metas().sid[s.id]) : ''}" placeholder="${metas().cat[s.cat || 'Outros'] ? ml(metas().cat[s.cat || 'Outros']) : '—'}"> €/h <small class="muted">${metas().cat[s.cat || 'Outros'] ? 'vazio = o da categoria' : 'opcional'}</small></label>` : ''}
      ${it.ok ? '' : '<button class="btn primary pr-gd" data-gd>Está pronto</button><small class="muted">Só os serviços prontos mostram na lista quanto rendem.</small>'}</div>
    <h3 class="pr-h3">Etapas <small class="muted">Toca numa para mudar produtos e quantidades</small></h3>
    ${etapasHtml(it, c, ml, true)}
    <div class="card pr-it" data-it="${it.id}">
      ${fixo(it) ? '' : `<label class="pr-ac">Nome <input data-f="nome" value="${h(it.nome)}" autocomplete="off"></label>`}
      ${it.sid ? '' : `<label class="pr-ac">Categoria <select data-cat>${[...new Set(['Outros', ...M.services().map(x => x.cat || 'Outros'), catDe(it)])].map(x => `<option${x === catDe(it) ? ' selected' : ''}>${h(x)}</option>`).join('')}</select></label>`}
      <label class="pr-ac">Grupo <small class="muted">opcional</small> <input data-sub list="pr-subs" value="${h(it.sub || '')}" placeholder="ex.: Casos específicos" autocomplete="off"><datalist id="pr-subs">${[...new Set(itens().filter(x => x.sub && catDe(x) === catDe(it)).map(x => x.sub))].map(x => `<option value="${h(x)}">`).join('')}</datalist></label>
      <div class="pr-ea"><button class="btn sm" data-dup>Duplicar</button>${fixo(it) ? '' : '<button class="btn sm" data-rm>Tirar da lista</button>'}</div></div>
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
  const abas = `<div class="chips pr-tabs">${[['serv', 'precos', 'Preços'], ['etapas', 'etapas', 'Etapas'], ['calc', 'calc', 'Calculadora'], ['defs', 'precos/definicoes', 'Definições']].map(([k, to, t]) => `<a class="chip${aba === k ? ' on' : ''}" href="#/${to}">${t}</a>`).join('')}</div>`;
  const G = aba === 'serv' || aba === 'calc' ? linhasServ() : null, T = G ? [...G.values()].flat() : [];
  // página de um serviço; o que ainda não foi precificado (novoTodos) só se grava com a primeira alteração
  const pg = aba === 'serv' && args[1] ? (T.find(x => x.it.id === args[1]) || T.find(x => args[1] === 'sv-' + x.it.sid) || {}).it : null;
  if (aba === 'serv' && args[1] && !pg) history.replaceState(null, '', '#/precos'); // apagado: fica a lista
  el.innerHTML = aba === 'serv' ? (pg ? umServico(pg, T, B, c, ml) : servicosHtml(G, B, abas))
    : aba === 'calc'
    ? args[2] === 'pop' ? `${cl ? `<p class="muted">Para ${h(cl.nome)}</p>` : ''}${calcHtml(G, B, c, ml, cl)}` : `<header class="scr-hd"><div class="ttl"><h1>${cl ? 'Calculadora de preços' : 'Precificação'}</h1><p class="sub">${cl ? 'Para ' + h(cl.nome) + ' · ' : ''}Quanto cobrar, a partir de um serviço</p></div></header>${cl ? '' : abas}${cl ? `<a class="back" href="#/cliente/${cl.id}">‹ Ficha de ${h(cl.nome)}</a>` : ''}${calcHtml(G, B, c, ml, cl)}`
    : aba === 'etapas'
    ? `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">Produtos e tempo de cada etapa (lavagem, styling…)</p></div></header>
    ${abas}
    <p class="muted">Cada etapa (lavagem, styling…) tem os produtos que gastas nela. Juntam-se a um serviço em «+ Juntar etapa». O que mudares aqui muda em todos os serviços com a etapa, menos nos que têm a sua versão.</p>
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
      ${prodsHtml(k, c, ml)}
      ${kitFim(k, c, B)}${emN}
      <button class="btn primary pr-gd" data-gd>Guardar</button></div>`; }).join('')}
    <div class="card pr-add"><input id="pr-nk" placeholder="+ Nova etapa (escreve o nome)…" autocomplete="off"></div>`
    : `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">Como se fazem as contas</p></div></header>
    ${abas}
    <div class="card pr-base"><b>Tempo que conta</b><div class="chips" data-tm><button class="chip${c.tempoModo !== 'etapas' ? ' on' : ''}" data-v="salao">Cliente no salão</button><button class="chip${c.tempoModo === 'etapas' ? ' on' : ''}" data-v="etapas">Soma das etapas</button></div>
      <small class="muted">${c.tempoModo === 'etapas' ? 'Mudar o tempo de uma etapa muda logo quanto o serviço rende por hora.' : 'Conta a duração do precário, com pausas (ou a que escreveres no serviço). O tempo das etapas é só informação.'}</small></div>
    <div class="card pr-base"><b>Valor hora para orçamentos</b>
      <small class="muted">Quanto queres que renda cada hora, já sem produtos nem salão. Serve para a sugestão de preço na calculadora das marcações. Um serviço pode ter o seu, na página dele.</small>
      ${[...new Set(M.services().map(s => s.cat || 'Outros'))].map((k, i) => `<div class="li in"><label for="pr-mt${i}">${h(k)}</label><span><input id="pr-mt${i}" data-mc="${h(k)}" inputmode="decimal" value="${metas().cat[k] ? ml(metas().cat[k]) : ''}" placeholder="—"> €/h</span></div>`).join('')}</div>
    <div class="card pr-base"><b>Conversões</b>
      <div class="li in"><label for="pr-cl">1 colher de sopa</label><span><input id="pr-cl" inputmode="decimal" value="${ml(c.colher)}"> ml</span></div>
      <div class="li in"><label for="pr-pp">1 pump<small>por defeito; cada produto pode ter o seu</small></label><span><input id="pr-pp" inputmode="decimal" value="${ml(c.pump)}"> ml</span></div>
      <small class="muted">Gramas e ml contam igual (em cremes, máscaras e champôs a diferença é pequena). Para acertar um pump: carrega 5 vezes para uma colher de sopa (15 ml) e vê quantas enche.</small></div>
    <div class="card pr-base"><b>Custo do salão por hora</b>
      <small class="muted">Conta sempre em cada serviço, pelo tempo que a cliente está no salão. O teu ordenado não entra: o ganho por hora é o que levas para casa. Toca numa despesa para a pôr a contar ou não.</small>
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
  ao('#pr-cl', 'colher', v => num(v) > 0 ? num(v) : 15);
  ao('#pr-pp', 'pump', v => num(v) > 0 ? num(v) : 3);
  el.querySelectorAll('[data-desp]').forEach(b => (b.onclick = () => { const x = expenses().find(e => e.id === b.dataset.desp); if (x) guarda({ desp: Object.assign({}, conf().desp || {}, { [x.id]: !contaDesp(x) }) }); }));
  el.querySelectorAll('[data-mc]').forEach(i => (i.onchange = () => poeMeta('cat', i.dataset.mc, num(i.value))));
  const ms = q('[data-ms]'); if (ms) ms.onchange = () => poeMeta('sid', pg.sid, num(ms.value));
  const tm0 = q('[data-tm]'); if (tm0) tm0.onclick = e => { const b = e.target.closest('[data-v]'); if (b) guarda({ tempoModo: b.dataset.v }); };

  // serviço fora do precário: uma linha só; ao tocar abre a caixa do nome e, com o nome escrito, a página dele
  const nv = q('#pr-nv'), nva = q('[data-nvab]'), nvb = q('[data-nvb]');
  if (nva) { nva.onclick = () => { nva.hidden = true; nvb.hidden = false; nv.focus(); };
    nv.onblur = () => { if (!nv.value.trim()) { nvb.hidden = true; nva.hidden = false; } };
    nv.onkeydown = e => { if (e.key === 'Escape') { nv.value = ''; nv.blur(); } else if (e.key === 'Enter') nv.blur(); };
    nv.onchange = async () => { const t = nv.value.trim(); if (!t) return; const id = db.uid(); await guardaItens(itens().concat([{ id, nome: t, preco: 0, min: 0, vt: 2, prods: [] }])); location.hash = '#/precos/' + id; }; }

  // cada serviço da lista e cada conjunto: campos, produtos
  const ligar = (card, id, getL, setL, serv) => {
    let fechou = false; // depois de Guardar, o «change» de um campo que perde o foco já não mexe (reabria o cartão)
    const qq = s => card.querySelector(s), grava = f => setL(getL().map(x => (x.id === id ? f(JSON.parse(JSON.stringify(x))) || x : x))), muda = (_, f) => !fechou && grava(f);
    const campo = (it, i) => { const k = i.dataset.f, v = k === 'nome' ? i.value.trim() || it.nome : Math.max(0, num(i.value)); it[k] = v; };
    const ct = qq('[data-cat]'); if (ct) ct.onchange = () => muda(id, it => { it.cat = ct.value; return it; });
    const sb = qq('[data-sub]'); if (sb) sb.onchange = () => muda(id, it => { const v = sb.value.trim(); if (v) it.sub = v; else delete it.sub; return it; });
    const dup = qq('[data-dup]'); if (dup) toque(dup, async () => { const L0 = getL().slice(), i = L0.findIndex(x => x.id === id), cp = JSON.parse(JSON.stringify(L0[i])); cp.id = db.uid(); cp.nome = nomeDe(L0[i]) + ' (cópia)'; delete cp.ok; delete cp.incl; L0.splice(i + 1, 0, cp); await setL(L0.slice()); toast('Duplicado: muda o nome e as etapas'); location.hash = '#/precos/' + cp.id; });
    const ed = qq('[data-ed]'); if (ed) { ed.onclick = () => { viaEd.add(id); muda(id, it => { delete it.ok; return it; }); }; return; }
    // Guardar: lê o que está escrito nos campos (mesmo sem ter saído do campo) e passa a lista
    const gd = qq('[data-gd]'); let feito = false;
    if (gd) gd.onpointerdown = gd.onclick = e => { if (feito) return; feito = true; e.preventDefault();
      muda(id, it => {
        card.querySelectorAll('[data-f]').forEach(i => campo(it, i));
        card.querySelectorAll('[data-k]').forEach(row => { const x = it.prods[+row.dataset.k], qi = row.querySelector('[data-q]'), ci = row.querySelector('[data-cu]'); if (x && qi) x.q = qi.value.trim() ? Math.max(0, num(qi.value)) : x.q; if (x && ci) x.custo = Math.max(0, num(ci.value)); });
        it.ok = true; return it; }); fechou = true; };
    // aberto com «Editar»: tocar fora do cartão guarda e fecha (como o botão Guardar)
    if (gd && viaEd.has(id)) fora(card, () => card.isConnected, () => { viaEd.delete(id); gd.click(); });
    card.querySelectorAll('[data-f]').forEach(i => (i.onchange = () => muda(id, it => { campo(it, i); return it; })));
    const rmb = qq('[data-rm]'); if (rmb) rmb.onclick = async () => { const it = getL().find(x => x.id === id); if (await confirmBox(serv ? 'Tirar «' + it.nome + '» da lista da precificação? (o precário não muda)' : 'Apagar a etapa «' + it.nome + '»? (sai dos serviços onde estiver)', serv ? 'Tirar' : 'Apagar', true)) setL(getL().filter(x => x.id !== id)); };
    card.querySelectorAll('[data-k]').forEach(row => {
      const k = +row.dataset.k, r = s => row.querySelector(s);
      const cu = r('[data-cu]'); if (cu) cu.onchange = e => muda(id, it => { it.prods[k].custo = Math.max(0, num(e.target.value)); return it; });
      const rq = r('[data-q]'); if (rq) rq.onchange = e => muda(id, it => { it.prods[k].q = e.target.value.trim() ? Math.max(0, num(e.target.value)) : ''; return it; });
      const su = r('[data-un]'); if (su) su.onchange = e => muda(id, it => { it.prods[k].un = e.target.value; return it; });
      const tr = r('[data-troca]'); if (tr) toque(tr, async () => { const x = getL().find(z => z.id === id).prods[k], np = await escolheProd(x, c, ml); if (!np) return;
        if (x.un !== 'uso' && !tamNum(np)) await perguntaTam(np); await muda(id, it => { it.prods[k].productId = np.id; return it; }); });
      r('[data-pdel]').onclick = () => muda(id, it => { it.prods.splice(k, 1); return it; });
      const pid = getL().find(x => x.id === id).prods[k].productId;
      const tm = r('[data-tam]'); if (tm) tm.onchange = () => { const p = db.get('products', pid), v = num(tm.value); if (p && v > 0) db.put('products', Object.assign(p, { tam: ml(v) + ' ml' })); };
      const pu = r('[data-usos]'); if (pu) pu.onchange = () => { const p = db.get('products', pid), v = Math.round(num(pu.value)); if (!p) return; if (v > 0) p.usos = v; else delete p.usos; db.put('products', p); };
      const ue = r('[data-usaest]'); if (ue) ue.onclick = () => { const p = db.get('products', pid); if (p) db.put('products', Object.assign(p, { usos: +ue.dataset.usaest })); };
      const pp = r('[data-pump]'); if (pp) pp.onchange = () => { const p = db.get('products', pid), v = num(pp.value); if (!p) return; if (v > 0) p.pumpMl = v; else delete p.pumpMl; db.put('products', p); };
    });
    const ps = qq('[data-ps]'), pr = qq('[data-pres]');
    if (!ps) return;
    ps.oninput = () => {
      const w = norm(ps.value.trim()).split(/\s+/).filter(Boolean);
      const R = w.length ? S.products().filter(p => { const t = norm(p.nome + ' ' + S.catKey(p)); return w.every(x => t.includes(x)); }).slice(0, 12) : [];
      pr.innerHTML = R.map(p => `<button class="li btnli res" data-p="${p.id}"><span>${h(p.nome)}<small>${h(S.catKey(p))}${precoUnProd(p) ? ' · ' + eur(precoUnProd(p)) : ''}${tamNum(p) ? ' / ' + ml(tamNum(p)) + ' ml' : ''}</small></span></button>`).join('') + (w.length ? `<button class="li btnli res res-add" data-man>${icon('plus', 16)} Juntar «${h(ps.value.trim())}» (fora do stock, com valor estimado)</button>` : '');
      pr.hidden = !w.length;
    };
    pr.onclick = async e => {
      if (e.target.closest('[data-man]')) { const t = ps.value.trim(); let k = -1; muda(id, it => { it.prods = it.prods || []; it.prods.push({ man: true, nome: t, custo: '' }); k = it.prods.length - 1; return it; }); foco = { id, k }; return; }
      const b = e.target.closest('[data-p]'); if (!b) return; let p = db.get('products', b.dataset.p);
      if (!tamNum(p)) { await perguntaTam(p); p = db.get('products', p.id); } // não se sabe quanto vem na embalagem: pergunta
      let k = -1; muda(id, it => { it.prods = it.prods || []; it.prods.push({ productId: p.id, q: STY.test(norm(p.nome + ' ' + (p.cat || ''))) ? estML(p) : '', un: unDef(p) }); k = it.prods.length - 1; return it; }); foco = { id, k }; };
  };
  // um serviço ainda por fazer só se grava com a primeira alteração (ou Guardar)
  const lista = () => (pg && !itens().some(x => x.id === pg.id) ? itens().concat([pg]) : itens());
  // botão carregado com um campo a meio: o campo grava primeiro (senão o ecrã redesenhava-se e o toque perdia-se)
  function toque(b, f) { b.onmousedown = e => e.preventDefault(); b.onclick = async () => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); await fila; f(); }; }
  // etapas de um serviço ou da calculadora. ctx = { id, get(): item, muda(f), serv }
  function ligaEtapas(ctx) {
    const vis = k => { aberta = k == null ? null : ctx.id + '|' + k; el.querySelectorAll('[data-et]').forEach(x => x.classList.toggle('ab', k != null && x.dataset.et === 'et:' + k)); };
    el.querySelectorAll('[data-et]').forEach(card => {
      const id = card.dataset.et, key = id.slice(3), k = +key, b = s => card.querySelector(s), esta = () => aberta === ctx.id + '|' + key;
      ligar(card, id, () => etapasDe(ctx.get()).filter(e => e.key === key).map(e => ({ id, nome: e.nome, min: e.min, prods: e.prods })), L => ctx.muda(it => poeEtapa(it, key, L[0])));
      b('[data-abre]').onclick = () => vis(esta() ? null : key);
      fora(card, esta, () => setTimeout(() => { if (esta()) vis(null); }, 250)); // depois do toque, para o ecrã não saltar debaixo do dedo
      const vz = b('[data-vz]'); if (vz) vz.onchange = () => ctx.muda(it => { it.prods[k].q = Math.max(0, num(vz.value)) || 1; return it; });
      const sb = b('[data-sobe]'); if (sb) toque(sb, () => { let n = k - 1; ctx.muda(it => { while (n >= 0 && !it.prods[n].kitId && !it.prods[n].svc) n--; if (n < 0) return it; [it.prods[n], it.prods[k]] = [it.prods[k], it.prods[n]]; aberta = ctx.id + '|' + n; return it; }); });
      const og = b('[data-orig]'); if (og) toque(og, () => ctx.muda(it => { const x = it.prods[k]; it.prods[k] = /^svc:/.test(x.kitId) ? { svc: x.kitId.slice(4), q: x.q } : Object.assign({ kitId: x.kitId, q: x.q }, x.min0 ? { min: x.min0 } : {}); return it; }));
      toque(b('[data-etdel]'), async () => { const e = etapasDe(ctx.get()).find(z => z.key === key); if (!e || !await confirmBox(`Tirar a etapa «${e.nome}» deste serviço?`, 'Tirar', true)) return;
        aberta = null; ctx.muda(it => { delete it.incl; if (key === 'p') { it.min = 0; it.prods = it.prods.filter(x => x.kitId || x.svc); } else it.prods.splice(k, 1); return it; }); });
      const td = b('[data-todos]'); if (td) toque(td, async () => { const x = ctx.get().prods[k], kt = x.kit, o = kitDe(x.kitId), nid = o || !/^svc:/.test(x.kitId) ? x.kitId : db.uid();
        const n = itens().filter(z => z.id !== ctx.id && (z.prods || []).some(y => y.kitId === x.kitId && !y.kit)).length;
        if (o && !await confirmBox(`Mudar «${o.nome}» em todos os serviços?${n ? ` Está em mais ${n}.` : ''}`, 'Mudar em todos')) return;
        const nk = Object.assign({ id: nid }, o || { v: 2, ok: true }, kt);
        await guarda({ kits: o ? kits().map(z => (z.id === nid ? nk : z)) : kits().concat([nk]), itens: lista().map(z => { if (z.id !== ctx.id) return z; const m = JSON.parse(JSON.stringify(z)); m.prods[k] = { kitId: nid, q: x.q }; return m; }) });
        toast(o ? 'Mudada em todos os serviços' : 'Etapa guardada: já a podes juntar a outros serviços'); });
    });
    const js = q('[data-js]'), jr = q('[data-jr]'), je = q('[data-je]'); if (!js) return;
    const mostra = () => { const t = js.value.trim(), w = norm(t).split(/\s+/).filter(Boolean), casa = n => w.every(x => norm(n).includes(x));
      jr.innerHTML = kits().filter(z => casa(z.nome)).map(z => `<button class="li btnli res" data-kt="${z.id}"><span>${h(z.nome)}<small>${+z.min ? z.min + ' min · ' : ''}${eur(kitCusto(z, c))}</small></span></button>`).join('')
        + (w.length ? itens().filter(z => z.id !== ctx.id && z.id !== (calc || {}).std && casa(nomeDe(z))).map(z => `<button class="li btnli res" data-sv2="${z.id}"><span>${h(nomeDe(z))}<small>serviço · ${minDe(z)} min · ${eur(prodDe(z, c))}</small></span></button>`).join('') : '')
        + `<button class="li btnli res res-add" data-nova>${icon('plus', 16)} Nova etapa${t ? ` «${h(t)}»` : ''}</button>`; jr.hidden = false; };
    js.onfocus = js.oninput = mostra; fora(je, () => !jr.hidden, () => { jr.hidden = true; });
    jr.onclick = e => { const a = e.target.closest('[data-kt]'), s2 = e.target.closest('[data-sv2]'), n = e.target.closest('[data-nova]'); if (!a && !s2 && !n) return;
      const x = a ? { kitId: a.dataset.kt, q: 1 } : s2 ? { svc: s2.dataset.sv2, q: 1 } : { kitId: 'et-' + db.uid(), q: 1, kit: { nome: js.value.trim() || 'Nova etapa', min: 0, prods: [] } };
      ctx.muda(it => { it.prods = it.prods || []; if (!temEtapas(it) && !soltos(it).length) it.min = 0; delete it.incl; it.prods.push(x); aberta = ctx.id + '|' + (it.prods.length - 1); return it; }); };
  }
  el.querySelectorAll('.pr-det').forEach(d => (d.ontoggle = () => { detAb = d.open; }));
  el.querySelectorAll('[data-it]').forEach(card => ligar(card, card.dataset.it, lista, guardaItens, true));
  if (pg) {
    ultimo = pg.id;
    ligaEtapas({ id: pg.id, get: () => lista().find(x => x.id === pg.id), muda: f => guardaItens(lista().map(x => (x.id === pg.id ? f(JSON.parse(JSON.stringify(x))) : x))) });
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
    el.querySelectorAll('[data-so]').forEach(b => (b.onclick = () => { porRende = b.dataset.so === '1'; renderPrecos(el, args); }));
    if (ultimo) { const u = ultimo; ultimo = null; requestAnimationFrame(() => { const x = el.querySelector(`[data-sv1="${CSS.escape(u)}"]`); if (x && !x.hidden) x.scrollIntoView({ block: 'center' }); }); }
  }
  el.querySelectorAll('[data-kit]').forEach(card => ligar(card, card.dataset.kit, kits, guardaKits, false));
  // calculadora
  const rc = () => renderPrecos(el, ['calc', cl ? cid : '', args[2] || '']);
  // «quanto cobras agora»: com cliente, o preço dela para esse serviço do precário (pessoal ou do precário)
  const precoCli = sd => (cl && sd.sid && db.get('services', sd.sid) ? M.priceFor(cl.id, sd.sid, cl.famId).preco : 0);
  const novaCalc = id => { const sd = (T.find(x => x.it.id === id) || {}).it; calc = sd ? { std: id, it: Object.assign(JSON.parse(JSON.stringify(sd)), { id: 'calc', nome: nomeDe(sd), cat: catDe(sd), preco: precoCli(sd) }) } : null; aberta = null; if (calc) { delete calc.it.ok; delete calc.it.incl; } guardaCalc(); rc(); };
  const gf = q('[data-gficha]'); if (gf) toque(gf, () => { const c2 = db.get('clients', cid), sd = (T.find(x => x.it.id === calc.std) || {}).it; if (!c2 || !sd) return; const B9 = base(), r = calcula(calc.it, B9, calcula(sd, B9).lucroH);
    c2.orcs = [{ id: db.uid(), em: todayIso(), nome: nomeDe(sd), sug: r.sug, preco: r.atual, min: r.min, custo: r2(r.custo), ...((q('#pc-notas').value || '').trim() ? { notas: q('#pc-notas').value.trim() } : {}) }].concat(c2.orcs || []).slice(0, 20);
    db.put('clients', c2); toast('Guardado na ficha'); });
  const nt = q('#pc-notas'); if (nt) nt.oninput = () => { calc.notas = nt.value; guardaCalc(); };
  const cs = q('#pc-std'); if (cs) cs.onchange = () => novaCalc(cs.value);
  const cr = q('[data-reset]'); if (cr) cr.onclick = () => novaCalc(calc.std);
  const cc = q('[data-calc]'); if (cc) { const poe = x => { calc.it = x; guardaCalc(); setTimeout(rc); }; ligar(cc, 'calc', () => [calc.it], L2 => poe(L2[0]), true);
    ligaEtapas({ id: 'calc', get: () => calc.it, muda: f => poe(f(JSON.parse(JSON.stringify(calc.it)))) }); }
  const nk = q('#pr-nk'); if (nk) nk.onchange = () => { const t = nk.value.trim(); if (t) guardaKits(kits().concat([{ id: db.uid(), nome: t, prods: [] }])); };
  if (foco) { const f = foco; foco = null; requestAnimationFrame(() => { const i = el.querySelector(`[data-et="${f.id}"] [data-k="${f.k}"] :is([data-q],[data-cu]), [data-kit="${f.id}"] [data-k="${f.k}"] :is([data-q],[data-cu])`); if (i) { i.focus(); i.scrollIntoView({ block: 'center' }); } }); }
}

// Pergunta quanto vem na embalagem (quando o produto não tem tamanho no stock nem no nome); grava em product.tam
export function perguntaTam(p) {
  return new Promise(res => {
    let feito = false; const [cq, cu] = tamConhecido(p).split(' ');
    const pn = sheet(sheetHead('Quanto vem na embalagem?') + `<div class="form"><p><b>${h(p.nome)}</b><br><small class="muted">${h(S.catKey(p))}</small></p>
      <div class="row2"><div class="fld"><label for="pt-v">Quantidade</label><input id="pt-v" inputmode="decimal" placeholder="ex.: 1000" value="${cq || ''}" autofocus></div>
      <div class="fld"><label for="pt-u">Unidade</label><select id="pt-u"><option value="ml">ml</option><option value="g"${cu === 'g' ? ' selected' : ''}>g</option><option value="L"${cu === 'L' ? ' selected' : ''}>L</option><option value="kg">kg</option></select></div></div>
      <button class="btn primary big" data-ok>Guardar</button><button class="link" data-close>Não sei agora</button></div>`, { onClose: () => { if (!feito) res(false); } });
    pn.querySelector('[data-ok]').onclick = async () => {
      const v = num(pn.querySelector('#pt-v').value), u = pn.querySelector('#pt-u').value;
      if (!(v > 0)) { toast('Escreve quanto vem na embalagem'); return; }
      await db.put('products', Object.assign(p, { tam: money(v).replace(/,00$/, '') + ' ' + u })); feito = true; toast('Guardado no produto: ' + p.tam); res(true); pn.close();
    };
  });
}
// Trocar um produto por outro: os da mesma categoria primeiro, com o custo da mesma quantidade. Devolve o produto ou null
function escolheProd(x, c, ml) {
  return new Promise(res => {
    const at = db.get('products', x.productId), base0 = at ? linhaCusto(x, c) : 0; let sel = null;
    const pn = sheet(sheetHead('Trocar produto') + `<p class="muted">${at ? `Agora: <b>${h(linhaTxt(x, ml))}</b> · ${eur(base0)}` : ''}</p><input type="search" data-tq placeholder="Procurar produto…" autocomplete="off" aria-label="Procurar produto"><div class="res-list pr-tl" data-tl></div>`, { livre: true, onClose: () => res(sel) });
    const i = pn.querySelector('[data-tq]'), l = pn.querySelector('[data-tl]'), perto = p => (at && p.cat === at.cat ? 2 : 0) + (at && p.sub === at.sub ? 1 : 0);
    const mostra = () => { const w = norm(i.value.trim()).split(/\s+/).filter(Boolean);
      const P = S.products().filter(p => p.id !== x.productId && (w.length ? w.every(y => norm(p.nome + ' ' + S.catKey(p)).includes(y)) : !at || p.cat === at.cat)).sort((a, b) => perto(b) - perto(a)).slice(0, 60);
      l.innerHTML = P.map(p => { const y = Object.assign({}, x, { productId: p.id }), v = linhaCusto(y, c); return `<button class="li btnli res" data-p="${p.id}"><span>${h(p.nome)}<small>${h(S.catKey(p))}</small></span><span>${falta(y) ? `<small class="muted">falta ${falta(y)}</small>` : eur(v)}</span></button>`; }).join('') || '<p class="muted">Nenhum produto com esse nome.</p>'; };
    i.oninput = mostra; mostra();
    l.onclick = e => { const b = e.target.closest('[data-p]'); if (b) { sel = db.get('products', b.dataset.p); pn.close(); } };
  });
}
