// Precificação: preço que cada serviço deve ter, a partir dos custos gerais (despesas da app), das horas de trabalho,
// dos produtos gastos (do stock) e do lucro que se quer.
// settings.precif = { ocup? (à mão; sem ela = a da agenda), horas?, acerto, lucroModo: 'pct'|'mes', lucroPct, lucroMes }
// service.custoProd = [{ productId, q }] (q em unidades do produto, pode ser 0,5); service.minCusto = minutos a contar (por defeito a duração)
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import { expenses, dIn } from './contab.js';
import { h, icon, eur, num, money, sheet, sheetHead, toast, today, todayIso, addIso, periodOf, MS, toMin } from './util.js';

const DEF = { acerto: 0, lucroModo: 'pct', lucroPct: 30, lucroMes: 1500 };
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
  const custoMin = horas > 0 ? custos / (horas * 60) : 0;
  const lucroMin = c.lucroModo === 'mes' && horas > 0 ? (+c.lucroMes || 0) / (horas * 60) : 0;
  return { c, d, ag, horario, abertas, ocup, ocupAuto, horas, custos, custoMin, lucroMin };
}
export const precoUnProd = p => S.precoUn(p);
export function prodCusto(s) {
  return (s.custoProd || []).reduce((t, x) => { const p = db.get('products', x.productId); return t + (p ? (+x.q || 0) * precoUnProd(p) : 0); }, 0);
}
export const minutos = s => (s.minCusto > 0 ? +s.minCusto : +s.dur || 0);
// preço sem arredondar e sugerido (arredondado para cima a 0,50 €)
export function calcula(s, B = base()) {
  const min = minutos(s), prod = prodCusto(s), tempo = min * B.custoMin, custo = tempo + prod;
  const pct = Math.min(95, Math.max(0, +B.c.lucroPct || 0)) / 100;
  const preco = B.c.lucroModo === 'mes' ? custo + min * B.lucroMin : custo / (1 - pct);
  return { min, prod, tempo, custo, lucro: preco - custo, preco, sug: Math.ceil(preco * 2 - 1e-9) / 2 };
}

