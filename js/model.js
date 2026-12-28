// Regras do negócio: marcações, clientes, pagamentos, contas.
import * as db from './db.js';
import { todayIso, toMin, toHM, inRange, norm } from './util.js';

export const ESTADOS = { marcada: 'Marcação', pre: 'Pré-marcação', falta: 'Falta', cancelada: 'Cancelada' };
export const METODOS = ['Dinheiro', 'MB Way', 'Cartão', 'Transferência'];

// ---------- Clientes ----------
export const clients = () => db.all('clients').slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
export const client = id => db.get('clients', id);
// «Familiar» genérico (famId FAM): sobrinha, amiga… que vem uma vez; fica registado sem criar ficha nem nome (preços normais)
export const FAM = 'fam';
export function famMember(c, famId) { return c && famId ? (famId === FAM ? { id: FAM, nome: 'Familiar', generico: true } : (c.familia || []).find(f => f.id === famId) || null) : null; }
// Agregado: a cliente principal (cabeça), os familiares simples (c.familia, sem ficha própria) e as fichas completas
// que lhe juntaste (clientes normais com x.agregado = id da cabeça)
// Blacklist: clientes que não queres voltar a atender. Bolinha vermelha ao lado do nome em todo o lado.
export const bl = c => !!(c && c.blacklist);
export const blDot = c => (bl(c) ? '<i class="bl-dot" title="Blacklist" aria-label="Blacklist"></i>' : '');
export function cabeca(c) { const h = c && c.agregado && client(c.agregado); return h && h.id !== c.id ? h : c; }
export function completas(headId) { return headId ? clients().filter(x => x.agregado === headId && x.id !== headId) : []; }
// Várias pessoas do agregado na mesma marcação: um serviço para outra pessoa que não a da marcação leva
// «cid» (e «fid», se for familiar simples). Sem «cid», é para a pessoa da marcação (b.clientId / b.famId).
export const pesItem = (b, i) => (i.cid ? { clientId: i.cid, famId: i.fid || null } : { clientId: b.clientId, famId: b.famId || null });
const mesma = (p, q) => p.clientId === q.clientId && (p.famId || null) === (q.famId || null);
export function pessoas(b) { // a da marcação primeiro, sem repetir
  const R = [{ clientId: b.clientId, famId: b.famId || null }];
  for (const i of b.items || []) if (i.cid) { const p = pesItem(b, i); if (!R.some(q => mesma(p, q))) R.push(p); }
  return R;
}
export const temCli = (b, id) => b.clientId === id || (b.items || []).some(i => i.cid === id);
// fid: id do familiar, ou null = a própria cliente
export const ePessoa = (b, cid, fid) => pessoas(b).some(p => mesma(p, { clientId: cid, famId: fid }));
export const nomeUm = p => { const c = client(p.clientId), f = famMember(c, p.famId); return f ? f.nome : c ? c.nome : '?'; };
// põe a pessoa p num serviço
export function poePessoa(b, i, p) { delete i.cid; delete i.fid; if (!mesma(p, { clientId: b.clientId, famId: b.famId })) { i.cid = p.clientId; if (p.famId) i.fid = p.famId; } }
// Quem paga: um familiar simples (sem ficha completa) é pago pela pessoa principal do agregado; uma ficha completa paga o seu.
// Com «Separar pagamento» (pago.proprio) cada pessoa pagou o seu, familiares incluídos.
export const pagador = (b, p) => (b.pago && b.pago.proprio ? p : { clientId: p.clientId, famId: null });
export function pagadores(b) { const R = []; for (const p of pessoas(b).map(p => pagador(b, p))) if (!R.some(q => mesma(p, q))) R.push(p); return R; }
export const temFamSimples = b => pessoas(b).some(p => p.famId);
// a pessoa da marcação tem sempre algum serviço; se ficou sem nenhum, passa a ser a do primeiro
export function acertaPessoas(b) {
  const P = (b.items || []).map(i => pesItem(b, i)); if (!P.length) return;
  if (!P.some(p => mesma(p, { clientId: b.clientId, famId: b.famId }))) { b.clientId = P[0].clientId; b.famId = P[0].famId; }
  // com a pessoa principal e um familiar dela, a marcação fica em nome da principal (é ela que paga)
  if (b.famId && P.some(p => mesma(p, { clientId: b.clientId, famId: null }))) b.famId = null;
  b.items.forEach((i, n) => poePessoa(b, i, P[n]));
}
// Separar pagamento: tira os serviços da pessoa p para uma marcação só dela, às mesmas horas. Não grava nada:
// devolve { dela, resto }, cópias de b (resto fica com o id e a série)
export function separa(b, p) {
  const H = itemHoras(b.items), dela = JSON.parse(JSON.stringify(b)), resto = JSON.parse(JSON.stringify(b));
  const eDela = b.items.map(i => mesma(pesItem(b, i), p));
  for (const x of [dela, resto]) { x.items.forEach((i, n) => { i.desl = H[n][0]; }); x.items = x.items.filter((_, n) => eDela[n] === (x === dela)); acertaPessoas(x); acertaHoras(x); }
  for (const k of ['id', 'updatedAt', 'serie', 'gasto']) delete dela[k]; // o registo de gastos fica na marcação original
  resto.separado = true; // quem ficar por último também paga o seu
  return { dela, resto };
}
// muda de pessoa (fundir fichas, passar a ficha completa…): «muda» recebe a pessoa e devolve a nova, ou nada se fica igual
export function trocaPessoa(b, muda) {
  const P = (b.items || []).map(i => { const p = pesItem(b, i); return muda(p) || p; }), eu = { clientId: b.clientId, famId: b.famId || null }, m = muda(eu) || eu;
  b.clientId = m.clientId; b.famId = m.famId || null;
  (b.items || []).forEach((i, n) => poePessoa(b, i, P[n]));
}
// junta nomes de serviços com « + »; um serviço cujo nome já começa por «+» (ex.: «+ Tratamento») não fica com «+ +»
export const juntaServ = L => L.map(n => String(n || '').trim()).filter(Boolean).reduce((t, n, i) => (i ? t + ' + ' + n.replace(/^\+\s*/, '') : n), '');
export const servDe = (b, quem) => juntaServ((b.items || []).filter(i => quem(pesItem(b, i))).map(i => i.nome));
// parte do valor (recebido, ou por receber) que é dos serviços de quem interessa
export function valorDe(b, quem) {
  const L = b.items || [], meu = L.map(i => quem(pesItem(b, i))), todo = b.pago ? paidValue(b) : bTotal(b);
  if (meu.every(Boolean)) return todo;
  const pi = b.pago && b.pago.itens && b.pago.itens.length === L.length ? b.pago.itens : L, v = pi.map(i => +i.preco || 0), t = v.reduce((x, y) => x + y, 0);
  return t ? Math.round(todo * v.reduce((x, y, n) => x + (meu[n] ? y : 0), 0) / t * 100) / 100 : 0;
}
// nome na agenda: com várias pessoas, «Ana Silva + Rita»
export function whoName(b) {
  const P = pessoas(b);
  return whoUm(b) + P.slice(1).map(p => ' + ' + nomeUm(p).split(' ')[0]).join('');
}
export function whoUm(b) {
  const c = client(b.clientId);
  if (!c) return b.nomeLivre || 'Cliente';
  const f = famMember(c, b.famId);
  return f ? f.nome + ' (' + c.nome.split(' ')[0] + ')' : c.nome;
}
// Procura pelo nº de cliente (aceita «12», «nº 12», «#12»): devolve a cliente e, se for o nº de um familiar, o familiar
export function byNum(q) {
  const m = /^(?:n[.ºo°]*\s*|#\s*)?(\d{1,6})$/.exec(norm(q).trim()); if (!m) return null;
  const k = +m[1];
  for (const c of clients()) { if (+c.num === k) return { c, f: null }; const f = (c.familia || []).find(x => +x.num === k); if (f) return { c, f }; }
  return null;
}
// Procura por nome sem ligar a acentos, maiúsculas ou ordem das palavras: «ines» acha «Inês», «silva ana» acha «Ana Maria Silva».
// Aparece quem tem esse nome em qualquer posição (1.º, 2.º, apelido…), também nos familiares.
// Ordem: primeiro quem tem o nome em 1.º lugar, depois noutra posição, depois quem só o tem a meio de uma palavra (ana → Mariana).
const palavras = s => norm(s).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
function nivel(nome, qs) {
  const ws = palavras(nome); if (!ws.length) return -1;
  const j = ws.join(' ');
  if (!qs.every(t => j.includes(t))) return -1;
  if (!qs.every(t => ws.some(w => w.startsWith(t)))) return 2;
  return ws[0].startsWith(qs[0]) ? 0 : 1;
}
export function searchClients(q) {
  const qs = palavras(q), d = String(q || '').replace(/\D/g, '');
  if (!qs.length) return clients();
  const hit = byNum(q);
  const res = [];
  clients().forEach(c => {
    if (hit && c === hit.c) return;
    let n = nivel(c.nome, qs);
    (c.familia || []).forEach(f => { const k = nivel(f.nome, qs); if (k >= 0 && (n < 0 || k + 1 < n)) n = k + 1; });
    if (n < 0 && d.length >= 3 && String(c.tel || '').replace(/\D/g, '').includes(d)) n = 0;
    if (n >= 0) res.push([n, c]);
  });
  const list = res.sort((a, b) => a[0] - b[0]).map(x => x[1]); // sort estável: dentro do mesmo nível fica a ordem alfabética
  return hit ? [hit.c].concat(list) : list;
}
export const numTxt = x => (x && x.num ? 'nº ' + x.num : '');

// ---------- Serviços ----------
// Ordem: a que escolheste ao arrastar (categorias e serviços); o que é novo vai para o fim
export function services() {
  const co = db.settings().catOrdem || [], ci = c => { const i = co.indexOf(c || 'Outros'); return i < 0 ? 1e6 : i; };
  return db.all('services').filter(s => !s.zappy).sort((a, b) => ci(a.cat) - ci(b.cat) || (ci(a.cat) === 1e6 ? (a.cat || '').localeCompare(b.cat || '', 'pt') : 0)
    || (a.ordem ?? 1e6) - (b.ordem ?? 1e6) || a.nome.localeCompare(b.nome, 'pt'));
}
export const service = id => db.get('services', id);
// notas sem as linhas que vieram da importação da Zappy («Zappy: OLD Corte 30€ · Pagou», e as listas de serviços e preços por baixo).
// Só para mostrar: nas notas guardadas nada muda; o que a dona escreveu (ex.: «Fiz 6+7 a 20v») fica.
export function notasUteis(t) {
  const L = String(t || '').split('\n'); if (!L.some(l => /^\s*zappy\s*:/i.test(l))) return String(t || '');
  const imp = l => /^\s*(zappy\s*:|(old|new)\b)/i.test(l) || (/€/.test(l) && /^[\d.,€\s·-]+$/.test(l)) || (/\d+,\d\d\s*€/.test(l) && /·|^\s*\+/.test(l));
  return L.filter(l => !imp(l)).join('\n').trim();
}
// marcação com algum serviço da lista escondida «Serviços Zappy» (fica azul bebé na agenda até a mudares)
// é a 1.ª vez da pessoa deste bloco? Sem pessoa: de alguma das pessoas da marcação
export const eNova = (b, p) => (p ? [p] : pessoas(b)).some(x => primeiras().has(b.id + '|' + x.clientId + '|' + (x.famId || '')));
export const bZappy = b => (b.items || []).some(i => { const s = i.serviceId && service(i.serviceId); return !!(s && s.zappy); });
// Preços personalizados de quem vem: do familiar (se a marcação é para ele) ou da própria cliente
export function precosDe(clientId, famId) {
  const c = client(clientId); if (!c) return {};
  if (famId) { const f = famMember(c, famId); return (f && f.precos) || {}; }
  return c.precos || {};
}
// Preço e duração (personalizados na ficha da cliente ou do familiar, ou os do serviço)
// Um serviço pode ter vários preços personalizados: o 1º fica com a chave = id do serviço, os outros «id~xxxx».
// Marcações de 1ª vez: a primeira de cada pessoa (cliente ou familiar), sem contar faltas e desmarcadas
let _prim = { n: -1, t: 0, s: null };
export function primeiras() {
  const L = db.all('bookings'), t = Math.max(0, ...L.map(b => b.updatedAt || 0));
  if (_prim.s && _prim.n === L.length && _prim.t === t) return _prim.s;
  const first = {};
  for (const b of L) {
    if (!b.clientId || b.estado === 'falta' || b.estado === 'cancelada') continue;
    for (const p of pessoas(b)) {
      const k = p.clientId + '|' + (p.famId || ''), o = first[k];
      if (!o || (b.data + b.inicio) < (o.data + o.inicio)) first[k] = b;
    }
  }
  _prim = { n: L.length, t, s: new Set(Object.entries(first).map(([k, b]) => b.id + '|' + k)) }; // id da marcação | cliente | familiar: só a pessoa que vem pela 1.ª vez
  return _prim.s;
}
// Copiar / colar na agenda: guarda uma marcação ou um bloqueio; ao colar fica tudo igual, só muda o dia
export const clip = { v: null };
export function copiar(tipo, o) { clip.v = { tipo, o: JSON.parse(JSON.stringify(o)) }; }
export async function colar(dia) {
  const c = clip.v; if (!c) return null;
  const n = JSON.parse(JSON.stringify(c.o));
  for (const k of ['id', 'updatedAt', 'serie', 'separado', 'oculta', 'rep', 'ate', 'excl', 'desm', 'lembrete', 'gasto']) delete n[k];
  n.data = dia;
  if (c.tipo === 'bk') { delete n.pago; delete n.manual; if (n.estado !== 'pre') n.estado = 'marcada'; return db.put('bookings', n); }
  n.rep = ''; return db.put('blocks', n);
}
export const pkSid = k => String(k || '').split('~')[0];
// lista dos preços personalizados [{k, s, p}], pela ordem dos serviços
export function precosItens(pr) {
  const ord = {}; services().forEach((s, i) => (ord[s.id] = i));
  return Object.keys(pr || {}).map(k => ({ k, s: service(pkSid(k)), p: pr[k] })).filter(x => x.s && !x.s.zappy)
    .sort((a, b) => (ord[a.s.id] ?? 1e6) - (ord[b.s.id] ?? 1e6) || (a.k.length - b.k.length) || String(a.p.nome || '').localeCompare(String(b.p.nome || ''), 'pt'));
}
// chave nova para mais um preço do mesmo serviço (não apaga o anterior)
export const novaPk = (pr, sid) => !(pr || {})[sid] ? sid : sid + '~' + Math.random().toString(36).slice(2, 8);
export function priceFor(clientId, serviceId, famId, pk) {
  const s = service(serviceId), p = precosDe(clientId, famId)[pk || serviceId];
  return { preco: p && p.preco != null ? p.preco : (s ? s.preco : 0), dur: p && p.dur ? p.dur : (s ? s.dur : 30) };
}

// ---------- Marcações ----------
// Horário de trabalho por dia da semana (Definições): settings.horario[0..6] = { ini: 'HH:MM', fim: 'HH:MM' } ou null (fechado).
// Sem horário por dia, vale o geral (horaIni/horaFim) em todos os dias.
export function horarioSemana() {
  const s = db.settings(), h = s.horario || {}, p = n => String(n).padStart(2, '0') + ':00', def = { ini: p(s.horaIni), fim: p(s.horaFim) };
  return [0, 1, 2, 3, 4, 5, 6].map(w => (w in h ? h[w] : def));
}
// minutos de abertura e fecho num dia; aberto:false = dia fechado
export function horario(dIso) { const x = horarioSemana()[new Date(dIso + 'T12:00').getDay()]; return x ? { aberto: true, ini: toMin(x.ini), fim: toMin(x.fim) } : { aberto: false, ini: 0, fim: 0 }; }
export const bookings = () => db.all('bookings');
export const active = b => b.estado !== 'cancelada';
export const bTotal = b => (b.items || []).reduce((t, i) => t + (+i.preco || 0), 0);
// Início e fim de cada serviço, em minutos desde o início da marcação. Normalmente seguem-se uns aos outros;
// um serviço com hora própria tem «desl» (minutos desde o início da marcação) e pode ficar por cima de outro.
export function itemHoras(items) {
  let fim = 0;
  return (items || []).map((i, n) => { const a = i.desl != null ? +i.desl : fim, z = a + (+i.dur || 0); fim = n ? Math.max(fim, z) : z; return [a, z]; });
}
// Na agenda, uma marcação com várias pessoas mostra-se como um bloco por pessoa, nas horas dos serviços dela
// (sobrepostos como marcações separadas). Cada bloco abre a mesma marcação.
export function partes(b) {
  const i0 = toMin(b.inicio), P = pessoas(b), H = itemHoras(b.items), R = [];
  P.forEach(p => {
    const its = (b.items || []).map((it, n) => ({ it, a: H[n][0], z: H[n][1] })).filter(x => P.length < 2 || mesma(pesItem(b, x.it), p)).sort((x, y) => x.a - y.a);
    // serviços da mesma pessoa que se sobrepõem (ou com intervalo entre eles) vão para blocos diferentes; os seguidos ficam juntos
    const L = [];
    for (const x of its) { const l = L.find(l => l[l.length - 1].z === x.a) || null; l ? l.push(x) : L.push([x]); }
    L.forEach(l => R.push({ b, ini: i0 + l[0].a, fim: i0 + l[l.length - 1].z, nome: P.length < 2 ? whoName(b) : nomeUm(p), serv: juntaServ(l.map(x => x.it.nome)), cli: client(p.clientId), fam: p.famId || null }));
  });
  if (!R.length) return [{ b, ini: i0, fim: bEnd(b), nome: whoName(b), serv: bServ(b), cli: client(b.clientId), fam: b.famId || null, um: true }];
  R.sort((x, y) => x.ini - y.ini)[0].um = true; // as notas vão só no primeiro bloco
  return R;
}
// Depois de mexer nas horas: a marcação começa no serviço que começa primeiro, e «desl» só fica onde faz falta
export function acertaHoras(b) {
  const H = itemHoras(b.items); if (!H.length) return;
  const min = Math.min(...H.map(x => x[0]));
  if (min) { b.inicio = toHM(toMin(b.inicio) + min); b.items.forEach((i, n) => { if (i.desl != null || !n) i.desl = H[n][0] - min; }); }
  let fim = 0;
  b.items.forEach((i, n) => { if (i.desl === fim) delete i.desl; const z = H[n][1] - min; fim = n ? Math.max(fim, z) : z; });
}
export const bDur = b => Math.max(0, ...itemHoras(b.items).map(x => x[1])) || 30;
export const bEnd = b => toMin(b.inicio) + bDur(b);
export const bServ = b => juntaServ((b.items || []).map(i => i.nome));
// Dia em que o pagamento conta: o da marcação, ou outro se foi recebido noutro dia (pago.dia, só gravado quando é diferente)
export const diaPago = b => (b.pago && b.pago.dia) || b.data;
export const pagasEm = (a, b = a) => bookings().filter(x => x.pago && active(x) && inRange(diaPago(x), a, b));
export const poeDia = (pago, dia, data) => { if (dia && dia !== data) pago.dia = dia; else delete pago.dia; return pago; };
export const paidValue = b => (b.pago ? +b.pago.total || 0 : 0);
export function dayBookings(dIso, withCancel = false) {
  return bookings().filter(b => b.data === dIso && (withCancel || active(b))).sort((a, b) => a.inicio.localeCompare(b.inicio));
}
// «Desmarcou»: a cliente desmarcou. Fica como cancelada (fora de contas, horário livre), mas continua visível na agenda a lilás
export const isDesm = b => b.estado === 'cancelada' && !!b.desm && !b.pago;
export const agendaDay = d => bookings().filter(b => b.data === d && (active(b) || isDesm(b))).sort((a, b) => a.inicio.localeCompare(b.inicio));
export const stCls = b => b.pago ? 'paga' : isDesm(b) ? 'desm' : b.estado;
export function rangeBookings(a, b) { return bookings().filter(x => active(x) && inRange(x.data, a, b)); }
export function clientBookings(id) {
  return bookings().filter(b => temCli(b, id)).sort((a, b) => (b.data + b.inicio).localeCompare(a.data + a.inicio));
}
export function nextBooking(id) {
  const t = todayIso(), now = new Date(), hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  return bookings().filter(b => temCli(b, id) && active(b) && b.estado !== 'falta' && !b.pago && (b.data > t || (b.data === t && b.inicio >= hm)))
    .sort((a, b) => (a.data + a.inicio).localeCompare(b.data + b.inicio))[0] || null;
}
export function lastVisit(id) {
  const t = todayIso();
  return bookings().filter(b => temCli(b, id) && active(b) && b.estado !== 'falta' && b.data <= t && (b.pago || b.data < t))
    .sort((a, b) => (b.data + b.inicio).localeCompare(a.data + a.inicio))[0] || null;
}
// Clientes inativas: sem marcações (que não foram desmarcadas) nos últimos 9 meses e sem nada marcado para a frente.
// Uma cliente criada há menos de 9 meses nunca é inativa. Voltam a ser ativas sozinhas quando marcas.
export const MESES_INATIVA = 9;
export function corteInativa() { const d = new Date(); d.setMonth(d.getMonth() - MESES_INATIVA); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
export function ultimasMarcacoes() { // clientId -> data da marcação mais recente (inclui futuras)
  const m = {};
  for (const b of bookings()) if (b.clientId && active(b)) for (const { clientId: k } of pessoas(b)) if (!m[k] || b.data > m[k]) m[k] = b.data;
  return m;
}
export function inativa(c, ult, corte) {
  if (c.inativaManual) return true; // posta à mão nas inativas na ficha
  ult = ult || ultimasMarcacoes(); corte = corte || corteInativa();
  let u = ult[c.id];
  // conta também a última marcação que veio da Zappy (exceto desmarcadas)
  for (const z of (c.zappy && c.zappy.hist) || []) if (z.data && !/cancel|desmarc|anul/i.test(z.estado || '') && (!u || z.data > u)) u = z.data;
  if (u) return u < corte;
  return (c.criada || '0000') < corte;
}
export const visits = id => bookings().filter(b => temCli(b, id) && b.pago).length;

// Lugares lado a lado quando há marcações sobrepostas
export function layout(items, start, end) {
  const ev = items.map(x => ({ x, a: start(x), b: end(x), col: 0, cols: 1 })).sort((p, q) => p.a - q.a || q.b - p.b);
  let group = [], gEnd = -1;
  const flush = () => { const n = Math.max(1, ...group.map(g => g.col + 1)); group.forEach(g => (g.cols = n)); group = []; };
  for (const e of ev) {
    if (e.a >= gEnd && group.length) flush();
    const used = group.filter(g => g.b > e.a).map(g => g.col);
    let c = 0; while (used.includes(c)) c++;
    e.col = c; group.push(e); gEnd = Math.max(gEnd, e.b);
  }
  flush();
  return ev;
}

// Bloqueios da agenda num dia (com repetição semanal)
export function dayBlocks(dIso) {
  return db.all('blocks').filter(k => {
    if ((k.excl || []).includes(dIso)) return false; // dia tirado da série (editado ou tirado só esse)
    if (k.data === dIso) return true;
    if (!k.rep || dIso < k.data || (k.ate && dIso > k.ate)) return false;
    const diff = Math.round((new Date(dIso) - new Date(k.data)) / 864e5);
    return k.rep === 'diario' ? true : k.rep === 'semanal' ? diff % 7 === 0 : k.rep === 'quinzenal' ? diff % 14 === 0 : false;
  });
}

// ---------- Contas de um período ----------
// Tips: guardam-se com o fecho da caixa. Contam no dia dessa caixa (ou no último dia do período escolhido à mão), como os pagamentos dela.
export const tipsDe = (a, b = a) => db.all('caixas').filter(c => +c.tips > 0).map(c => ({ data: c.b || c.data, caixa: c.data, valor: +c.tips })).filter(x => x.data >= a && x.data <= b);
export const somaTips = L => L.reduce((t, x) => t + x.valor, 0);
export function stats(a, b) {
  const list = rangeBookings(a, b);
  const pagas = pagasEm(a, b), faltas = list.filter(x => x.estado === 'falta');
  const lTips = tipsDe(a, b), tips = somaTips(lTips);
  const fat = pagas.reduce((t, x) => t + paidValue(x), 0) + tips;
  const t = todayIso();
  const porFazer = list.filter(x => !x.pago && x.estado !== 'falta' && x.data >= t);
  const prev = fat + porFazer.reduce((s, x) => s + bTotal(x), 0);
  const dias = new Set(pagas.map(diaPago)).size;
  const serv = {};
  pagas.forEach(x => (x.pago.itens || x.items).forEach(i => { const k = i.nome; serv[k] = serv[k] || { n: 0, v: 0 }; serv[k].n++; serv[k].v += +i.preco || 0; }));
  const metodos = {};
  pagas.forEach(x => { const m = x.pago.metodo || 'Dinheiro'; metodos[m] = (metodos[m] || 0) + paidValue(x); });
  if (tips) metodos.Tips = (metodos.Tips || 0) + tips;
  return { list, pagas, faltas, fat, tips, lTips, prev, nPrev: pagas.length + porFazer.length, dias, medio: dias ? fat / dias : 0, serv, metodos };
}
