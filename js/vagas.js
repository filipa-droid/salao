// Vagas reais: o salão trabalha com sobreposições. Cada serviço tem «mãos ocupadas» (aplicação no início e,
// nalguns, um bocado no fim só para essa cliente) e pode ter uma «pausa» no meio, onde cabe outra cliente.
// Regras (moldáveis por serviço em Serviços › Pausa). Em caso de dúvida, a app prefere mostrar vaga a mais:
//  - nunca mais de 2 clientes ao mesmo tempo (só há 2 cadeiras);
//  - as mãos ocupadas de uma cliente não podem chocar com as de outra;
//  - balayage: só uma cliente durante a pausa;
//  - mesmo com as mãos ocupadas dá para parar um pouco (lavar uma cor, deixar um tratamento): um choque de até
//    INTERRUPCAO minutos entre mãos ocupadas ainda serve;
//  - cortes grandes (mais de 60 min) precisam de tempo só para eles: não se sobrepõem a nada;
//  - serviços leves (madeixa teste: não se cobra, é rápida, quase não precisa de atenção) não ocupam as mãos
//    (mas ocupam uma cadeira: contam para o limite de 2); propõem-se de preferência a meio de outra marcação.
//  - cor (regras combinadas com a dona):
//    · outra cor ou tratamento entra 30 min depois do início da cor, e as duas ficam com mais 15 min no fim;
//    · um corte até 45 min entra 20 min depois do início da cor, sem precisar de tempo a seguir;
//    · um corte até 60 min entra 20 min depois do início da cor e fecha os 20 min a seguir ao fim da cor;
//  - matização / tratamento: a cliente seguinte entra 20 min depois do início da aplicação;
//    · se for outro serviço com pausa, fecham 15 min a seguir ao fim da que acabar mais tarde;
//    · um corte express (até 45 min) não fecha nada; um corte normal (até 60) fecha 20 min a seguir à matização/tratamento;
//  - bloqueios e o horário do salão contam como ocupado.
import * as db from './db.js';
import * as M from './model.js';
import { norm, toMin, todayIso } from './util.js';

export const MAX_JUNTAS = 2;
export const INTERRUPCAO = 10; // minutos: ex.: um corte de 60 min cabe num espaço de 50, não menos
// valores por defeito pelo nome do serviço (também para os serviços da Zappy). null = sem pausa (mãos o tempo todo)
export function pausaPadrao(nome) {
  const n = norm(nome);
  if (/balayage/.test(n)) return { ini: /express/.test(n) ? 75 : 90, fim: 45, uma: true };
  if (/madeixa (teste|diag)/.test(n)) return null;
  const semCorte = !/^corte/.test(n.replace(/^\+ ?/, ''));
  if (semCorte && /(^|[^a-z])(cor\b|colora|gloss|transicao|refresh|tonaliza|descolora)/.test(n)) return { ini: 30, fim: 0, uma: false, cor: true }; // regras da cor
  if (semCorte && /(^|[^a-z])(matiza|tratamento|correc|esfumado|brancos)/.test(n)) return { ini: 30, fim: 0, uma: false, trat: true }; // regras da matização
  if (/tratamento/.test(n)) return { ini: 30, fim: 0, uma: false }; // «tratamento + corte»
  return null;
}
// serviço leve: entra a meio de qualquer outro
export function levePadrao(nome) { return /madeixa (teste|diag)/.test(norm(nome)); }
export function leveServ(s) { return s && s.leve !== undefined ? !!s.leve : !!s && levePadrao(s.nome); }
// serviço que precisa de tempo só para ele (não se sobrepõe a nenhuma outra cliente)
export function sozinhoPadrao(nome, dur) { const n = norm(nome); return !pausaPadrao(nome) && /corte/.test(n) && !/crianca|mini/.test(n) && (+dur || 0) > 60; }
export function sozinhoServ(s) { return s && s.sozinho !== undefined ? !!s.sozinho : !!s && sozinhoPadrao(s.nome, s.dur); }
export function pausaServ(s) { return s && s.pausa !== undefined ? (s.pausa || null) : pausaPadrao(s ? s.nome : ''); }
function leveItem(it) { const s = it.serviceId && M.service(it.serviceId); return s && s.leve !== undefined ? !!s.leve : levePadrao(it.nome || (s && s.nome) || ''); }
function sozinhoItem(it) { const s = it.serviceId && M.service(it.serviceId); return s && s.sozinho !== undefined ? !!s.sozinho : sozinhoPadrao(it.nome || (s && s.nome) || '', it.dur); }
function pausaItem(it) { const s = it.serviceId && M.service(it.serviceId); return s && s.pausa !== undefined ? (s.pausa || null) : pausaPadrao(it.nome || (s && s.nome) || ''); }