export function renderPrecos(el) {
  const B = base(), c = B.c;
  const sv = M.services(), byCat = {};
  sv.forEach(s => (byCat[s.cat || 'Outros'] = byCat[s.cat || 'Outros'] || []).push(s));
  el.innerHTML = `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">Quanto deve custar cada serviço</p></div></header>
    <div class="card pr-base">
      <div class="li"><span><b>Custos gerais por mês</b><small>Despesas gerais de ${h(B.d.mes)}${B.d.L.length ? '' : ' · ainda sem despesas'} · <a href="#/despesas">ver</a></small></span><span>${eur(B.d.tot)}</span></div>
      ${B.d.L.length ? `<details class="pr-det"><summary>${B.d.L.length} ${B.d.L.length === 1 ? 'despesa' : 'despesas'}</summary>${B.d.L.map(x => `<div class="li"><span>${h(x.nome)}<small>${h(x.cat)}</small></span><span>${eur(x.v)}</span></div>`).join('')}</details>` : ''}
      <div class="li in"><label for="pr-ac">Outros custos por mês<small>que não estão nas despesas (ex.: o teu ordenado)</small></label><span><input id="pr-ac" inputmode="decimal" value="${c.acerto ? money(c.acerto) : ''}" placeholder="0,00"> €</span></div>
      <div class="li tot"><span>Total de custos</span><span>${eur(B.custos)}</span></div>
    </div>
    <div class="card pr-base">
      <div class="li"><span><b>Horas abertas por mês</b><small>${B.ag ? `Pela agenda dos últimos ${DIAS} dias: horário sem dias fechados, feriados e bloqueios (só pelo horário seriam ${money(B.horario).replace(',00', '')} h)` : 'Pelo horário de trabalho (ainda sem marcações nos últimos ' + DIAS + ' dias)'}</small></span><span>${money(B.abertas).replace(',00', '')} h</span></div>
      <div class="li in"><label for="pr-oc">Ocupação<small>${c.ocup > 0 ? `escrita à mão · ${B.ag ? 'pela agenda: ' + B.ocupAuto + ' % · ' : ''}apaga para usar a ${B.ag ? 'da agenda' : 'de 80 %'}` : B.ag ? `pela agenda: tempo com clientes ÷ horas abertas (${B.ag.nb} marcações)` : 'ainda sem dados da agenda: 80 %'}</small></label><span><input id="pr-oc" inputmode="numeric" value="${c.ocup > 0 ? c.ocup : ''}" placeholder="${B.ocupAuto}"> %</span></div>
      <div class="li in"><label for="pr-hr">Horas com clientes por mês<small>${c.horas > 0 ? 'escrito à mão · apaga para usar a ocupação' : 'calculado; podes escrever outro valor'}</small></label><span><input id="pr-hr" inputmode="decimal" value="${c.horas > 0 ? money(c.horas).replace(',00', '') : ''}" placeholder="${money(B.horas).replace(',00', '')}"> h</span></div>
      <div class="li tot"><span>Custo por hora</span><span>${eur(B.custoMin * 60)}</span></div>
    </div>
    <div class="card pr-base">
      <div class="fld"><label>Lucro</label><div class="chips" data-lm><button class="chip${c.lucroModo === 'pct' ? ' on' : ''}" data-m="pct">% do preço</button><button class="chip${c.lucroModo === 'mes' ? ' on' : ''}" data-m="mes">€ por mês</button></div></div>
      ${c.lucroModo === 'mes'
        ? `<div class="li in"><label for="pr-lm">Lucro que queres por mês<small>reparte-se pelas horas com clientes: ${eur(B.lucroMin * 60)} por hora</small></label><span><input id="pr-lm" inputmode="decimal" value="${money(c.lucroMes)}"> €</span></div>`
        : `<div class="li in"><label for="pr-lp">Margem de lucro<small>parte do preço que fica de lucro</small></label><span><input id="pr-lp" inputmode="decimal" value="${c.lucroPct}"> %</span></div>`}
    </div>
    <p class="hint">Preço sugerido = (minutos × custo por minuto + produtos) + lucro, arredondado para cima a 0,50 €. Sem IVA. Toca num serviço para escolher os produtos que gasta e os minutos a contar.</p>
    ${Object.keys(byCat).map(cat => `<div class="card"><div class="ghd">${h(cat)}</div>${byCat[cat].map(s => {
      const r = calcula(s, B), dif = r.sug - (+s.preco || 0), semP = !(s.custoProd || []).length;
      return `<button class="li btnli pr-row" data-s="${s.id}"><span><b>${h(s.nome)}</b><small>${r.min} min · custo ${eur(r.custo)}${semP ? ' · <i>sem produtos</i>' : ' · produtos ' + eur(r.prod)}</small></span><span class="pr-v"><b>${eur(r.sug)}</b><small>agora ${eur(s.preco)}${Math.abs(dif) >= 0.5 ? ` <i class="${dif > 0 ? 'pr-up' : 'pr-dn'}">${dif > 0 ? '+' : '−'}${eur(Math.abs(dif))}</i>` : ''}</small></span></button>`;
    }).join('')}</div>`).join('') || '<p class="muted">Ainda não tens serviços.</p>'}`;
  const q = s => el.querySelector(s);
  const ao = (sel, k, f) => { const i = q(sel); if (i) i.onchange = () => guarda({ [k]: f(i.value) }); };
  ao('#pr-ac', 'acerto', v => Math.max(0, num(v)));
  ao('#pr-oc', 'ocup', v => (v.trim() ? Math.min(100, Math.max(1, Math.round(num(v)))) : 0)); // vazio = o da agenda
  ao('#pr-hr', 'horas', v => Math.max(0, num(v)));
  ao('#pr-lm', 'lucroMes', v => Math.max(0, num(v)));
  ao('#pr-lp', 'lucroPct', v => Math.min(95, Math.max(0, num(v))));
  q('[data-lm]').onclick = e => { const b = e.target.closest('[data-m]'); if (b) guarda({ lucroModo: b.dataset.m }); };
  el.querySelectorAll('[data-s]').forEach(b => (b.onclick = () => servSheet(db.get('services', b.dataset.s))));
}

