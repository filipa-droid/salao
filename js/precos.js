// Precificação: preço que cada serviço deve ter, a partir dos custos gerais (despesas da app), das horas de trabalho,
// dos produtos gastos (do stock) e do lucro que se quer.
// settings.precif = { ocup? (à mão; sem ela = a da agenda), horas?, acerto, lucroModo: 'base'|'hora', base (id do serviço de referência), lucroHora }
// service.custoProd = [{ productId, g }] (gramas/ml gastos; custo = g ÷ tamanho da embalagem × preço por un.; linhas antigas com q (unidades) não contam até terem gramas); service.minCusto = minutos a contar (por defeito a duração)
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import { expenses, dIn } from './contab.js';
import { h, icon, eur, num, money, sheet, sheetHead, toast, today, todayIso, addIso, periodOf, MS, toMin, norm } from './util.js';

const DEF = { despesas: false, acerto: 0, lucroModo: 'base', lucroHora: 25 };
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
  // lucro por hora que se quer: o do serviço base (por defeito o «corte normal») ao preço atual, ou um valor escrito
  const sv = M.services();
  B.base = (c.base && sv.find(x => x.id === c.base)) || sv.find(x => /corte\s+normal/i.test(x.nome)) || sv[0] || null;
  B.alvoH = c.lucroModo === 'hora' ? (+c.lucroHora || 0) : B.base ? lucroHora(B.base, B) : 0;
  return B;
}
export const precoUnProd = p => S.precoUn(p);
// tamanho da embalagem em g/ml: do campo «Tamanho» do produto (ex.: «60 ml», «1 L», «500gr»), senão do nome
export function tamNum(p) {
  for (const t of [p && p.tam, p && p.nome]) {
    const m = String(t || '').match(/(\d+(?:[.,]\d+)?)\s*(ml|gr|g|kg|lt|l)\b/i) || (t === (p && p.tam) ? String(t || '').match(/^\s*(\d+(?:[.,]\d+)?)\s*$/) : null);
    if (m) { const v = parseFloat(m[1].replace(',', '.')) * (/^(kg|l|lt)$/i.test(m[2] || '') ? 1000 : 1); if (v > 0) return v; }
  }
  return 0;
}
// custo de uma linha: sempre em gramas/ml (g ÷ tamanho da embalagem × preço da embalagem). Nada conta como unidade:
// linhas antigas em unidades (q) não contam até se escreverem as gramas
export function linhaCusto(x, tam) {
  const p = db.get('products', x.productId); if (!p || x.g == null || x.g === '') return 0;
  const t = tam || tamNum(p); return t > 0 ? (+x.g || 0) / t * precoUnProd(p) : 0;
}
export const faltaG = s => (s.custoProd || []).some(x => { const p = db.get('products', x.productId); return p && (x.g == null || x.g === '' || !tamNum(p)); });
export function prodCusto(s, tams = {}) { return (s.custoProd || []).reduce((t, x) => t + linhaCusto(x, tams[x.productId]), 0); }
export const minutos = s => (s.minCusto > 0 ? +s.minCusto : +s.dur || 0);
// preço sem arredondar e sugerido (arredondado para cima a 0,50 €)
// lucro por hora de um serviço ao preço atual: (preço − custo do tempo − produtos) ÷ horas
function lucroHora(s, B) { const min = minutos(s); return min > 0 ? ((+s.preco || 0) - min * B.custoMin - prodCusto(s)) / (min / 60) : 0; }
// preço para dar o mesmo lucro por hora que o alvo (arredondado para cima a 0,50 €)
export function calcula(s, B = base(), tams) {
  const min = minutos(s), prod = prodCusto(s, tams), tempo = min * B.custoMin, custo = tempo + prod;
  const preco = custo + B.alvoH * min / 60, atual = +s.preco || 0;
  return { min, prod, tempo, custo, atual, lucro: atual - custo, lucroH: min > 0 ? (atual - custo) / (min / 60) : 0, preco, sug: Math.ceil(preco * 2 - 1e-9) / 2 };
}

