// Fecho de caixa do dia: lista do que recebeste (nome · valor), soma do dia e aviso das marcações por fechar.
// Os fechos ficam na tabela «caixas» (id = 'cx-AAAA-MM-DD').
import * as db from './db.js';
import * as M from './model.js';
import { bookingActions } from './caixa.js';
import { h, sheet, sheetHead, toast, eur, money, num, dWeek, dShort, confirmBox, enhanceDates } from './util.js';

const cid = d => 'cx-' + d;
export const fechada = d => db.get('caixas', cid(d));

// A caixa de um dia = as marcações pagas desse dia (todas, também as que vieram da Zappy), como nos relatórios.
// A caixa de um só dia mostra sempre todos os desse dia, mesmo que já estejam noutra caixa (aparece um aviso com a ligação).
// Só com um período escolhido à mão é que um pagamento já noutra caixa fechada não entra outra vez.
// «Desde» escolhido à mão numa caixa (fica guardado no fecho; antes de fechar fica em rascDesde)
// «Até» à mão: f.b / rascAte (por defeito, o próprio dia)
const rascDesde = {}, rascAte = {};
export function fim(d) { const f = fechada(d); return (f && f.b) || rascAte[d] || d; }
export function inicio(d) {
  const f = fechada(d), man = (f && f.a) || rascDesde[d];
  if (man && man <= fim(d)) return man;
  return d; // por defeito: só o próprio dia (a caixa fecha-se todos os dias)
}
const doPeriodo = d => { const a = inicio(d), z = fim(d); return M.bookings().filter(b => b.data >= a && b.data <= z).sort((x, y) => (x.data + x.inicio).localeCompare(y.data + y.inicio)); };
// pagamentos que já estão noutra caixa fechada não voltam a entrar (mesmo que as datas se sobreponham)
// (se o pagamento passou entretanto para um dia fora dessa caixa, já não é dela)
const jaFechados = d => new Set(db.all('caixas').filter(c => c.data !== d).flatMap(c => (c.linhas || []).filter(x => { const b = db.get('bookings', x.id), p = b && b.pago && M.diaPago(b); return !p || (p >= (c.a || c.data) && p <= (c.b || c.data)); }).map(x => x.id)));
function recebidos(d) {
  const ja = inicio(d) !== d || fim(d) !== d ? jaFechados(d) : new Set();
  return M.pagasEm(inicio(d), fim(d)).filter(b => !ja.has(b.id)).sort((x, y) => (M.diaPago(x) + x.data + x.inicio).localeCompare(M.diaPago(y) + y.data + y.inicio))
    .map(b => ({ id: b.id, data: M.diaPago(b), ...(M.diaPago(b) !== b.data ? { marc: b.data } : {}), nome: M.whoName(b), hora: b.inicio, valor: M.paidValue(b), metodo: b.pago.metodo || 'Dinheiro' }));
}
export const porFechar = d => doPeriodo(d).filter(b => !b.pago && b.estado !== 'falta' && b.estado !== 'cancelada');
const quando = (x, d) => (x.data && x.data !== d ? dShort(x.data) + ' · ' : '') + (x.marc ? 'marcação de ' + dShort(x.marc) : x.hora || x.inicio);

// tips: escritas à mão no fim do report; somam ao total do dia e ficam guardadas com o fecho; contam na faturação (M.tipsDe) com a caixa fechada
// ao reabrir uma caixa, as tips que lá estavam ficam no campo; guardam-se neste aparelho até a fechares (senão perdiam-se ao sair da app)
const KT = 'salao.tipsRasc';
const rascTips = (() => { try { return JSON.parse(localStorage.getItem(KT)) || {}; } catch (e) { return {}; } })();
const poeTips = (d, v) => { if (v) rascTips[d] = v; else delete rascTips[d]; try { localStorage.setItem(KT, JSON.stringify(rascTips)); } catch (e) {} };
function relatorio(L, d, tips) {
  const tot = L.reduce((t, x) => t + x.valor, 0) + (tips || 0), met = {};
  L.forEach(x => { met[x.metodo] = (met[x.metodo] || 0) + x.valor; });
  return `<div class="card cx-rel">${L.length ? L.map(x => `<button class="li btnli" data-cxbk="${h(x.id)}"><span>${h(x.nome)}<small>${h(quando(x, d))} · ${h(x.metodo)}</small></span><span>${eur(x.valor)}</span></button>`).join('') : '<p class="muted">Nenhum pagamento recebido neste dia.</p>'}
    <div class="li cx-tips"><label for="cx-tips">Tips</label><span><input id="cx-tips" inputmode="decimal" placeholder="0,00" value="${tips ? money(tips) : ''}"> €</span></div>
    <div class="li tot"><span>Total do dia</span><span data-cxtot>${eur(tot)}</span></div>
    ${Object.keys(met).length > 1 ? Object.entries(met).map(([k, v]) => `<div class="li cx-met"><span>${h(k)}</span><span>${eur(v)}</span></div>`).join('') : ''}</div>`;
}