// forma de uma marcação a partir do minuto 0: duração, bocados de mãos ocupadas e se só aceita uma cliente na pausa
export function forma(items) {
  let uma = false, so = false, leve = true, esp = false, cor = null; const seg = [];
  const L = (items || []).map(i => Object.assign({}, i, { dur: +i.dur || 30 })), H = M.itemHoras(L); // com as horas próprias de cada serviço
  for (const [n, it] of L.entries()) {
    const d = it.dur, p = pausaItem(it), t = H[n][0];
    if (leveItem(it)) continue;
    leve = false;
    if (p && d > p.ini + p.fim) {
      if (p.ini) seg.push([t, t + p.ini]); if (p.fim) seg.push([t + d - p.fim, t + d]); if (p.uma) uma = true;
      esp = true; if (!cor && (p.cor || p.trat) && !t) cor = { ini: p.ini, trat: !p.cor }; // começa com uma cor ou matização
    }
    else seg.push([t, t + d]);
    if (sozinhoItem(it)) so = true;
  }
  leve = leve && !!L.length;
  const dur = Math.max(0, ...H.map(x => x[1])) || 30;
  // serviços da mesma cliente em sobreposição: as mãos contam uma vez só
  const maos = [];
  for (const [x, y] of seg.sort((u, v) => u[0] - v[0])) { const u = maos[maos.length - 1]; if (u && x < u[1]) u[1] = Math.max(u[1], y); else maos.push([x, y]); }
  return { dur, seg: leve ? [] : maos.length ? maos : [[0, dur]], uma, so, leve, esp, cor };
}
const desloca = (f, s) => ({ a: s, b: s + f.dur, b0: s + f.dur, seg: f.seg.map(([x, y]) => [x + s, y + s]), uma: f.uma, so: f.so, leve: f.leve, esp: f.esp, cor: f.cor });
const cruza = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
const sobre = (A, B) => { let m = 0; for (const [i, j] of A) for (const [p, q] of B) m += Math.max(0, Math.min(j, q) - Math.max(i, p)); return m; };
// livre: ninguém com as mãos ocupadas (nem bloqueio, nem fecho) de «de» a «de + min», sem contar com «sem»
const livre = (D, de, min, sem) => de + min <= D.fecha && !D.blq.some(([i, j]) => cruza(de, de + min, i, j))
  && !D.bks.some(z => !sem.includes(z) && !z.leve && z.seg.some(([i, j]) => cruza(de, de + min, i, j)));