export function renderPrecos(el) {
  const B = base(), c = B.c;
  const sv = M.services(), byCat = {};
  sv.forEach(s => (byCat[s.cat || 'Outros'] = byCat[s.cat || 'Outros'] || []).push(s));
  el.innerHTML = `<header class="scr-hd"><div class="ttl"><h1>Precificação</h1><p class="sub">Os serviços estão consistentes? Lucro por hora de cada um</p></div></header>
    <div class="card pr-base"><div class="fld"><label>Despesas do salão</label><div class="chips" data-dp><button class="chip${c.despesas ? '' : ' on'}" data-v="0">Não contar</button><button class="chip${c.despesas ? ' on' : ''}" data-v="1">Contar</button></div></div>
      <small class="muted">${c.despesas ? 'Conta o custo por hora do salão (renda, luz…) em cada serviço.' : 'Só conta o preço, o tempo e os produtos de cada serviço.'}</small></div>
    ${c.despesas ? `<div class="card pr-base">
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
    </div>` : ''}
    <div class="card pr-base">
      <div class="fld"><label>Lucro por hora de referência</label><div class="chips" data-lm><button class="chip${c.lucroModo !== 'hora' ? ' on' : ''}" data-m="base">Igual a um serviço</button><button class="chip${c.lucroModo === 'hora' ? ' on' : ''}" data-m="hora">Escrevo o valor</button></div></div>
      ${c.lucroModo === 'hora'
        ? `<div class="li in"><label for="pr-lh">Lucro que queres por hora</label><span><input id="pr-lh" inputmode="decimal" value="${money(c.lucroHora)}"> €</span></div>`
        : `<div class="fld"><label for="pr-bs">Serviço base</label><select id="pr-bs">${sv.map(x => `<option value="${x.id}"${B.base && x.id === B.base.id ? ' selected' : ''}>${h(x.nome)} · ${eur(x.preco)} · ${minutos(x)} min</option>`).join('')}</select></div>
          ${B.base ? (r => `<div class="li"><span><small>${h(B.base.nome)}: ${eur(r.atual)}${c.despesas ? ' − tempo ' + eur(r.tempo) : ''} − produtos ${eur(r.prod)} = ${eur(r.lucro)} em ${r.min} min</small></span></div>`)(calcula(B.base, B)) : ''}`}
      <div class="li tot"><span>Lucro por hora</span><span>${eur(B.alvoH)}</span></div>
    </div>
    <p class="hint">Em cada serviço: o lucro por hora que dá ao preço atual (verde = igual ou acima da referência, vermelho = abaixo) e o preço que daria o mesmo lucro por hora (arredondado a 0,50 €, sem IVA). Toca num serviço para escolher os produtos que gasta e os minutos a contar.</p>
    ${Object.keys(byCat).map(cat => `<div class="card"><div class="ghd">${h(cat)}</div>${byCat[cat].map(s => {
      const r = calcula(s, B), dif = r.sug - r.atual, semP = !(s.custoProd || []).length, fg = faltaG(s), ok = r.lucroH >= B.alvoH - 0.5;
      return `<button class="li btnli pr-row" data-s="${s.id}"><span><b>${h(s.nome)}${B.base && s.id === B.base.id && c.lucroModo !== 'hora' ? ' <small class="pill">base</small>' : ''}</b><small>${eur(r.atual)} · ${r.min} min${semP ? ' · <i>sem produtos</i>' : ' · produtos ' + eur(r.prod)}${fg ? ' · <i class="pr-dn">faltam gramas</i>' : ''}</small></span><span class="pr-v"><b class="${ok ? 'pr-up' : 'pr-dn'}">${eur(r.lucroH)}/h</b><small>${Math.abs(dif) >= 0.5 ? `para igualar: ${eur(r.sug)}` : 'consistente ✓'}</small></span></button>`;
    }).join('')}</div>`).join('') || '<p class="muted">Ainda não tens serviços.</p>'}`;
  const q = s => el.querySelector(s);
  const ao = (sel, k, f) => { const i = q(sel); if (i) i.onchange = () => guarda({ [k]: f(i.value) }); };
  ao('#pr-ac', 'acerto', v => Math.max(0, num(v)));
  ao('#pr-oc', 'ocup', v => (v.trim() ? Math.min(100, Math.max(1, Math.round(num(v)))) : 0)); // vazio = o da agenda
  ao('#pr-hr', 'horas', v => Math.max(0, num(v)));
  ao('#pr-lh', 'lucroHora', v => Math.max(0, num(v)));
  ao('#pr-bs', 'base', v => v);
  q('[data-dp]').onclick = e => { const b = e.target.closest('[data-v]'); if (b) guarda({ despesas: b.dataset.v === '1' }); };
  q('[data-lm]').onclick = e => { const b = e.target.closest('[data-m]'); if (b) guarda({ lucroModo: b.dataset.m }); };
  el.querySelectorAll('[data-s]').forEach(b => (b.onclick = () => servSheet(db.get('services', b.dataset.s))));
}