export function caixaSheet(d, onChange) {
  let sair = null;
  const pn = sheet(sheetHead('Caixa') + '<div class="form" data-cx></div>', { livre: true, onClose: () => sair && sair() });
  const box = pn.querySelector('[data-cx]');
  const draw = async () => {
    // um fecho nunca se refaz sozinho: se os pagamentos mudaram, aparece o aviso com «Atualizar fecho»
    const f = fechada(d), L = recebidos(d), pend = porFechar(d);
    const a = inicio(d);
    const tot = L.reduce((t, x) => t + x.valor, 0);
    const lPend = pend.length ? `<div class="card"><h3>Por receber</h3>${pend.map(b => `<button class="li btnli" data-cxbk="${h(b.id)}"><span>${h(M.whoName(b))}<small>${h(quando(b, d))}</small></span><span>${eur(M.bTotal(b))} ›</span></button>`).join('')}</div>` : '';
    // pagamentos deste dia que foram fechados noutra caixa (ex.: de um período escolhido à mão)
    const ids = new Set(L.map(x => x.id)), noutra = f ? [] : db.all('caixas').filter(c => c.data !== d && (c.linhas || []).some(x => ids.has(x.id)));
    const lNoutra = noutra.map(c => `<p class="hint">${(n => n === 1 ? '1 destes pagamentos já está' : n + ' destes pagamentos já estão')(c.linhas.filter(x => ids.has(x.id)).length)} na caixa fechada com a data de ${h(dShort(c.data))}. Na faturação só contam uma vez. <button class="link" data-cxir="${c.data}">Ver essa caixa</button></p>`).join('');
    // marcações destes dias que foram pagas noutro dia: não somam aqui, mas ficam à vista para se poderem corrigir
    const fora = doPeriodo(d).filter(b => b.pago && M.active(b) && (M.diaPago(b) < a || M.diaPago(b) > fim(d)));
    const lFora = fora.length ? `<div class="card"><h3>Recebido noutro dia (não soma aqui)</h3>${fora.map(b => `<button class="li btnli" data-cxbk="${h(b.id)}"><span>${h(M.whoName(b))}<small>recebido a ${h(dShort(M.diaPago(b)))} · ${h(b.pago.metodo || 'Dinheiro')}</small></span><span>${eur(M.paidValue(b))} ›</span></button>`).join('')}</div>` : '';
    let html = `<label class="cx-dia date-pick"><b>${h(dWeek(d))} ▾</b><input type="date" data-cxd value="${d}" aria-label="Escolher dia"></label>
      <p class="hint cx-dh">Conta os pagamentos:</p><div class="row2 cx-desde"><div class="fld"><label for="cx-a">Desde</label><input type="date" class="compact" id="cx-a" value="${a}" max="${fim(d)}"></div><div class="fld"><label for="cx-b">Até</label><input type="date" class="compact" id="cx-b" value="${fim(d)}" min="${a}"></div></div>
      ${(f && (f.a || f.b)) || rascDesde[d] || rascAte[d] ? '<button class="link" data-cxauto>Voltar ao automático (só este dia)</button>' : ''}`;
    // caixa antiga com um período que não inclui o próprio dia: diz porque é que os pagamentos do dia não estão cá
    if (a > d || fim(d) < d) html += `<p class="warn">Esta caixa conta de ${h(dShort(a))} a ${h(dShort(fim(d)))}. Para ver os pagamentos de ${h(dShort(d))}, toca em «Voltar ao automático».</p>`;
    if (f) {
      const fl = f.linhas || [], mud = Math.abs((+f.total || 0) - tot) > 0.005 || fl.length !== L.length || fl.some((x, i) => x.id !== L[i].id || Math.abs(x.valor - L[i].valor) > 0.005 || x.metodo !== L[i].metodo);
      html += `<p class="cx-ok">Caixa fechada às ${h(new Date(f.em).toTimeString().slice(0, 5))}</p>${relatorio(fl, d, f.tips)}
        ${mud ? `<p class="warn">Os pagamentos deste dia mudaram depois do fecho (agora: ${L.length} ${L.length === 1 ? 'pagamento' : 'pagamentos'}, ${eur(tot)}).</p><button class="btn" data-cxup>Atualizar fecho</button>` : ''}
        ${lPend}${lFora}<button class="btn danger-ghost" data-cxreab>Reabrir caixa</button>`;
    } else {
      html += `${lNoutra}<h3 class="cx-h">Recebido até agora</h3>${relatorio(L, d, rascTips[d])}
        ${lPend}${lFora}
        <p class="hint">As tips entram na faturação quando fechares a caixa.</p>
        <button class="btn primary big" data-cxfe>Fechar caixa</button>`;
    }
    box.innerHTML = html;
    enhanceDates(box.querySelector('.cx-desde')); // como os outros campos de data (no iPhone o campo nativo saía do ecrã e em inglês)
    const q = s => box.querySelector(s);
    q('[data-cxd]').onchange = e => { if (e.target.value) { d = e.target.value; draw(); } };
    box.querySelectorAll('[data-cxir]').forEach(x => (x.onclick = () => { d = x.dataset.cxir; draw(); }));
    const setDesde = async (v, w) => {
      if (f) { if (v) f.a = v; else delete f.a; if (w && w !== d) f.b = w; else delete f.b; const R = recebidos(d); Object.assign(f, { linhas: R, total: R.reduce((t, x) => t + x.valor, 0) }); await db.put('caixas', f); if (onChange) onChange(); toast('Fecho atualizado'); }
      else { if (v) rascDesde[d] = v; else delete rascDesde[d]; if (w && w !== d) rascAte[d] = w; else delete rascAte[d]; }
      draw();
    };
    const ia = q('#cx-a'), ib = q('#cx-b');
    const mudou = () => { const v = ia.value || a, w = ib.value || d; if (v > w) { toast('O «desde» tem de ser antes do «até»'); draw(); return; } setDesde(v, w); };
    ia.onchange = mudou; ib.onchange = mudou;
    const au = q('[data-cxauto]'); if (au) au.onclick = () => setDesde('', '');
    // tocar num pagamento abre a marcação (para corrigir o pagamento); ao voltar, a caixa redesenha-se
    box.querySelectorAll('[data-cxbk]').forEach(x => (x.onclick = () => {
      const b = db.get('bookings', x.dataset.cxbk); if (!b) return toast('Esta marcação já não existe');
      if (!sair) sair = db.onChange(() => { if (pn.isConnected) draw(); });
      bookingActions(b);
    }));
    const ti = q('#cx-tips'), lin = f ? (f.linhas || []) : L, tipsV = () => Math.max(0, Math.round(num(ti.value) * 100) / 100);
    ti.oninput = () => { if (!f) poeTips(d, tipsV()); q('[data-cxtot]').textContent = eur(lin.reduce((t, x) => t + x.valor, 0) + tipsV()); };
    if (f) ti.onchange = async () => { f.tips = tipsV(); await db.put('caixas', f); if (onChange) onChange(); toast('Tips guardadas'); };
    const guardar = async () => { const R = recebidos(d); const a = (f && f.a) || rascDesde[d], z = (f && f.b) || rascAte[d]; await db.put('caixas', { id: cid(d), v: 2, data: d, em: new Date().toISOString(), linhas: R, total: R.reduce((t, x) => t + x.valor, 0), tips: tipsV(), ...(a ? { a } : {}), ...(z ? { b: z } : {}) }); poeTips(d, 0); delete rascDesde[d]; delete rascAte[d]; if (onChange) onChange(); };
    const fe = q('[data-cxfe]');
    if (fe) fe.onclick = async () => {
      const p = porFechar(d);
      if (p.length && !(await confirmBox('Faltam fechar estas marcações: ' + p.map(b => M.whoName(b) + ' (' + quando(b, d) + ')').join(', ') + '. Queres fechar a caixa mesmo assim?', 'Fechar mesmo assim'))) return;
      await guardar(); toast('Caixa fechada · ' + eur(tot + tipsV())); draw();
    };
    const up = q('[data-cxup]'); if (up) up.onclick = async () => { await guardar(); toast('Fecho atualizado'); draw(); };
    const rb = q('[data-cxreab]');
    if (rb) rb.onclick = async () => { if (!(await confirmBox('Reabrir a caixa de ' + dWeek(d) + '?', 'Reabrir'))) return; poeTips(d, f.tips || 0); if (f.a) rascDesde[d] = f.a; if (f.b) rascAte[d] = f.b; await db.del('caixas', cid(d)); if (onChange) onChange(); toast('Caixa reaberta'); draw(); };
  };
  draw();
  return pn;
}
