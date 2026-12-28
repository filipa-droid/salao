// PDF de um mês fechado, com tudo o que está no fecho. Sem nomes de clientes.
import * as db from './db.js';
import * as M from './model.js';
import * as S from './stock.js';
import { buildFecho, tots } from './contab.js';
import { diasDe } from './fecho.js';
import { conta, pConta, destinos } from './destinos.js';
import { calcula, oQue, soma } from './depositos.js';
import { go } from './app.js';
import { novoPdf } from './pdf.js';
import { eur, sheet, sheetHead, toast, h, download, dLong, dShort, dWeek, periodYM, iso } from './util.js';

const r2 = v => Math.round((v || 0) * 100) / 100, qt = q => String(r2(q)).replace('.', ',');
export function fechoPdf(F) {
  const t = tots(F), p = periodYM(F.ym), D = buildFecho(p, { a: F.a, b: F.b }), st = M.stats(F.a, F.b), fat = r2(st.fat), nome = `Fecho de ${F.nome.toLowerCase()} ${F.y}`;
  const d = novoPdf(`${db.settings().nome} · ${nome}`);
  d.titulo(nome, [`${dLong(F.a)} a ${dLong(F.b)}`, F.fechadoEm ? 'Fechado a ' + dLong(iso(new Date(F.fechadoEm))) : '']. filter(Boolean));

  d.seccao('Resumo');
  d.linha('Faturação', eur(F.fat), { neg: true });
  d.linha('Dias trabalhados', String(F.dias)); d.linha('Faturação por dia', eur(t.dia));
  F.sec.forEach(s => d.linha(s.t, '− ' + eur(s.v)));
  d.linha('Total de despesas', '− ' + eur(t.desp), { neg: true, traco: true });
  d.linha('Lucro', eur(t.luc), { neg: true, tam: 12 });
  d.linha('Ordenado', '− ' + eur(F.ord || 0)); d.linha('Poupança', eur(t.pou), { neg: true, sub: 'Lucro menos ordenado', traco: true });
  if (F.nota) { d.seccao('Nota do mês'); d.texto(F.nota); }

  d.seccao('Faturação', eur(F.fat));
  if (F.fatEd) d.texto(`Valor alterado à mão no fecho. Pelos Relatórios: ${eur(fat)}.`, 'm', 9);
  else if (Math.abs(fat - F.fat) > 0.005) d.texto(`Houve alterações depois do fecho: os pagamentos somam agora ${eur(fat)}.`, 'm', 9);
  Object.entries(st.metodos).sort((a, b) => b[1] - a[1]).forEach(([m, v]) => d.linha(m, eur(v)));
  const dias = diasDe({}, st).filter(x => x.v || x.n);
  if (dias.length) { d.seccao('Faturação por dia de trabalho'); dias.forEach(x => d.linha([dWeek(x.data), x.n + (x.n === 1 ? ' pagamento' : ' pagamentos'), x.tips ? eur(x.tips) + ' de tips' : ''].filter(Boolean).join(' · '), eur(x.v))); }

  F.sec.forEach(s => { d.seccao(s.t, eur(s.v)); if (!s.it.length) d.texto('Nada neste mês.', 'm'); s.it.forEach(x => d.linha(x[0], eur(x[1]), { sub: x[2] })); });

  const res = D.comp.filter(c => c.reserva).map(c => conta(c)), ant = destinos().filter(x => S.mesComp(x.r) < F.ym && x.saldo > 0 && !x.r.fim), comp = D.comp.filter(c => !c.reserva).sort((a, b) => a.data.localeCompare(b.data));
  if (res.length || ant.length) {
    d.seccao('Valores destinados a compras', eur(res.reduce((a, x) => a + x.total, 0)));
    res.forEach((x, i) => { d.linha(S.pName(x.r), eur(x.total), { neg: true, traco: i > 0 }); x.L.forEach(y => d.linha(`${dShort(y.c.data)} · ${S.pName(y.c)}`, '− ' + eur(y.v), { rec: 12 }));
      const passa = r2(x.L.reduce((a, y) => a + y.v - y.cob, 0)); d.linha(x.r.fim ? 'Saldo (terminado)' : 'Saldo', eur(x.saldo), { rec: 12, sub: passa ? `Passou ${eur(passa)} do valor destinado` : '' }); });
    if (ant.length) { d.linha('Saldos de meses anteriores', '', { neg: true, traco: true }); ant.forEach(x => d.linha(S.pName(x.r), eur(x.saldo), { rec: 12, sub: `${periodYM(S.mesComp(x.r)).nome} · destinado ${eur(x.total)}` })); }
  }
  if (comp.length) {
    d.seccao('Compras registadas', eur(comp.reduce((a, c) => a + S.pTotal(c), 0)));
    comp.forEach((c, i) => { const v = pConta(c); d.linha(`${dShort(c.data)} · ${S.pName(c)}`, eur(S.pTotal(c)), { neg: true, traco: i > 0, sub: v < S.pTotal(c) ? 'Sai do valor destinado' + (v ? `; ${eur(v)} contam como despesa` : '') : '' });
      (c.items || []).forEach(x => d.linha(`${x.nome} · ${qt(x.q)} × ${eur(x.preco)}`, eur((+x.q || 0) * (+x.preco || 0)), { rec: 12, tam: 9 })); });
  }
  if (F.dep) {
    const x = calcula(F), U = x.C.filter(c => c.s.length || c.e.length);
    if (U.length) { d.seccao('Depósitos'); U.forEach((c, i) => { d.linha(c.c.nome, oQue(c), { neg: true, traco: i > 0 }); c.s.forEach(y => d.linha(y.nome, eur(y.v), { rec: 12, tam: 9 })); c.e.forEach(y => d.linha('Já recebido em ' + y.m, '− ' + eur(y.v), { rec: 12, tam: 9 })); });
      const t = soma(x); d.linha('Total distribuído', eur(t.t), { neg: true, traco: true }); d.linha('Recebido', eur(t.rec)); d.linha('Diferença', (t.dif < 0 ? '− ' : t.dif > 0 ? '+ ' : '') + eur(Math.abs(t.dif)));
      if (x.semS.length) d.linha('Sem conta escolhida', eur(x.semS.reduce((a, y) => a + y.v, 0)), { traco: true }); }
  }
  const inf = (F.sec.find(s => s.k === 'var') || {}).info;
  d.seccao('Consumos de produtos', eur(D.consV)); d.texto('Só informativo: não soma às despesas.' + (inf && Math.abs(inf[1] - D.consV) > 0.005 ? ` Ao fechar eram ${eur(inf[1])}.` : ''), 'm', 9);
  Object.entries(S.gruposConsumo(D.cons)).sort((a, b) => b[1].v - a[1].v).forEach(([c, g]) => { d.linha(c, eur(g.v), { neg: true, traco: true }); Object.entries(g.it).forEach(([n, x]) => d.linha(`${n} · ${qt(x.q)} un.`, eur(x.v), { rec: 12, tam: 9 })); });
  d.espaco(8); d.texto(`O resumo e as despesas são os do fecho. Os detalhes de dias, compras e consumos são os da app a ${dLong(iso(new Date()))}.`, 'm', 8.5);
  return { nome: `fecho-${F.ym}.pdf`, texto: d.fim(nome) };
}
// app nativa: no Mac abre «Guardar em», no iPhone a folha de partilha (Guardar em Ficheiros, imprimir, enviar); no browser descarrega
export async function descarregaPdf(F) {
  let x; try { x = fechoPdf(F); } catch (e) { console.error(e); toast('Não foi possível criar o PDF'); return; }
  const nat = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.share, file = new File([x.texto], x.nome, { type: 'application/pdf' });
  if ((nat || matchMedia('(pointer: coarse)').matches) && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Fecho do mês' }); toast('PDF guardado'); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  download(x.nome, x.texto, 'application/pdf'); toast('PDF descarregado: ' + x.nome);
}
// a seguir a fechar o mês
export function fechadoSheet(F) {
  const t = tots(F), pn = sheet(sheetHead(F.nome + ' está fechado') + `<div class="form"><div class="card"><div class="li"><span>Faturação</span><span>${eur(F.fat)}</span></div><div class="li"><span>Despesas</span><span>− ${eur(t.desp)}</span></div><div class="li tot big"><span>Lucro</span><span>${eur(t.luc)}</span></div></div>
    <button class="btn primary big" data-dep>Seguinte: depósitos</button><p class="hint">Quanto pôr em cada conta e quanto deixar em cash.</p>
    <button class="btn" data-pdf>Descarregar PDF do fecho</button><p class="hint">Encontras os dois depois, ao abrir ${h(F.nome.toLowerCase())} em Contabilidade.</p></div>`, { livre: true });
  pn.querySelector('[data-pdf]').onclick = () => descarregaPdf(db.get('closings', F.id) || F);
  pn.querySelector('[data-dep]').onclick = () => { pn.close(); go('depositos/' + F.ym); };
}
