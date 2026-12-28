// Fecho do mês por fases: 1 Faturação › 2 Despesas › 3 Encomendas › 4 Fechar.
// Pode-se parar em qualquer fase: o que já se conferiu fica em settings.fechos[ym] (sincroniza com o outro aparelho)
// até o mês ficar fechado. Os valores são sempre os atuais; em ok[fase] fica o valor que se conferiu, para avisar se mudar.
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import { h, icon, eur, num, money, toast, confirmBox, todayIso, dShort, dWeek, periodYM } from './util.js';
import { caixaSheet } from './fechocaixa.js';
import { buildFecho, tots, closings, expForm, maOf } from './contab.js';
import { conta, pConta, abertos, destHtml, destSheet } from './destinos.js';
import { fechadoSheet } from './fechopdf.js';
import { go, back } from './app.js';

const r2 = v => Math.round((v || 0) * 100) / 100;
export const FASES = [['fat', 'Faturação'], ['desp', 'Despesas'], ['enc', 'Encomendas'], ['fim', 'Fechar']];

// ---------- Rascunho ----------
export const rascunhos = () => db.settings().fechos || {};
export const rascunho = ym => rascunhos()[ym] || null;
let fila = Promise.resolve(); // uma gravação de cada vez (dois toques seguidos não se tapam)
function muda(ym, fn) {
  fila = fila.catch(() => {}).then(() => {
    const T = JSON.parse(JSON.stringify(rascunhos())), d = T[ym] || {};
    d.ok = d.ok || {}; d.dias = d.dias || {};
    if (fn(d) === null) delete T[ym]; else T[ym] = Object.assign(d, { em: Date.now() });
    return db.saveSettings({ fechos: T });
  });
  return fila;
}
// a fase em que o fecho ficou (0 a 3)
export function faseDe(ym) { const d = rascunho(ym); if (!d) return 0; const i = FASES.findIndex(([k]) => !(d.ok && d.ok[k] != null)); return i < 0 ? 3 : i; }
// reabrir um mês fechado: volta à última fase, com a nota, o ordenado e o que foi mudado à mão
export async function reabrir(F) {
  const st = M.stats(F.a, F.b), p = periodYM(F.ym);
  await muda(F.ym, d => {
    if (F.a !== p.a || F.b !== p.b) { d.a = F.a; d.b = F.b; }
    if (F.fatEd) d.fat = F.fat;
    if (F.dias !== st.dias) d.nd = F.dias;
    d.ord = F.ord || 0; if (F.nota) d.nota = F.nota; if (F.dep) d.dep = F.dep;
    const v = k => r2(F.sec.filter(s => (s.k === 'var') === (k === 'enc')).reduce((t, s) => t + s.v, 0));
    d.ok = { fat: F.fatEd ? r2(st.fat) : F.fat, desp: v('desp'), enc: v('enc') };
  });
  await db.del('closings', F.id);
}

const montar = (p, d) => { const F = buildFecho(p, { a: d.a, b: d.b, fat: d.fat, fatEd: d.fat != null, dias: d.nd, ord: d.ord }); if (d.nota) F.nota = d.nota; return F; };
const ehVar = s => s.k === 'var';
const soma = L => r2(L.reduce((t, s) => t + s.v, 0));

