// Fecho de caixa do dia: lista do que recebeste (nome · valor), soma do dia e aviso das marcações por fechar.
// Os fechos ficam na tabela «caixas» (id = 'cx-AAAA-MM-DD').
import * as db from './db.js';
import * as M from './model.js';
import { h, sheet, sheetHead, toast, eur, dWeek, confirmBox } from './util.js';

const cid = d => 'cx-' + d;
export const fechada = d => db.get('caixas', cid(d));

function recebidos(d) {
  return M.dayBookings(d).filter(b => b.pago).sort((a, b) => a.inicio.localeCompare(b.inicio))
    .map(b => ({ id: b.id, nome: M.whoName(b), hora: b.inicio, valor: M.paidValue(b), metodo: b.pago.metodo || 'Dinheiro' }));
}
export const porFechar = d => M.dayBookings(d).filter(b => !b.pago && b.estado !== 'falta' && b.estado !== 'cancelada').sort((a, b) => a.inicio.localeCompare(b.inicio));

function relatorio(L) {
  const tot = L.reduce((t, x) => t + x.valor, 0), met = {};
  L.forEach(x => { met[x.metodo] = (met[x.metodo] || 0) + x.valor; });
  return `<div class="card cx-rel">${L.length ? L.map(x => `<div class="li"><span>${h(x.nome)}<small>${h(x.hora)} · ${h(x.metodo)}</small></span><span>${eur(x.valor)}</span></div>`).join('') : '<p class="muted">Nenhum pagamento recebido neste dia.</p>'}
    <div class="li tot"><span>Total do dia</span><span>${eur(tot)}</span></div>
    ${Object.keys(met).length > 1 ? Object.entries(met).map(([k, v]) => `<div class="li cx-met"><span>${h(k)}</span><span>${eur(v)}</span></div>`).join('') : ''}</div>`;
}

export function caixaSheet(d, onChange) {
  const pn = sheet(sheetHead('Caixa') + '<div class="form" data-cx></div>');
  const box = pn.querySelector('[data-cx]');
  const draw = () => {
    const f = fechada(d), L = recebidos(d), pend = porFechar(d);
    const tot = L.reduce((t, x) => t + x.valor, 0);
    let html = `<label class="cx-dia date-pick"><b>${h(dWeek(d))} ▾</b><input type="date" data-cxd value="${d}" aria-label="Escolher dia"></label>`;
    if (f) {
      const mud = Math.abs(f.total - tot) > 0.005 || f.linhas.length !== L.length;
      html += `<p class="cx-ok">Caixa fechada às ${h(new Date(f.em).toTimeString().slice(0, 5))}</p>${relatorio(f.linhas)}
        ${mud ? `<p class="warn">Os pagamentos deste dia mudaram depois do fecho (agora: ${eur(tot)}).</p><button class="btn" data-cxup>Atualizar fecho</button>` : ''}
        <button class="btn danger-ghost" data-cxreab>Reabrir caixa</button>`;
    } else {
      html += `<h3 class="cx-h">Recebido até agora</h3>${relatorio(L)}
        ${pend.length ? `<p class="hint">Por fechar: ${pend.map(b => h(M.whoName(b)) + ' (' + b.inicio + ')').join(', ')}</p>` : ''}
        <button class="btn primary big" data-cxfe>Fechar caixa</button>`;
    }
    box.innerHTML = html;
    const q = s => box.querySelector(s);
    q('[data-cxd]').onchange = e => { if (e.target.value) { d = e.target.value; draw(); } };
    const guardar = async () => { await db.put('caixas', { id: cid(d), data: d, em: new Date().toISOString(), linhas: recebidos(d), total: recebidos(d).reduce((t, x) => t + x.valor, 0) }); if (onChange) onChange(); };
    const fe = q('[data-cxfe]');
    if (fe) fe.onclick = async () => {
      const p = porFechar(d);
      if (p.length && !(await confirmBox('Faltam fechar estas marcações: ' + p.map(b => M.whoName(b) + ' (' + b.inicio + ')').join(', ') + '. Queres fechar a caixa mesmo assim?', 'Fechar mesmo assim'))) return;
      await guardar(); toast('Caixa fechada · ' + eur(tot)); draw();
    };
    const up = q('[data-cxup]'); if (up) up.onclick = async () => { await guardar(); toast('Fecho atualizado'); draw(); };
    const rb = q('[data-cxreab]');
    if (rb) rb.onclick = async () => { if (!(await confirmBox('Reabrir a caixa de ' + dWeek(d) + '?', 'Reabrir'))) return; await db.del('caixas', cid(d)); if (onChange) onChange(); toast('Caixa reaberta'); draw(); };
  };
  draw();
  return pn;
}
