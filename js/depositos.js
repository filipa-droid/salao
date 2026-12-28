// Depósitos (a seguir ao fecho do mês, #/depositos/AAAA-MM): quanto dinheiro pôr em cada conta e quanto deixar em cash.
// Cada despesa do fecho, o ordenado e a poupança saem de uma conta; cada forma de pagamento entra numa conta.
// Precisa = o que sai de lá; já entrou = o que se recebeu lá; a diferença é o que falta pôr (ou o que se pode tirar).
// settings.contas = { L: [{id, nome}], de: {chave: conta}, met: {método: conta} } → escolhas que passam de mês para mês.
// closing.dep = { de, met, ok: {conta: valor confirmado} } → as escolhas e os vistos desse mês.
import * as db from './db.js';
import * as M from './model.js';
import { h, icon, eur, sheet, sheetHead, toast, confirmBox, aoGuardar, periodYM, dShort } from './util.js';
import { tots } from './contab.js';
import { go, back } from './app.js';

const r2 = v => Math.round((v || 0) * 100) / 100;
export const CASH = 'cash';
const guardado = () => Object.assign({ L: [{ id: CASH, nome: 'Cash guardado' }], de: {}, met: { Dinheiro: CASH, Tips: CASH } }, db.settings().contas);
export const contas = () => guardado().L;

// tudo o que sai: [{ k (chave que se mantém de mês para mês), nome, v, sub, g (grupo) }]
function saidas(F) {
  const L = [];
  F.sec.forEach(s => s.it.forEach(x => { if (r2(x[1]) > 0) L.push({ k: x[3] ? 'e:' + x[3] : 'n:' + s.k + ':' + x[0], nome: x[0], v: r2(x[1]), sub: x[2], g: s.t }); }));
  if (r2(F.ord) > 0) L.push({ k: 'ord', nome: 'Ordenado', v: r2(F.ord), g: 'Ordenado e poupança' });
  const p = tots(F).pou; if (p > 0) L.push({ k: 'pou', nome: 'Poupança', v: p, g: 'Ordenado e poupança' });
  return L;
}
export function calcula(F) {
  const S = guardado(), d = F.dep || {}, ids = new Set(S.L.map(c => c.id)), vale = id => (ids.has(id) ? id : '');
  const de = k => vale(d.de && k in d.de ? d.de[k] : S.de[k]), met = m => vale(d.met && m in d.met ? d.met[m] : S.met[m]);
  const sai = saidas(F).map(x => Object.assign(x, { c: de(x.k) }));
  const entra = Object.entries(M.stats(F.a, F.b).metodos).map(([m, v]) => ({ m, v: r2(v), c: met(m) })).filter(x => x.v);
  const soma = L => r2(L.reduce((t, x) => t + x.v, 0));
  const C = S.L.map(c => { const s = sai.filter(x => x.c === c.id), e = entra.filter(x => x.c === c.id), prec = soma(s), tem = soma(e); return { c, s, e, prec, tem, dif: r2(prec - tem), ok: d.ok && d.ok[c.id] != null ? d.ok[c.id] : null }; });
  return { C, sai, entra, semS: sai.filter(x => !x.c), semE: entra.filter(x => !x.c), falta: Math.max(0, -tots(F).pou), recebido: soma(entra) };
}
const visto = x => x.ok != null && Math.abs(x.ok - x.dif) < 0.005;
const usada = x => x.s.length || x.e.length;
// está tudo escolhido e confirmado?
export const feito = F => { const r = calcula(F); return !r.semS.length && !r.semE.length && r.C.filter(usada).every(x => visto(x) || !x.dif); };
export const oQue = x => (x.c.id === CASH ? `Guardar ${eur(x.prec)}` : x.dif > 0 ? `Pôr ${eur(x.dif)}` : x.dif < 0 ? `Tirar ${eur(-x.dif)}` : 'Não mexer');

