// Séries «para sempre»: marcações que se repetem sempre com o mesmo intervalo de semanas.
// Cada série fica nas definições (series[id] = { dias, sempre }); ao abrir a app, a série é prolongada
// até 12 meses à frente, copiando a última marcação (pessoa, serviços, hora, notas).
import * as db from './db.js';
import * as M from './model.js';
import { todayIso, addIso, parse } from './util.js';

const dif = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const ativa = b => b.estado !== 'cancelada' && b.estado !== 'falta';

// Procura pessoas cujas marcações futuras vão sempre no mesmo dia da semana, com o mesmo intervalo
export function detetar() {
  const t = todayIso(), por = {};
  for (const b of M.bookings()) {
    if (!b.clientId || b.data < t || b.pago || !ativa(b)) continue;
    const k = b.clientId + '|' + (b.famId || ''); (por[k] = por[k] || []).push(b);
  }
  const R = [];
  for (const k of Object.keys(por)) {
    const L = por[k].sort((a, b) => (a.data + a.inicio).localeCompare(b.data + b.inicio));
    if (L.length < 3 || L.every(b => b.serie && (db.settings().series || {})[b.serie])) continue;
    const d = dif(L[0].data, L[1].data);
    if (d < 7 || d % 7 || !L.every((b, i) => !i || dif(L[i - 1].data, b.data) === d)) continue;
    R.push({ k, clientId: L[0].clientId, famId: L[0].famId || null, nome: M.whoName(L[0]), dias: d, list: L });
  }
  return R.sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
}

export async function criar(cands) {
  const S = Object.assign({}, db.settings().series || {});
  for (const c of cands) {
    const id = db.uid(); S[id] = { dias: c.dias, sempre: true };
    for (const b of c.list) { b.serie = id; await db.put('bookings', b); }
  }
  await db.saveSettings({ series: S });
  return prolongar();
}

// Prolonga as séries «para sempre» até 12 meses à frente
export async function prolongar() {
  const S = db.settings().series || {}, lim = addIso(todayIso(), 365); let n = 0;
  for (const id of Object.keys(S)) {
    const s = S[id]; if (!s.sempre || !s.dias) continue;
    const L = M.bookings().filter(b => b.serie === id).sort((a, b) => a.data.localeCompare(b.data));
    if (!L.length) continue;
    const ult = L[L.length - 1], mod = [...L].reverse().find(ativa) || ult;
    let d = addIso(ult.data, s.dias), k = 0;
    while (d <= lim && k < 60) {
      await db.put('bookings', { data: d, inicio: mod.inicio, clientId: mod.clientId, famId: mod.famId || null, items: JSON.parse(JSON.stringify(mod.items)), notas: mod.notas || '', estado: 'marcada', serie: id });
      d = addIso(d, s.dias); k++; n++;
    }
  }
  return n;
}

// Parar uma série (ex.: desmarcar todas as seguintes): deixa de se prolongar
export async function parar(id) {
  const S = Object.assign({}, db.settings().series || {}); if (!S[id]) return;
  S[id] = Object.assign({}, S[id], { sempre: false }); await db.saveSettings({ series: S });
}
export const info = id => (db.settings().series || {})[id] || null;