// Por serviço: minutos a contar e produtos gastos (pesquisa no stock, quantidade em unidades)
function servSheet(s0) {
  const s = JSON.parse(JSON.stringify(s0)); s.custoProd = s.custoProd || [];
  const pn = sheet(sheetHead(s.nome) + `<div class="form">
    <div class="li in"><label for="ps-m">Minutos a contar<small>duração do serviço: ${+s0.dur || 0} min</small></label><span><input id="ps-m" inputmode="numeric" value="${s.minCusto > 0 ? s.minCusto : ''}" placeholder="${+s0.dur || 0}"> min</span></div>
    <div class="fld"><label for="ps-q">Produtos que gasta</label><input id="ps-q" placeholder="Pesquisar no stock…" autocomplete="off"><div class="card res-list" data-res hidden></div></div>
    <div class="card it-list" data-its></div>
    <div class="card pr-res" data-tot></div>
    <button class="btn primary big" data-ok>Guardar</button></div>`);
  const q = x => pn.querySelector(x), res = q('[data-res]'), its = q('[data-its]');
  const conta = () => {
    s.minCusto = num(q('#ps-m').value) || 0;
    const r = calcula(s);
    q('[data-tot]').innerHTML = `<div class="li"><span>Tempo (${r.min} min)</span><span>${eur(r.tempo)}</span></div><div class="li"><span>Produtos</span><span>${eur(r.prod)}</span></div>
      <div class="li"><span>Custo</span><span>${eur(r.custo)}</span></div><div class="li"><span>Lucro</span><span>${eur(r.lucro)}</span></div>
      <div class="li tot"><span>Preço sugerido</span><span>${eur(r.sug)}</span></div><small class="muted">Preço atual: ${eur(s0.preco)}</small>`;
  };
  const lista = () => {
    its.innerHTML = s.custoProd.map((x, k) => { const p = db.get('products', x.productId), un = p ? precoUnProd(p) : 0;
      return `<div class="li it-row"><span><b>${h(p ? p.nome : 'Produto apagado')}</b><small>${p ? h(S.catKey(p)) + (un ? ' · ' + eur(un) + '/un.' : ' · sem preço') : ''}</small></span><span class="it-ctl"><input data-q="${k}" inputmode="decimal" value="${money(x.q).replace(/,00$/, '')}" aria-label="Unidades"><small>un.</small><button class="icon-btn sm" data-del="${k}" aria-label="Tirar">${icon('x', 16)}</button></span></div>`; }).join('');
    its.hidden = !s.custoProd.length; conta();
  };
  q('#ps-q').oninput = e => {
    const w = e.target.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const R = w.length ? S.products().filter(p => { const t = (p.nome + ' ' + S.catKey(p)).toLowerCase(); return w.every(x => t.includes(x)); }).slice(0, 15) : [];
    res.innerHTML = R.map(p => `<button class="li btnli res" data-p="${p.id}"><span>${h(p.nome)}<small>${h(S.catKey(p))}${precoUnProd(p) ? ' · ' + eur(precoUnProd(p)) + '/un.' : ''}</small></span></button>`).join('') || (w.length ? '<p class="muted">Nada encontrado</p>' : '');
    res.hidden = !w.length;
  };
  res.onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const x = s.custoProd.find(y => y.productId === b.dataset.p); if (x) x.q = r2((+x.q || 0) + 1); else s.custoProd.push({ productId: b.dataset.p, q: 1 }); q('#ps-q').value = ''; res.hidden = true; lista(); toast('Junta 1 un. · muda a quantidade se gastar menos (ex.: 0,5)'); };
  its.oninput = e => { const k = e.target.dataset.q; if (k == null) return; s.custoProd[+k].q = Math.max(0, num(e.target.value)); conta(); };
  its.onclick = e => { const d = e.target.closest('[data-del]'); if (d) { s.custoProd.splice(+d.dataset.del, 1); lista(); } };
  q('#ps-m').oninput = conta;
  q('[data-ok]').onclick = async () => {
    const n = Object.assign(s0, { custoProd: s.custoProd.filter(x => x.q > 0) });
    if (s.minCusto > 0 && s.minCusto !== +s0.dur) n.minCusto = s.minCusto; else delete n.minCusto;
    await db.put('services', n); toast('Guardado'); pn.close();
  };
  lista();
}