// ---------- Ecrã ----------
let espera = {}; // campos da última fase escritos e ainda por gravar: { ym, tempo, dados }
export function renderFecho(el, [ym, fase]) {
  if (!/^\d{4}-\d{2}$/.test(ym || '')) { go('contabilidade', true); return; }
  const p = periodYM(ym);
  if (closings().some(c => c.ym === ym)) {
    el.innerHTML = `<button class="back" data-back>‹ Voltar</button><div class="empty"><p>${h(p.nome)} ${p.y} já está fechado.</p><p><a href="#/contabilidade">Ver os meses fechados</a></p></div>`;
    el.querySelector('[data-back]').onclick = back; return;
  }
  const d = Object.assign({ ok: {}, dias: {} }, rascunho(ym), espera.ym === ym ? espera.dados : {});
  const F = montar(p, d), st = M.stats(F.a, F.b), n = fase ? Math.min(4, Math.max(1, +fase || 1)) - 1 : faseDe(ym), k = FASES[n][0];
  const agora = { fat: r2(st.fat), desp: soma(F.sec.filter(s => !ehVar(s))), enc: soma(F.sec.filter(ehVar)) };
  const feito = x => d.ok[x] != null, mudou = x => feito(x) && Math.abs(d.ok[x] - agora[x]) > 0.005;
  const aviso = mudou(k) ? `<p class="warn">Mudou desde que conferiste: era ${eur(d.ok[k])}, agora é ${eur(agora[k])}.</p>` : '';
  const seguinte = t => `<button class="btn primary big" data-ok>${feito(k) && !mudou(k) ? 'Continuar' : t}</button>`;
  const corpo = { fat: fFat, desp: fDesp, enc: fEnc, fim: fFim }[k];
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>Fecho de ${h(p.nome.toLowerCase())}</h1><p class="sub">${dShort(F.a)} a ${dShort(F.b)} · podes parar e voltar quando quiseres</p></div></header>
    <div class="fc-steps" role="tablist">${FASES.map(([x, l], i) => `<button role="tab" class="${i === n ? 'on' : ''}${feito(x) ? ' ok' : ''}${mudou(x) ? ' mud' : ''}" aria-selected="${i === n}" data-f="${i + 1}"><i>${feito(x) ? (mudou(x) ? '!' : icon('check', 14)) : i + 1}</i>${l}</button>`).join('')}</div>
    ${corpo({ p, d, F, st, agora, aviso, seguinte, feito, mudou })}`;
  const q = s => el.querySelector(s), todos = (s, fn) => el.querySelectorAll(s).forEach(fn);
  q('[data-back]').onclick = back;
  todos('[data-f]', b => (b.onclick = () => go('fecho/' + ym + '/' + b.dataset.f, true)));
  todos('[data-go]', b => (b.onclick = () => go(b.dataset.go)));
  const ok = q('[data-ok]'); if (ok) ok.onclick = async () => { await muda(ym, x => { x.ok[k] = agora[k]; }); go('fecho/' + ym + '/' + (n + 2), true); };
  // 1 Faturação
  todos('[data-dia]', b => (b.onclick = () => caixaSheet(b.dataset.dia)));
  todos('[data-visto]', b => (b.onclick = () => muda(ym, x => { if (b.getAttribute('aria-pressed') === 'true') delete x.dias[b.dataset.visto]; else x.dias[b.dataset.visto] = +b.dataset.v; })));
  const pa = q('#fc-a'), pb = q('#fc-b');
  if (pa) pa.onchange = pb.onchange = () => {
    const a = pa.value || F.a, b = pb.value || F.b; if (a > b) { toast('O início tem de ser antes do fim'); pa.value = F.a; pb.value = F.b; return; }
    muda(ym, x => { if (a === p.a && b === p.b) { delete x.a; delete x.b; } else { x.a = a; x.b = b; } });
  };
  const per = q('[data-per]'); if (per) per.onclick = () => { per.hidden = true; q('[data-perb]').hidden = false; };
  // 2 Despesas
  todos('[data-e]', b => (b.onclick = () => expForm(db.get('expenses', b.dataset.e), null, maOf(p))));
  todos('[data-ne]', b => (b.onclick = () => expForm(null, b.dataset.ne, maOf(p))));
  todos('[data-ng]', b => (b.onclick = () => S.addSheet('gastos', null, { mes: ym })));
  // 3 Encomendas
  todos('[data-enc]', b => (b.onclick = () => go('encomendas/' + ym)));
  todos('[data-nc]', b => (b.onclick = () => S.addSheet('compras', null, { mes: ym })));
  todos('[data-nd]', b => (b.onclick = () => destSheet(null, ym)));
  todos('[data-c]', b => (b.onclick = () => S.addSheet('compras', db.get('purchases', b.dataset.c))));
  // 4 Fechar
  if (k === 'fim') ligaFim(el, p, F, st);
}

// Dias com pagamentos, tips ou marcações por receber, com o valor de cada um
export function diasDe(F, st) {
  const D = {}, dia = x => D[x] = D[x] || { v: 0, n: 0, tips: 0, pend: 0 }, hoje = todayIso();
  st.pagas.forEach(b => { const x = dia(M.diaPago(b)); x.v += M.paidValue(b); x.n++; });
  st.lTips.forEach(t => { const x = dia(t.data); x.v += t.valor; x.tips += t.valor; });
  st.list.forEach(b => { if (!b.pago && b.estado !== 'falta' && b.estado !== 'cancelada' && b.data <= hoje) dia(b.data).pend++; });
  return Object.keys(D).sort().map(k => Object.assign(D[k], { data: k, v: r2(D[k].v) }));
}
function fFat({ p, d, F, st, agora, aviso, seguinte }) {
  const L = diasDe(F, st), visto = x => d.dias[x.data] != null && Math.abs(d.dias[x.data] - x.v) < 0.005;
  const nv = L.filter(visto).length, pend = L.reduce((t, x) => t + x.pend, 0), porAcabar = F.b >= todayIso();
  return `<div class="card hero"><small>Faturação</small><b class="big">${eur(agora.fat)}</b><small class="muted">${st.dias} ${st.dias === 1 ? 'dia' : 'dias'} com trabalho${st.tips ? ' · com ' + eur(st.tips) + ' de tips' : ''}</small></div>
    ${aviso}${porAcabar ? `<p class="warn">O mês só acaba a ${dShort(F.b)}. O que faturares até lá ainda vai entrar.</p>` : ''}
    ${pend ? `<p class="warn">${pend === 1 ? 'Há 1 marcação por receber' : 'Há ' + pend + ' marcações por receber'} neste mês. Abre o dia para receber ou marcar falta.</p>` : ''}
    <p class="hint">Toca num dia para abrir a caixa e corrigir um valor. Toca na bola para marcares o dia como visto${nv ? ` (${nv} de ${L.length})` : ''}.</p>
    <div class="card fc-dias">${L.map(x => { const v = visto(x), era = !v && d.dias[x.data] != null;
      return `<div class="fc-dia${v ? ' ok' : ''}"><button class="fc-v" data-visto="${x.data}" data-v="${x.v}" aria-pressed="${v}" aria-label="${h(dWeek(x.data))} visto">${v ? icon('check', 16) : ''}</button>
        <button class="li btnli" data-dia="${x.data}"><span><b>${h(dWeek(x.data))}</b><small>${[x.n ? x.n + (x.n === 1 ? ' pagamento' : ' pagamentos') : '', x.tips ? eur(x.tips) + ' de tips' : '', x.pend ? `<em class="red">${x.pend} por receber</em>` : '', era ? 'era ' + eur(d.dias[x.data]) : ''].filter(Boolean).join(' · ')}</small></span><span>${eur(x.v)} ›</span></button></div>`; }).join('') || '<p class="muted">Nada recebido neste mês.</p>'}</div>
    <button class="link" data-per${d.a ? ' hidden' : ''}>Alterar as datas deste mês</button>
    <div class="card" data-perb${d.a ? '' : ' hidden'}><div class="row2"><div class="fld"><label for="fc-a">De</label><input type="date" id="fc-a" value="${F.a}"></div><div class="fld"><label for="fc-b">Até</label><input type="date" id="fc-b" value="${F.b}"></div></div><small class="muted">Só para este fecho. O habitual é ${p.txt}.</small></div>
    ${seguinte('Faturação conferida')}`;
}
function fDesp({ F, agora, aviso, seguinte }) {
  const G = S.gruposConsumo(F.cons), gk = Object.keys(G).sort((a, b) => G[b].v - G[a].v);
  return `<div class="card hero"><small>Gastos fixos e gerais</small><b class="big">${eur(agora.desp)}</b><small class="muted">Toca numa despesa para corrigir o valor</small></div>
    ${aviso}
    ${F.sec.filter(s => !ehVar(s)).map(s => `<div class="card"><div class="ghd">${h(s.t)}<span>${eur(s.v)}</span></div>
      ${s.it.map(x => `<button class="li btnli" data-e="${h(x[3])}"><span><b>${h(x[0])}</b><small>${h(x[2])}</small></span><span>${eur(x[1])} ›</span></button>`).join('') || '<p class="muted">Nada neste mês.</p>'}
      <button class="link" data-ne="${h(s.t)}">+ Adicionar em ${h(s.t)}</button></div>`).join('')}
    <div class="pr-sec"><b>Consumos de produtos · ${eur(F.consV)}</b><small class="muted">O que gastaste no mês. Não soma às despesas: contam as encomendas, na fase seguinte.</small></div>
    ${gk.map(c => `<div class="card"><div class="ghd">${h(c)}<span>${eur(G[c].v)}</span></div>${Object.entries(G[c].it).map(([nm, x]) => `<div class="li sm"><span>${h(nm)}</span><span class="muted">${String(r2(x.q)).replace('.', ',')} un. · ${eur(x.v)}</span></div>`).join('')}</div>`).join('') || '<div class="card"><p class="muted">Sem consumos registados neste mês.</p></div>'}
    <div class="row-btns"><button class="btn" data-ng>+ Consumos</button><button class="btn" data-go="consumos/mes/${F.ym}">Corrigir consumos</button></div>
    ${seguinte('Despesas conferidas')}`;
}
function fEnc({ F, agora, aviso, seguinte }) {
  const mes = h(F.nome.toLowerCase()), dest = F.comp.filter(c => c.reserva).map(c => conta(c)), C = F.comp.filter(c => !c.reserva), ant = abertos().filter(x => S.mesComp(x.r) < F.ym);
  return `<div class="card hero"><small>Encomendas e compras (despesas variáveis)</small><b class="big">${eur(agora.enc)}</b><small class="muted">${dest.length ? `${eur(r2(dest.reduce((t, x) => t + x.total, 0)))} destinados a compras · ` : ''}${C.length} ${C.length === 1 ? 'compra' : 'compras'} em ${mes}</small></div>
    ${aviso}
    <div class="card"><h3>1. Vê o que falta encomendar</h3><p class="hint">As sugestões pelo que está baixo em stock e pelo consumo. Podes sair da app e voltar depois: o fecho fica aqui.</p><button class="btn" data-enc>Ver o que falta encomendar</button></div>
    <div class="card"><h3>2. Destina um valor a cada compra</h3><p class="hint">Podes arredondar. Conta já em ${mes} e não mexe no stock.</p>
      ${dest.map(x => destHtml(x)).join('')}
      <button class="btn" data-nd>+ Destinar valor</button>
      ${ant.length ? `<h3 class="ds-ant">Saldos de meses anteriores</h3>${ant.map(x => destHtml(x, true)).join('')}` : ''}</div>
    <div class="card"><h3>3. Quando tiveres a fatura, regista a compra</h3><p class="hint">Produtos e preços reais: entra no stock e sai do valor destinado. Podes fazê-lo mais tarde, mesmo com o mês fechado.</p>
      ${C.map(c => `<button class="li btnli" data-c="${c.id}"><span><b>${h(S.pName(c))}</b><small>${h(dShort(c.data))}${(c.items || []).length > 1 ? ' · ' + c.items.length + ' produtos' : ''}${pConta(c) < S.pTotal(c) ? ' · sai do valor destinado' + (pConta(c) ? ', passa ' + eur(pConta(c)) : '') : ''}</small></span><span>${eur(S.pTotal(c))} ›</span></button>`).join('') || '<p class="muted">Ainda nenhuma compra neste mês.</p>'}
      <button class="btn" data-nc>+ Registar compra</button></div>
    ${seguinte('Encomendas conferidas')}`;
}
function fFim({ p, d, F, st, feito, mudou }) {
  const falta = FASES.slice(0, 3).filter(([x]) => !feito(x) || mudou(x)).map(x => x[1].toLowerCase());
  const ln = (l, v) => `<div class="fe-h sm"><span>${l}</span><span class="v">${v}</span></div>`;
  const inp = (id, v, lab, suf) => `<span class="fe-in"><input id="${id}" inputmode="decimal" aria-label="${lab}" value="${v}">${suf || ''}</span>`;
  return `${falta.length ? `<p class="warn">Falta conferir: ${falta.join(', ')}.</p>` : '<p class="ok-line">Está tudo conferido.</p>'}
    ${F.b >= todayIso() ? `<p class="warn">O mês só acaba a ${dShort(F.b)}. Se fechares já, o que faturares até lá não entra.</p>` : ''}
    <div class="card"><div class="fe-h"><span><b>Faturação</b><small data-fatl></small></span>${inp('fe-fat', money(F.fat), 'Faturação', ' €')}</div>
      <button class="link" data-fatx${F.fatEd ? '' : ' hidden'}>Voltar ao valor dos Relatórios (${eur(st.fat)})</button>
      <div class="fe-h sm"><span>Dias trabalhados</span>${inp('fe-dias', F.dias, 'Dias trabalhados')}</div>${ln('Faturação por dia', '<span data-t="dia"></span>')}</div>
    <div class="card">${F.sec.map(s => ln(h(s.t), '− ' + eur(s.v))).join('')}<div class="fe-h"><span><b>Total de despesas</b></span><span class="v" data-t="desp"></span></div></div>
    <div class="card"><div class="fe-h big"><span><b>Lucro</b></span><span class="v" data-t="luc"></span></div>
      <div class="fe-h sm"><span>Ordenado</span>${inp('fe-ord', money(F.ord || 0), 'Ordenado', ' €')}</div>
      <div class="fe-h"><span><b>Poupança</b><small>Lucro menos ordenado</small></span><span class="v" data-t="pou"></span></div></div>
    <div class="card fe-nota"><label for="fe-nota"><b>Nota do mês</b><small>Uma observação sobre os valores deste mês</small></label><textarea id="fe-nota" rows="3" placeholder="Ex.: férias 2 semanas; comprei stock a dobrar para o Natal">${h(F.nota || '')}</textarea></div>
    <button class="btn primary big" data-fechar>Fechar ${h(p.nome)}</button>`;
}
function ligaFim(el, p, F, st) {
  const ym = p.ym, q = s => el.querySelector(s);
  const conta = () => {
    const t = tots(F), poe = (k, v, neg) => { const x = q(`[data-t="${k}"]`); x.textContent = v; x.classList.toggle('red', !!neg); };
    poe('dia', eur(t.dia)); poe('desp', '− ' + eur(t.desp)); poe('luc', eur(t.luc), t.luc < 0); poe('pou', eur(t.pou), t.pou < 0);
    q('[data-fatl]').textContent = F.fatEd ? 'Alterada por ti' : 'Vem dos Relatórios' + (F.tips ? ' · com ' + eur(F.tips) + ' de tips' : ''); q('[data-fatx]').hidden = !F.fatEd;
  };
  // Grava um pouco depois e nunca com o cursor num campo: gravar redesenha o ecrã (perdia-se o toque ou o texto a meio)
  const grava = async () => {
    clearTimeout(espera.tempo); if (!espera.ym) return;
    const { ym: y, dados } = espera; espera = {};
    await muda(y, x => { for (const c in dados) if (dados[c] == null || dados[c] === '') delete x[c]; else x[c] = dados[c]; });
  };
  const tentar = () => { const a = document.activeElement; if (el.isConnected && el.contains(a) && a.matches('input,textarea') && !document.hidden) { espera.tempo = setTimeout(tentar, 600); return; } grava(); };
  const guarda = o => { clearTimeout(espera.tempo); espera = { ym, dados: Object.assign({}, espera.ym === ym ? espera.dados : {}, o), tempo: setTimeout(tentar, 600) }; conta(); };
  q('#fe-fat').oninput = e => { F.fat = num(e.target.value); F.fatEd = true; guarda({ fat: F.fat }); };
  q('[data-fatx]').onclick = () => { F.fat = r2(st.fat); F.fatEd = false; q('#fe-fat').value = money(F.fat); guarda({ fat: null }); };
  q('#fe-dias').oninput = e => { F.dias = Math.max(0, parseInt(e.target.value, 10) || 0); guarda({ nd: F.dias === st.dias ? null : F.dias }); };
  q('#fe-ord').oninput = e => { F.ord = num(e.target.value); guarda({ ord: F.ord }); };
  q('#fe-nota').oninput = e => { F.nota = e.target.value; guarda({ nota: F.nota }); };
  q('[data-fechar]').onclick = async () => {
    const falta = q('.warn');
    if (falta && !(await confirmBox([...el.querySelectorAll('.warn')].map(x => x.textContent).join(' ') + ' Queres fechar mesmo assim?', 'Fechar mesmo assim'))) return;
    clearTimeout(espera.tempo); espera = {};
    const G = Object.assign({}, F, { fechadoEm: Date.now() }); delete G.cons; delete G.comp; delete G.consV; G.nota = (G.nota || '').trim(); if (!G.nota) delete G.nota; const dep = (rascunho(ym) || {}).dep; if (dep) G.dep = dep;
    await db.put('closings', G); await muda(ym, () => null);
    toast(F.nome + ' fechado'); go('contabilidade', true); fechadoSheet(G);
  };
  conta();
}