let fila = Promise.resolve(); // uma gravação de cada vez
const mudaMes = (ym, fn) => (fila = fila.catch(() => {}).then(async () => { const F = db.get('closings', ym); if (!F) return; const n = JSON.parse(JSON.stringify(F)); n.dep = Object.assign({ de: {}, met: {}, ok: {} }, n.dep); fn(n.dep); await db.put('closings', n); }));
const mudaDef = fn => (fila = fila.catch(() => {}).then(() => { const S = JSON.parse(JSON.stringify(guardado())); fn(S); return db.saveSettings({ contas: S }); }));

// nova conta, ou mudar o nome / apagar uma
function contaSheet(c, aoCriar) {
  const pn = sheet(sheetHead(c ? 'Conta' : 'Nova conta') + `<div class="form"><div class="fld"><label for="ct-n">Nome</label><input id="ct-n" value="${h(c ? c.nome : '')}" placeholder="Ex.: Conta do salão, Conta pessoal, Poupança" ${c ? '' : 'autofocus'}></div>
    <button class="btn primary big" data-ok>Guardar</button>${c && c.id !== CASH ? '<button class="btn danger-ghost" data-del>Apagar conta</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  aoGuardar(q('[data-ok]'), async () => {
    const nome = q('#ct-n').value.trim(); if (!nome) { toast('Escreve o nome da conta'); q('#ct-n').focus(); return; }
    if (contas().some(x => x.id !== (c && c.id) && x.nome.toLowerCase() === nome.toLowerCase())) { toast('Essa conta já existe'); return; }
    const id = c ? c.id : db.uid(); await mudaDef(S => { const x = S.L.find(y => y.id === id); if (x) x.nome = nome; else S.L.push({ id, nome }); });
    pn.close(); if (!c && aoCriar) await aoCriar(id);
  });
  if (q('[data-del]')) q('[data-del]').onclick = async () => {
    if (!(await confirmBox(`Apagar «${c.nome}»? O que saía ou entrava aí fica por escolher.`, 'Apagar', true))) return;
    await mudaDef(S => { S.L = S.L.filter(x => x.id !== c.id); for (const o of [S.de, S.met]) for (const k in o) if (o[k] === c.id) delete o[k]; }); toast('Conta apagada'); pn.close();
  };
}

const aberto = { esc: null };
export function renderDepositos(el, [ym]) {
  const F = db.get('closings', ym); if (!F) { go('contabilidade', true); return; }
  const r = calcula(F), nm = F.nome.toLowerCase(), L = contas(), us = r.C.filter(usada), sem = r.semS.length;
  const sel = (tipo, k, c, rot) => `<select data-${tipo}="${h(k)}" aria-label="Conta: ${h(rot)}" class="${c ? '' : 'dp-sem'}"><option value=""${c ? '' : ' selected'}>Escolher…</option>${L.map(x => `<option value="${x.id}"${x.id === c ? ' selected' : ''}>${h(x.nome)}</option>`).join('')}<option value="+">+ Nova conta…</option></select>`;
  const grupos = [...new Set(r.sai.map(x => x.g))], abre = aberto.esc && aberto.esc.ym === ym ? aberto.esc.v : sem > 0;
  const cartoes = us.map(x => `<div class="card dp-c${visto(x) ? ' ok' : ''}"><div class="dp-h"><b>${h(x.c.nome)}</b><strong>${oQue(x)}</strong></div>${x.c.id === CASH && x.dif ? `<p class="hint">${x.dif < 0 ? `Recebeste ${eur(x.tem)} em cash: sobram ${eur(-x.dif)} para pôr nas contas.` : `Só recebeste ${eur(x.tem)} em cash: faltam ${eur(x.dif)}.`}</p>` : ''}
      ${x.s.map(y => `<div class="li sm"><span>${h(y.nome)}</span><span>${eur(y.v)}</span></div>`).join('')}
      <div class="li tot"><span>Precisa de ter</span><span>${eur(x.prec)}</span></div>
      ${x.e.map(y => `<div class="li sm"><span>Já recebido em ${h(y.m)}</span><span>− ${eur(y.v)}</span></div>`).join('')}
      ${x.dif ? `<button class="btn${visto(x) ? ' dp-ok' : ''}" data-ok="${x.c.id}" data-v="${x.dif}" aria-pressed="${visto(x)}">${visto(x) ? icon('check', 18) + ' Feito' : x.dif > 0 ? 'Já pus' : 'Já tirei'}</button>` : ''}
      ${x.ok != null && !visto(x) ? `<small class="muted">Mudou desde que confirmaste: era ${x.ok > 0 ? 'pôr' : 'tirar'} ${eur(Math.abs(x.ok))}.</small>` : ''}</div>`).join('');
  const lista = `<details class="card dp-e"${abre ? ' open' : ''}><summary><b>Onde fica o dinheiro de cada despesa</b><small>Em cash guardado ou numa conta. A app lembra-se para os próximos meses</small></summary>
      ${grupos.map(g => `<div class="ghd">${h(g)}</div>${r.sai.filter(x => x.g === g).map(x => `<div class="dp-l"><span><b>${h(x.nome)}</b><small>${eur(x.v)}${x.sub ? ' · ' + h(x.sub) : ''}</small></span>${sel('de', x.k, x.c, x.nome)}</div>`).join('')}`).join('')}</details>`;
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>Depósitos de ${h(nm)}</h1><p class="sub">${dShort(F.a)} a ${dShort(F.b)} · quanto pôr em cada conta e em cash</p></div></header>
    ${sem ? `<p class="warn">Falta escolher onde ${sem === 1 ? 'fica 1 valor' : 'ficam ' + sem + ' valores'} (${eur(r2(r.semS.reduce((t, x) => t + x.v, 0)))}).</p>` : ''}
    ${r.semE.length ? `<p class="warn">Falta dizer onde entra: ${r.semE.map(x => h(x.m) + ' (' + eur(x.v) + ')').join(', ')}.</p>` : ''}
    ${r.falta ? `<p class="warn">As despesas e o ordenado passam a faturação em ${eur(r.falta)}. Esse valor tem de vir da poupança.</p>` : ''}
    ${sem ? lista + cartoes : cartoes + lista}
    <div class="card"><h3>Onde entra o que recebes</h3>${r.entra.map(x => `<div class="dp-l"><span><b>${h(x.m)}</b><small>${eur(x.v)}</small></span>${sel('met', x.m, x.c, x.m)}</div>`).join('') || '<p class="muted">Nada recebido neste mês.</p>'}
      ${Math.abs(r.recebido - F.fat) > 0.005 ? `<p class="hint">No fecho a faturação ficou em ${eur(F.fat)}, mas os pagamentos registados somam ${eur(r.recebido)}.</p>` : ''}</div>
    <div class="card"><h3>As tuas contas</h3>${L.map(c => `<button class="li btnli" data-ct="${c.id}"><span><b>${h(c.nome)}</b></span><span>›</span></button>`).join('')}<button class="btn" data-nc>+ Nova conta</button></div>`;
  const todos = (s, fn) => el.querySelectorAll(s).forEach(fn);
  el.querySelector('[data-back]').onclick = back;
  el.querySelector('.dp-e').ontoggle = e => { aberto.esc = { ym, v: e.target.open }; };
  const poe = async (campo, k, c) => { aberto.esc = { ym, v: el.querySelector('.dp-e').open }; await mudaDef(S => { if (c) S[campo][k] = c; else delete S[campo][k]; }); await mudaMes(ym, d => { d[campo][k] = c; }); };
  for (const campo of ['de', 'met']) todos(`[data-${campo}]`, s => { const antes = s.value; s.onchange = () => { const k = s.dataset[campo]; if (s.value === '+') { s.value = antes; contaSheet(null, id => poe(campo, k, id)); } else poe(campo, k, s.value); }; });
  todos('[data-ok]', b => (b.onclick = () => mudaMes(ym, d => {
    if (b.getAttribute('aria-pressed') === 'true') { delete d.ok[b.dataset.ok]; return; }
    d.ok[b.dataset.ok] = +b.dataset.v;
    r.sai.forEach(x => { d.de[x.k] = x.c; }); r.entra.forEach(x => { d.met[x.m] = x.c; }); // confirmado: mudar as escolhas noutro mês já não mexe neste
  })));
  todos('[data-ct]', b => (b.onclick = () => contaSheet(contas().find(c => c.id === b.dataset.ct))));
  el.querySelector('[data-nc]').onclick = () => contaSheet();
}
