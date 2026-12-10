// Passa de uma vez todo o histórico da Zappy das fichas provisórias para marcações da app.
// Os serviços usados ficam numa lista escondida («Serviços Zappy»): não aparecem em Serviços nem ao escolher
// serviço numa marcação nova; servem só para as marcações importadas terem nome, valor e duração.
import * as db from './db.js';
import * as M from './model.js';
import { todayIso } from './util.js';

const CAT = 'Serviços Zappy';
const limpa = s => String(s || '').replace(/^\s*\+\s*/, '').trim();
const minutos = t => /^\d{1,2}:\d{2}/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null;
const valor = v => typeof v === 'number' ? v : (parseFloat(String(v || '').replace(',', '.')) || 0);

// duração habitual de cada serviço da Zappy (a Zappy não a exporta)
export function durZappy(nome) {
  const n = nome.toLowerCase();
  if (/balayage/.test(n)) return 180;
  if (/colora..o total|transi..o/.test(n)) return 120;
  if (/raiz/.test(n)) return 90;
  if (/corte crian/.test(n)) return 30;
  if (/corte/.test(n)) return 60;
  if (/franja/.test(n)) return 15;
  if (/madeixa teste|maquilhagem/.test(n)) return 30;
  if (/corre..o/.test(n)) return 45;
  if (/matiza/.test(n)) return 90;
  if (/brushing/.test(n)) return 45;
  if (/^tratamento$/.test(n)) return 30; // o «+ Tratamento» que se junta a outro serviço
  if (/tratamento/.test(n)) return 90;
  return 60;
}

// Correção (uma vez): a matização entrou com 60 min por defeito; passa a 90 no serviço escondido e nas marcações vindas da Zappy
// (só quando a duração era a de defeito, ou seja, o último serviço da marcação com 60 min)
export async function corrigeMatiza() {
  const st = db.settings(); if ((st.mig || {}).matiza90) return 0;
  let n = 0;
  for (const s of db.all('services')) if (s.zappy && /matiza/i.test(s.nome) && s.dur === 60) { s.dur = 90; await db.put('services', s); }
  for (const b of db.all('bookings')) {
    const it = b.zappy && b.items && b.items[b.items.length - 1];
    if (it && /matiza/i.test(it.nome || '') && it.dur === 60) { it.dur = 90; await db.put('bookings', b); n++; }
  }
  await db.saveSettings({ mig: { ...(db.settings().mig || {}), matiza90: true } });
  return n;
}

const futura = z => { const t = todayIso(); if (z.data !== t) return z.data > t; const d = new Date(); return (z.hora || '00:00') >= String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

// linhas por passar: provisórias, com data, ainda sem ✓
export function pendentes() {
  const r = [];
  for (const c of M.clients()) if (c.provisoria && c.zappy && c.zappy.hist) c.zappy.hist.forEach((z, i) => { if (!z.feito && z.data) r.push({ c, z, i }); });
  return r;
}

export async function passarTudo() {
  const L = pendentes(), servs = {};
  for (const s of db.all('services')) if (s.zappy) servs[s.nome] = s;
  const servico = async (nome, preco, dur) => {
    if (!servs[nome]) servs[nome] = await db.put('services', { nome, cat: CAT, preco, dur, zappy: true });
    return servs[nome];
  };
  const ja = new Set(db.all('bookings').map(b => b.clientId + '|' + (b.famId || '') + '|' + b.data + '|' + b.inicio));
  const mexidas = new Map(); let n = 0;
  for (const { c, z, i } of L) {
    const famId = z.famId && M.famMember(c, z.famId) ? z.famId : null, inicio = (z.hora || '10:00').slice(0, 5);
    const k = c.id + '|' + (famId || '') + '|' + z.data + '|' + inicio;
    if (!ja.has(k)) {
      const its = (z.itens && z.itens.length ? z.itens : [{ servico: z.servico, preco: z.preco, hora: z.hora }]).filter(x => limpa(x.servico));
      const items = [];
      for (let j = 0; j < its.length; j++) {
        const nome = limpa(its[j].servico), preco = valor(its[j].preco);
        const a = minutos(its[j].hora), b = j + 1 < its.length ? minutos(its[j + 1].hora) : null;
        const dur = a != null && b != null && b > a && b - a <= 240 ? b - a : durZappy(nome);
        const s = await servico(nome, preco, durZappy(nome));
        items.push({ serviceId: s.id, nome, dur, preco });
      }
      if (!items.length) continue;
      const total = items.reduce((t, x) => t + x.preco, 0);
      const nota = 'Zappy: ' + [z.servico, z.estado].filter(Boolean).join(' · ') + (z.notas ? '\n' + z.notas : '');
      const bk = { data: z.data, inicio, clientId: c.id, famId, items, notas: nota, estado: 'marcada', zappy: true };
      if (!futura(z)) {
        bk.manual = true;
        if (/pag/i.test(z.estado || '')) bk.pago = { metodo: 'Zappy', itens: items.map(x => ({ nome: x.nome, preco: x.preco })), desconto: 0, total, em: z.data + 'T' + inicio + ':00', manual: true };
      }
      await db.put('bookings', bk); ja.add(k); n++;
    }
    z.feito = true; mexidas.set(c.id, c);
  }
  for (const c of mexidas.values()) await db.put('clients', c);
  return { marcacoes: n, fichas: mexidas.size, servicos: Object.keys(servs).length };
}