// o que acontece quando «o» se põe por cima da cor «c»: null = regra da cor não se aplica;
// senão { ok, cFim, oFim } = pode ou não, e os minutos que ficam fechados a seguir a cada uma
function naCor(c, o) {
  if (!c.cor || o.leve || o.so || o.a < c.a || !cruza(c.a, c.b0, o.a, o.b0)) return null; // b0 = fim sem o tempo fechado a seguir
  if (c.cor.trat && o.esp) return { ok: o.a >= c.a + 20, cFim: c.b0 >= o.b0 ? 15 : 0, oFim: c.b0 >= o.b0 ? 0 : 15 }; // matização + outro com pausa
  if (o.esp) return { ok: o.a >= c.a + c.cor.ini, cFim: 15, oFim: 15 }; // cor + outra cor / tratamento
  const d = o.b - o.a;
  if (d <= 45) return { ok: o.a >= c.a + 20, cFim: 0, oFim: 0 };
  if (d <= 60) return { ok: o.a >= c.a + 20, cFim: 20, oFim: 0 };
  return { ok: false };
}
// minutos de mãos ao mesmo tempo entre duas marcações (Infinity = não pode), com as regras da cor
function maosJuntas(D, u, v) {
  for (const [c, o] of [[u, v], [v, u]]) {
    const r = naCor(c, o); if (!r) continue;
    if (!r.ok) return Infinity;
    if (r.cFim && !livre(D, c.b0, r.cFim, [u, v])) return Infinity;
    if (r.oFim && !livre(D, o.b0, r.oFim, [u, v])) return Infinity;
    const fecho = z => z.seg.filter(([i]) => i >= z.b0); // tempo fechado a seguir (já marcado) conta como mãos
    return sobre(fecho(u), v.seg) + sobre(fecho(v), u.seg);
  }
  return sobre(u.seg, v.seg);
}
// várias pessoas do agregado na mesma marcação: cada uma ocupa a sua cadeira, no tempo dos serviços dela
function porPessoa(b) {
  const ini = toMin(b.inicio), P = M.pessoas(b); if (P.length < 2) return [desloca(forma(b.items), ini)];
  const L = b.items.map(i => Object.assign({}, i, { dur: +i.dur || 30 })), H = M.itemHoras(L);
  return P.map(p => {
    const ns = L.map((_, n) => n).filter(n => { const q = M.pesItem(b, L[n]); return q.clientId === p.clientId && q.famId === p.famId; });
    if (!ns.length) return null;
    const a = Math.min(...ns.map(n => H[n][0]));
    return desloca(forma(ns.map(n => Object.assign({}, L[n], { desl: H[n][0] - a }))), ini + a);
  }).filter(Boolean);
}
// o dia: marcações (ativas, menos faltas) já com a forma, e bloqueios
function dia(d, sem) {
  const bks = M.dayBookings(d).filter(b => b.estado !== 'falta' && b.id !== sem).flatMap(porPessoa);
  // regras da cor já marcadas: os minutos a seguir que ficam fechados (a cliente continua na cadeira)
  const mais = new Map();
  const junta = (z, m) => { if (m > (mais.get(z) || 0)) mais.set(z, m); };
  for (const c of bks) for (const o of bks) { if (o === c) continue; const r = naCor(c, o); if (r && r.ok) { junta(c, r.cFim); junta(o, r.oFim); } }
  for (const [z, m] of mais) if (m) { z.seg.push([z.b, z.b + m]); z.b += m; }
  const blq = M.dayBlocks(d).map(k => [toMin(k.inicio), toMin(k.fim)]);
  const hr = M.horario(d);
  let abre = hr.ini; const fecha = hr.fim;
  if (d === todayIso()) { const n = new Date(); abre = Math.max(abre, Math.ceil((n.getHours() * 60 + n.getMinutes()) / 15) * 15); }
  return { bks, blq, abre, fecha };
}
// uma marcação com esta forma pode começar às s?  Devolve null se não, ou { pausa, meio } (fica por cima de outra / a meio dela)
function podeEm(D, f, s, tol = INTERRUPCAO) {
  const x = desloca(f, s);
  if (x.a < D.abre || x.b > D.fecha) return null;
  if (D.blq.some(([i, j]) => cruza(x.a, x.b, i, j))) return null;
  const sob = D.bks.filter(o => cruza(x.a, x.b, o.a, o.b));
  // 2 cadeiras: nunca mais de 2 clientes ao mesmo tempo, leves incluídas (conta nos pontos onde algo começa)
  const pts = [x.a, ...sob.map(o => o.a).filter(t => t > x.a && t < x.b)];
  for (const t of pts) if (1 + sob.filter(o => o.a <= t && o.b > t).length > MAX_JUNTAS) return null;
  const r = { pausa: sob.length > 0, meio: sob.some(o => o.a < x.a && o.b >= x.b) };
  if (x.leve) return r; // madeixa teste: não ocupa as mãos
  const pes = sob.filter(o => !o.leve);
  if (pes.length && (x.so || pes.some(o => o.so))) return null; // corte grande: tempo só para ele
  // mãos com mãos: só um bocadinho (uma interrupção curta para trocar de cliente)
  let m = 0; // no total (antes e depois), nunca mais do que a tolerância
  for (const o of pes) m += maosJuntas(D, o, x);
  if (m > tol) return null;
  // balayage: só uma cliente na pausa (as leves não contam)
  if (x.uma && pes.length > 1) return null;
  for (const o of pes) if (o.uma && D.bks.some(z => z !== o && !z.leve && cruza(z.a, z.b, o.a, o.b))) return null;
  return r;
}
// primeira hora (de 15 em 15 min) em que cabe, a começar entre ini e fim (fim exclusive)
export function primeiraVaga(d, items, ini, fim, semId) {
  const D = dia(d, semId), f = forma(items && items.length ? items : [{ dur: 30 }]);
  // 1.º sem interromper ninguém; só se não houver, com uma interrupção curta
  for (const tol of [0, INTERRUPCAO]) {
    let sozinha = null;
    // horas a experimentar: de 15 em 15 min e também logo quando acaba uma marcação ou uma aplicação (ex.: 11:10)
    const a0 = Math.max(ini, D.abre), hs = new Set();
    for (let s = Math.ceil(a0 / 15) * 15; s < fim; s += 15) hs.add(s);
    for (const o of D.bks) [o.b, ...o.seg.map(x => x[1]), ...(o.cor ? [o.a + 20, o.a + o.cor.ini] : [])].forEach(t => { if (t >= a0 && t < fim) hs.add(t); }); // o corte entra 20 min depois do início da cor
    for (const s of [...hs].sort((x, y) => x - y)) {
      if (s + f.dur > D.fecha) break;
      const r = podeEm(D, f, s, tol); if (!r) continue;
      if (!f.leve || r.meio) return Object.assign({ s, interrompe: tol > 0 }, r);
      if (!sozinha) sozinha = Object.assign({ s }, r); // leve: primeiro procura a meio de outra marcação
    }
    if (sozinha) return sozinha;
  }
  return null;
}
// horas em que ainda entra alguém (mãos livres, menos de 2 clientes, fora de bloqueios), para mostrar «Livre: …»
export function livres(d) {
  const D = dia(d), f = { dur: 15, seg: [[0, 15]], uma: false, so: false, leve: false }, out = [];
  for (let s = D.abre; s + 15 <= D.fecha; s += 15) {
    const r = podeEm(D, f, s, 0); if (!r) continue;
    const u = out[out.length - 1];
    if (u && u.b === s && u.pausa === r.pausa) u.b = s + 15; else out.push({ a: s, b: s + 15, pausa: r.pausa });
  }
  return out;
}
