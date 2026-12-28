// Valores destinados a compras (fecho do mês): «Compra Pluricosmética, 290 €». Contam logo como despesa do mês e não mexem no stock.
// Quando chega a fatura, regista-se a compra com os produtos e os preços reais e escolhe-se de que valor sai (purchase.dest = id):
// entra no stock e desconta no saldo, sem voltar a contar como despesa. Só conta o que passar do valor destinado.
// Um valor destinado é um registo de `purchases` com reserva:true (um artigo fora do stock com o valor); fim:true = já não vai ser usado.
import * as db from './db.js';
import * as S from './stock.js';
import { h, eur, num, money, sheet, sheetHead, toast, confirmBox, todayIso, dShort, periodYM } from './util.js';

const r2 = v => Math.round((v || 0) * 100) / 100;
const ordem = (a, b) => a.data.localeCompare(b.data) || (a.criada || 0) - (b.criada || 0) || (a.id < b.id ? -1 : 1);
const reserva = id => { const r = id && db.get('purchases', id); return r && r.reserva ? r : null; };
// estado de um valor destinado: total, compras que saíram dele (v = valor real, cob = parte coberta) e o saldo. semId: ignora essa compra
export function conta(r, semId) {
  const total = S.pTotal(r); let saldo = total;
  const L = db.all('purchases').filter(c => c.dest === r.id && !c.reserva && c.id !== semId).sort(ordem).map(c => { const v = S.pTotal(c), cob = r2(Math.min(saldo, v)); saldo = r2(saldo - cob); return { c, v, cob }; });
  return { r, total, L, saldo };
}
// quanto uma compra conta como despesa: tudo, ou só o que passa do valor destinado de onde sai
export function pConta(c) {
  const r = reserva(c.dest); if (!r) return S.pTotal(c);
  const x = conta(r).L.find(y => y.c.id === c.id); return x ? r2(x.v - x.cob) : S.pTotal(c);
}
export const destinos = () => db.all('purchases').filter(c => c.reserva).sort((a, b) => S.mesComp(a).localeCompare(S.mesComp(b)) || ordem(a, b)).map(r => conta(r));
export const abertos = () => destinos().filter(x => x.saldo > 0 && !x.r.fim);
const mesTxt = r => periodYM(S.mesComp(r)).nome.toLowerCase();
const linha = (l, v) => `<div class="li sm"><span>${l}</span><span>${v}</span></div>`;

// 290 € · − 282 € · saldo 8 €
export const destHtml = (x, comMes) => `<button class="buy" data-c="${x.r.id}"><div class="li"><span><b>${h(S.pName(x.r))}</b>${comMes ? ` <small class="pill">${h(mesTxt(x.r))}</small>` : ''}</span><b>${eur(x.total)}</b></div>
  ${x.L.map(y => linha(`${h(dShort(y.c.data))} · ${h(S.pName(y.c))}`, '− ' + eur(y.v))).join('')}
  ${linha(x.r.fim ? 'Saldo (terminado)' : '<b>Saldo</b>', `<b>${eur(x.saldo)}</b>`)}${x.L.some(y => y.v > y.cob) ? linha('Passou do valor: conta como despesa', eur(r2(x.L.reduce((t, y) => t + y.v - y.cob, 0)))) : ''}</button>`;

// Criar ou mudar um valor destinado
export function destSheet(r0, ym) {
  const x = r0 && conta(r0), mes = r0 ? S.mesComp(r0) : ym, nm = periodYM(mes).nome.toLowerCase(), fechado = db.all('closings').some(c => c.ym === mes);
  const pn = sheet(sheetHead(r0 ? 'Valor destinado' : 'Destinar valor a uma compra') + `<div class="form">
    <p class="muted">${fechado ? `Contou como despesa em ${h(nm)}, que já está fechado: mudar o valor aqui não muda esse fecho.` : `Conta como despesa em ${h(nm)}. Não mexe no stock.`}</p>
    <div class="fld"><label for="ds-n">Nome</label><input id="ds-n" value="${h(r0 ? S.pName(r0) : '')}" placeholder="Ex.: Compra Pluricosmética" ${r0 ? '' : 'autofocus'}></div>
    <div class="fld"><label for="ds-v">Valor (€)</label><input id="ds-v" inputmode="decimal" value="${r0 ? money(x.total) : ''}" placeholder="Ex.: 290"></div>
    ${r0 ? `<div class="card">${x.L.map(y => `<button class="li btnli" data-c="${y.c.id}"><span><b>${h(S.pName(y.c))}</b><small>${h(dShort(y.c.data))}</small></span><span>− ${eur(y.v)} ›</span></button>`).join('') || '<p class="muted">Ainda nenhuma compra saiu deste valor.</p>'}<div class="li tot"><span>Saldo</span><span>${eur(x.saldo)}</span></div></div>
      ${x.saldo > 0 && !r0.fim ? '<button class="btn" data-comprar>Registar compra com fatura</button>' : ''}` : ''}
    <button class="btn primary big" data-save>Guardar</button>
    ${r0 && (r0.fim || x.saldo > 0) ? `<button class="btn" data-fim>${r0.fim ? 'Voltar a usar o saldo' : 'Já não vou usar o saldo'}</button>` : ''}
    ${r0 ? '<button class="btn danger-ghost" data-del>Apagar</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  let corre = false; const vez = fn => async () => { if (corre) return; corre = true; try { await fn(); } finally { corre = false; } };
  q('[data-save]').onclick = vez(async () => {
    const nome = q('#ds-n').value.trim(), v = r2(num(q('#ds-v').value));
    if (!nome) { toast('Escreve o nome'); q('#ds-n').focus(); return; }
    if (!(v > 0)) { toast('Escreve o valor'); q('#ds-v').focus(); return; }
    const o = Object.assign(r0 ? JSON.parse(JSON.stringify(db.get('purchases', r0.id) || r0)) : { reserva: true, criada: Date.now(), data: todayIso(), mes }, { desc: nome, items: [{ productId: null, nome, q: 1, preco: v }] });
    await db.put('purchases', o); toast(nome + ' · ' + eur(v)); pn.close();
  });
  pn.querySelectorAll('[data-c]').forEach(b => (b.onclick = () => { pn.close(); S.addSheet('compras', db.get('purchases', b.dataset.c)); }));
  if (q('[data-comprar]')) q('[data-comprar]').onclick = () => { pn.close(); S.addSheet('compras', null, { dest: r0.id }); };
  if (q('[data-fim]')) q('[data-fim]').onclick = vez(async () => { const o = JSON.parse(JSON.stringify(db.get('purchases', r0.id) || r0)); if (o.fim) delete o.fim; else o.fim = true; await db.put('purchases', o); toast(o.fim ? 'Saldo terminado' : 'Saldo outra vez disponível'); pn.close(); });
  if (q('[data-del]')) q('[data-del]').onclick = vez(async () => {
    if (!(await confirmBox(`Apagar «${S.pName(r0)}»?${x.L.length ? ' As compras que saíram deste valor ficam, e passam a contar por inteiro como despesa.' : ''}${fechado ? ' O fecho de ' + nm + ' não muda.' : ''}`, 'Apagar', true))) return;
    await db.del('purchases', r0.id); toast('Apagado'); pn.close();
  });
}