// Por serviço: minutos a contar e produtos gastos (pesquisa no stock, quantidade em unidades)
function servSheet(s0) {
  const s = JSON.parse(JSON.stringify(s0)); s.custoProd = (s.custoProd || []).map(x => {
    if (x.g != null) return x;
    // antigas em unidades: 1 un. era o valor por defeito (ex.: 1 L de champô) → fica por escrever; outras passam a gramas pelo tamanho
    const p = db.get('products', x.productId), t = p ? tamNum(p) : 0;
    return { productId: x.productId, g: x.q && x.q !== 1 && t ? r2(x.q * t) : '' };
  }); const tams = {}; // tamanhos escritos aqui para produtos sem tamanho
  const pn = sheet(sheetHead(s.nome) + `<div class="form">
    <div class="li in"><label for="ps-m">Minutos a contar<small>duração do serviço: ${+s0.dur || 0} min</small></label><span><input id="ps-m" inputmode="numeric" value="${s.minCusto > 0 ? s.minCusto : ''}" placeholder="${+s0.dur || 0}"> min</span></div>
    <div class="fld"><label for="ps-q">Produtos que gasta</label><input id="ps-q" placeholder="Pesquisar no stock…" autocomplete="off"><div class="card res-list" data-res hidden></div></div>
    <div class="card it-list" data-its></div>
    <div class="card pr-res" data-tot></div>
    <button class="btn primary big" data-ok>Guardar</button></div>`);
  const q = x => pn.querySelector(x), res = q('[data-res]'), its = q('[data-its]');
  const conta = () => {
    s.minCusto = num(q('#ps-m').value) || 0;
    const B = base(); let r = calcula(s, B, tams);
    if (B.c.lucroModo !== 'hora' && B.base && B.base.id === s0.id) { B.alvoH = r.lucroH; r = calcula(s, B, tams); } // é o serviço base: a referência muda com ele
    q('[data-tot]').innerHTML = `${B.c.despesas ? `<div class="li"><span>Despesas do salão (${r.min} min)</span><span>${eur(r.tempo)}</span></div>` : `<div class="li"><span>Tempo</span><span>${r.min} min</span></div>`}<div class="li"><span>Produtos</span><span>${eur(r.prod)}</span></div>
      ${B.c.despesas ? `<div class="li"><span>Custo</span><span>${eur(r.custo)}</span></div>` : ''}<div class="li"><span>Preço atual</span><span>${eur(r.atual)}</span></div>
      <div class="li"><span>Lucro a este preço</span><span>${eur(r.lucro)} · <b class="${r.lucroH >= B.alvoH - 0.5 ? 'pr-up' : 'pr-dn'}">${eur(r.lucroH)}/h</b></span></div>
      <div class="li tot"><span>Preço para ${eur(B.alvoH)}/h</span><span>${eur(r.sug)}</span></div>`;
  };
  const lista = () => {
    its.innerHTML = s.custoProd.map((x, k) => { const p = db.get('products', x.productId), un = p ? precoUnProd(p) : 0, t = p ? tams[p.id] || tamNum(p) : 0;
      const qv = x.g, uni = 'g';
      return `<div class="li it-row"><span><b>${h(p ? p.nome : 'Produto apagado')}</b><small>${p ? (un ? eur(un) + (t ? ' / ' + money(t).replace(/,00$/, '') + ' g' : '/un.') : 'sem preço no stock') : ''}<span data-lc="${k}">${p && un && (x.g == null || t) ? ' · ' + eur(linhaCusto(x, tams[x.productId])) : ''}</span></small>
        ${p && !tamNum(p) ? `<label class="pr-tam">Embalagem de <input data-t="${k}" inputmode="decimal" value="${tams[p.id] ? money(tams[p.id]).replace(/,00$/, '') : ''}" placeholder="ex.: 60"> g/ml</label>` : ''}</span>
        <span class="it-ctl"><input data-q="${k}" inputmode="decimal" value="${qv === '' || qv == null ? '' : money(qv).replace(/,00$/, '')}" placeholder="0" aria-label="Quantidade"><small>${uni}</small><button class="icon-btn sm" data-del="${k}" aria-label="Tirar">${icon('x', 16)}</button></span></div>`; }).join('');
    its.hidden = !s.custoProd.length; conta();
  };
  q('#ps-q').oninput = e => {
    const w = norm(e.target.value.trim()).split(/\s+/).filter(Boolean); // sem acentos: «champo» encontra «Champô»
    const R = w.length ? S.products().filter(p => { const t = norm(p.nome + ' ' + S.catKey(p)); return w.every(x => t.includes(x)); }).slice(0, 15) : [];
    res.innerHTML = R.map(p => `<button class="li btnli res" data-p="${p.id}"><span>${h(p.nome)}<small>${h(S.catKey(p))}${precoUnProd(p) ? ' · ' + eur(precoUnProd(p)) + '/un.' : ''}</small></span></button>`).join('') || (w.length ? '<p class="muted">Nada encontrado</p>' : '');
    res.hidden = !w.length;
  };
  res.onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const x = s.custoProd.find(y => y.productId === b.dataset.p); if (!x) s.custoProd.push({ productId: b.dataset.p, g: '' }); q('#ps-q').value = ''; res.hidden = true; lista();
    const k = s.custoProd.findIndex(y => y.productId === b.dataset.p), i = its.querySelector(`[data-q="${k}"]`); if (i) i.focus(); };
  // escrever não redesenha a lista (o cursor ficava perdido): só atualiza o custo da linha e o total
  const linha = k => { const x = s.custoProd[k], e = its.querySelector(`[data-lc="${k}"]`); if (e) e.textContent = linhaCusto(x, tams[x.productId]) ? ' · ' + eur(linhaCusto(x, tams[x.productId])) : ''; };
  its.oninput = e => {
    const k = e.target.dataset.q, t = e.target.dataset.t;
    if (k != null) { s.custoProd[+k].g = e.target.value.trim() ? Math.max(0, num(e.target.value)) : ''; linha(+k); }
    else if (t != null) { tams[s.custoProd[+t].productId] = Math.max(0, num(e.target.value)); linha(+t); }
    else return;
    conta();
  };
  its.onclick = e => { const d = e.target.closest('[data-del]'); if (d) { s.custoProd.splice(+d.dataset.del, 1); lista(); } };
  q('#ps-m').oninput = conta;
  q('[data-ok]').onclick = async () => {
    for (const [id, v] of Object.entries(tams)) if (v > 0) { const p = db.get('products', id); if (p && !tamNum(p)) await db.put('products', Object.assign(p, { tam: money(v).replace(/,00$/, '') + ' g' })); }
    const n = Object.assign(s0, { custoProd: s.custoProd.filter(x => +x.g > 0) });
    if (s.minCusto > 0 && s.minCusto !== +s0.dur) n.minCusto = s.minCusto; else delete n.minCusto;
    await db.put('services', n); toast('Guardado'); pn.close();
  };
  lista();
}
