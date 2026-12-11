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
//  - cor: 30 min de aplicação, pausa e 45 min a finalizar. Na pausa entra, 30 min depois do início, outro serviço com
//    espera (cor, tratamento, matização). Um corte (até 60 min) só entra se acabar antes da cor e houver 30 min livres
//    a seguir à cor: entra 20 min depois do início e os 20 min a seguir à cor ficam fechados para a finalizar;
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
  if (semCorte && /(^|[^a-z])(cor\b|colora|gloss|transicao|refresh|tonaliza|descolora)/.test(n)) return { ini: 30, fim: 45, uma: false }; // cor: 45 min a finalizar
  if (semCorte && /(^|[^a-z])(matiza|tratamento|correc|esfumado|brancos)/.test(n)) return { ini: 30, fim: 0, uma: false };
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
  let t = 0, uma = false, so = false, leve = true, esp = false, cor = null; const seg = [];
  for (const it of items || []) {
    const d = +it.dur || 30, p = pausaItem(it);
    if (leveItem(it)) { t += d; continue; }
    leve = false;
    if (p && d > p.ini + p.fim) {
      if (p.ini) seg.push([t, t + p.ini]); if (p.fim) seg.push([t + d - p.fim, t + d]); if (p.uma) uma = true;
      esp = true; if (!cor && p.fim && !p.uma && !t) cor = { ini: p.ini }; // começa com uma cor (com tempo a finalizar)
    }
    else seg.push([t, t + d]);
    if (sozinhoItem(it)) so = true;
    t += d;
  }
  leve = leve && !!(items || []).length;
  return { dur: t || 30, seg: leve ? [] : seg.length ? seg : [[0, t || 30]], uma, so, leve, esp, cor };
}
const desloca = (f, s) => ({ a: s, b: s + f.dur, seg: f.seg.map(([x, y]) => [x + s, y + s]), uma: f.uma, so: f.so, leve: f.leve, esp: f.esp, cor: f.cor });
const cruza = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
const sobre = (A, B) => { let m = 0; for (const [i, j] of A) for (const [p, q] of B) m += Math.max(0, Math.min(j, q) - Math.max(i, p)); return m; };
// corte dentro de uma cor: acaba antes dela e começa 20 min depois do início
const corteNaCor = (c, o) => !o.esp && !o.leve && !o.so && o.b - o.a <= 60 && o.a >= c.a + 20 && o.b <= c.b;
// 30 min livres a seguir à cor (para a finalizar), sem contar com as marcações em «sem»
const livreDepois = (D, c, sem) => c.b + 20 <= D.fecha && !D.blq.some(([i, j]) => cruza(c.b, c.b + 30, i, j))
  && !D.bks.some(z => z !== c && !sem.includes(z) && !z.leve && z.seg.some(([i, j]) => cruza(c.b, c.b + 30, i, j)));
// minutos de mãos ao mesmo tempo entre duas marcações (com as regras da cor)
function maosJuntas(D, u, v) {
  for (const [c, o] of [[u, v], [v, u]]) {
    if (!c.cor || o.leve || o.so || o.a < c.a) continue;
    if (o.esp && o.a >= c.a + c.cor.ini) return 0; // outro serviço com espera, depois da aplicação
    if (corteNaCor(c, o) && livreDepois(D, c, [u, v])) return 0;
  }
  return sobre(u.seg, v.seg);
}

// o dia: marcações (ativas, menos faltas) já com a forma, e bloqueios
function dia(d, sem) {
  const bks = M.dayBookings(d).filter(b => b.estado !== 'falta' && b.id !== sem).map(b => desloca(forma(b.items), toMin(b.inicio)));
  // cor com um corte lá dentro: os 20 min a seguir à cor ficam fechados para a finalizar
  // (a cliente da cor continua na cadeira: a marcação passa a acabar 20 min depois)
  for (const c of bks) if (c.cor && bks.some(o => o !== c && corteNaCor(c, o))) { c.seg.push([c.b, c.b + 20]); c.b += 20; }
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
    for (const o of D.bks) [o.b, ...o.seg.map(x => x[1]), ...(o.cor ? [o.a + 20] : [])].forEach(t => { if (t >= a0 && t < fim) hs.add(t); }); // o corte entra 20 min depois do início da cor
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
