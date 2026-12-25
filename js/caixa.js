// Ações de uma marcação e caixa (receber pagamento)
import * as db from './db.js';
import * as M from './model.js';
import { h, icon, sheet, sheetHead, toast, eur, money, num, dLong, toHM, toMin, confirmBox, todayIso } from './util.js';
import { bookingForm, escolhaSerie, serieAbertas } from './marcacao.js';
import { go } from './app.js';
import * as SR from './series.js';
import { waNum } from './espera.js';
import { abreGastos, contaGasto, gastoTxt, temGasto } from './gastos.js';

export function bookingActions(b) {
  if (!b) return;
  const c = M.client(b.clientId);
  const canc = b.estado === 'cancelada' && !b.pago;
  const ds = M.isDesm(b);
  const st = b.pago ? 'Paga · ' + (b.pago.metodo || '') : ds ? 'Desmarcou' : M.ESTADOS[b.estado];
  const pn = sheet(sheetHead(M.whoName(b)) + `<div class="form">
    <div class="bk-sum"><span class="pill ${M.stCls(b)}">${h(st)}</span>
      <p><b>${h(dLong(b.data))} · ${b.inicio}–${toHM(M.bEnd(b))}</b></p>
      ${b.items.map((i, n) => `<div class="li"><span>${h(i.nome)}${M.pessoas(b).length > 1 ? `<small class="it-h">${h(M.nomeUm(M.pesItem(b, i)).split(' ')[0])}</small>` : ''}${b.items.some(x => x.desl != null) ? `<small class="it-h">${M.itemHoras(b.items)[n].map(m => toHM(toMin(b.inicio) + m)).join('–')}</small>` : ''}</span><span>${eur(b.pago ? (((b.pago.itens || [])[n] || {}).nome === i.nome ? b.pago.itens[n] : (b.pago.itens || []).find(x => x.nome === i.nome) || i).preco : i.preco)}</span></div>`).join('')}
      ${b.pago && b.pago.desconto ? `<div class="li"><span>Desconto</span><span>−${eur(b.pago.desconto)}</span></div>` : ''}
      <div class="li tot"><span>${b.pago ? 'Recebido' : 'Total'}</span><span>${eur(b.pago ? b.pago.total : M.bTotal(b))}</span></div>
      ${b.pago && b.pago.com && db.get('bookings', b.pago.com) ? `<p class="hint">Pago junto com ${h(M.whoName(db.get('bookings', b.pago.com)))}</p>` : ''}
      ${M.temFamSimples(b) ? `<p class="hint">${b.pago ? 'Pago por' : 'Paga'}: ${h(M.pagadores(b).map(M.nomeUm).join(' e '))}</p>` : ''}
      <p class="gs-tx" data-gst${temGasto(b) ? '' : ' hidden'}>${h(gastoTxt(b))}</p>
      ${M.notasUteis(b.notas) ? `<p class="note">${h(M.notasUteis(b.notas))}</p>` : ''}${c && c.obs ? `<p class="note">${h(c.obs)}</p>` : ''}</div>
    <div class="acts">
      ${canc ? '<button class="btn big" data-a="repor">Voltar a marcar</button>' : ''}
      ${!b.pago && !canc && b.estado !== 'falta' ? `<button class="btn primary big" data-a="caixa">Receber ${eur(M.bTotal(b))}</button>` : ''}
      ${b.estado === 'pre' ? '<button class="btn big" data-a="confirmar">Confirmar marcação</button>' : ''}
      <div class="grid2">
        <button class="btn" data-a="editar">Editar</button>
        <button class="btn" data-a="copiar">Copiar</button>
        ${c && c.tel ? `<a class="btn" href="tel:${h(c.tel.replace(/\s/g, ''))}">${icon('phone', 18)} Ligar</a>` : ''}
        ${c && c.tel ? `<a class="btn" data-nome="${h(M.whoUm(b).trim())}" href="https://wa.me/${waNum(c.tel)}" target="_blank" rel="noopener">${icon('chat', 18)} Mandar mensagem</a>` : ''}
        <button class="btn" data-a="cliente">Ver cliente</button>
        ${b.pago ? '<button class="btn" data-a="editpag">Editar pagamento</button><button class="btn" data-a="anular">Anular pagamento</button>' : canc ? '' : `<button class="btn" data-a="falta">${b.estado === 'falta' ? 'Tirar falta' : 'Faltou'}</button>`}
        ${b.pago || canc ? '' : '<button class="btn" data-a="desmarcou">Desmarcou</button>'}
        ${canc ? '' : '<button class="btn" data-a="calc">Calculadora de preços</button>'}
      </div>
      ${b.pago || canc ? '' : '<button class="btn danger-ghost" data-a="desmarcar">Desmarcar (tirar da agenda)</button>'}
      ${b.estado === 'falta' || ds ? `<button class="btn" data-a="ocultar">${b.oculta ? 'Mostrar na agenda' : 'Esconder da agenda'}</button>` : ''}
      <button class="link danger-link" data-a="apagar">${icon('trash', 16)} Apagar marcação</button></div></div>`);
  pn.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]'); if (!a) return;
    const k = a.dataset.a;
    if (k === 'caixa') { pn.close(); caixa(b); }
    else if (k === 'editpag') { pn.close(); caixa(b, null, true); }
    else if (k === 'confirmar') { b.estado = 'marcada'; await db.put('bookings', b); toast('Marcação confirmada'); pn.close(); }
    else if (k === 'editar') {
      pn.close();
      const outras = serieAbertas(b).filter(x => x.id !== b.id);
      if (!outras.length) return bookingForm({ edit: b });
      const r = await escolhaSerie('Editar marcação', 'Editar esta (' + dLong(b.data) + ')', 'Editar todas desta série (' + (outras.length + 1) + ')'); if (!r) return;
      bookingForm({ edit: b, serieTodas: r === 'todos' });
    }
    else if (k === 'copiar') { M.copiar('bk', b); pn.close(); toast('Copiada. Vai ao dia e toca em Colar'); go(location.hash.slice(2), true); }
    // registo de gastos desta marcação (a calculadora da cliente continua na ficha dela)
    else if (k === 'calc') abreGastos(b.id, () => { const g = pn.querySelector('[data-gst]'), x = db.get('bookings', b.id); if (g && x) { g.textContent = gastoTxt(x); g.hidden = !temGasto(x); } });
    else if (k === 'cliente') { pn.close(); go('cliente/' + b.clientId + (b.famId && b.famId !== M.FAM && M.famMember(M.client(b.clientId), b.famId) ? '/' + b.famId : '')); }
    else if (k === 'falta') {
      const est = b.estado, oc = b.oculta;
      b.estado = est === 'falta' ? 'marcada' : 'falta'; if (b.estado !== 'falta') delete b.oculta; await db.put('bookings', b); pn.close();
      toast(b.estado === 'falta' ? 'Falta registada' : 'Falta tirada', async () => { const x = db.get('bookings', b.id); if (!x || x.pago) return; x.estado = est; if (oc) x.oculta = oc; await db.put('bookings', x); toast('Anulado'); });
    }
    // falta escondida: sai da agenda (dia e semana) mas continua no histórico da cliente e nos relatórios
    else if (k === 'ocultar') { if (b.oculta) delete b.oculta; else b.oculta = true; await db.put('bookings', b); toast(b.oculta ? 'Escondida da agenda (continua no histórico da cliente)' : 'Volta a aparecer na agenda'); pn.close(); }
    else if (k === 'anular') { if (await confirmBox('Anular o pagamento de ' + eur(b.pago.total) + '?' + ((b.pago.junto || []).length ? ' As marcações pagas juntas também voltam a ficar por receber.' : ' A marcação volta a ficar por receber.'), 'Anular', true)) {
      for (const id of b.pago.junto || []) { const x = db.get('bookings', id); if (x && x.pago && x.pago.com === b.id) { x.pago = null; await db.put('bookings', x); } }
      b.pago = null; await db.put('bookings', b); toast('Pagamento anulado'); pn.close(); } }
    else if (k === 'repor') { b.estado = 'marcada'; delete b.desm; delete b.oculta; await db.put('bookings', b); toast('Marcação reposta'); pn.close(); }
    else if (k === 'apagar') {
      // apaga de vez (não fica como desmarcada); se estava paga, o valor sai dos relatórios
      if (!(await confirmBox('Apagar de vez a marcação de ' + M.whoName(b) + ' (' + dLong(b.data) + ' às ' + b.inicio + ')?' + (b.pago ? ' Estava paga: os ' + eur(b.pago.total) + ' saem dos relatórios.' : '') + ' Não dá para desfazer.', 'Apagar', true))) return;
      await db.del('bookings', b.id); toast('Marcação apagada'); pn.close();
    }
    else if (k === 'desmarcou') {
      b.estado = 'cancelada'; b.desm = true; delete b.oculta; await db.put('bookings', b);
      const serie = b.serie && M.bookings().filter(x => x.serie === b.serie && x.data > b.data && M.active(x) && !x.pago);
      pn.close(); toast('Registado: desmarcou');
      if (serie && serie.length && await confirmBox('Esta marcação repete-se. A cliente desmarcou também as ' + serie.length + ' seguintes?', 'Sim, todas', true)) {
        for (const x of serie) { x.estado = 'cancelada'; x.desm = true; await db.put('bookings', x); }
        await SR.parar(b.serie);
      }
    }
    else if (k === 'desmarcar') {
      const serie = b.serie && M.bookings().filter(x => x.serie === b.serie && x.data > b.data && M.active(x) && !x.pago);
      if (!(await confirmBox('Desmarcar ' + M.whoName(b) + ' (' + dLong(b.data) + ' às ' + b.inicio + ')?', 'Desmarcar', true))) return;
      b.estado = 'cancelada'; delete b.desm; await db.put('bookings', b);
      if (serie && serie.length && await confirmBox('Esta marcação repete-se. Desmarcar também as ' + serie.length + ' seguintes?', 'Desmarcar todas', true)) {
        for (const x of serie) { x.estado = 'cancelada'; await db.put('bookings', x); }
        await SR.parar(b.serie);
      }
      toast('Marcação desmarcada'); pn.close();
    }
  });
}

// Separar pagamento: escolher quem paga agora; os serviços dessa pessoa passam para uma marcação só dela quando recebes
function separarPag(b) {
  const P = M.pessoas(b);
  const pn = sheet(sheetHead('Separar pagamento') + `<div class="form"><p class="muted">Quem paga agora? O resto fica por receber.</p>
    ${P.map((p, n) => { const { dela } = M.separa(b, p); return `<button class="btn big sep-p" data-p="${n}"><span>${h(M.nomeUm(p))}<small>${h(M.bServ(dela))}</small></span><span>${eur(M.bTotal(dela))}</span></button>`; }).join('')}
    <button class="link" data-junto>Afinal pagam tudo junto</button></div>`);
  pn.querySelectorAll('[data-p]').forEach(x => (x.onclick = () => { const s = M.separa(b, P[+x.dataset.p]); pn.close(); caixa(s.dela, s.resto); }));
  pn.querySelector('[data-junto]').onclick = () => { pn.close(); caixa(b); };
}
const pvpDe = i => { const s = i.serviceId && M.service(i.serviceId), v = s && s.pvp; return !(+i.preco) && v != null && v !== '' ? (typeof v === 'number' ? money(v) : String(v)) : ''; };
const casa = id => { const c = M.client(id); return c ? M.cabeca(c).id : id; };
// marcações do mesmo agregado (a mesma cliente com familiares, ou fichas ligadas pela cabeça) no mesmo dia, ainda por receber
export const juntaveis = b => !b.clientId ? [] : M.bookings().filter(x => x.id !== b.id && x.data === b.data && !x.pago && M.active(x) && x.estado !== 'falta' && x.clientId && casa(x.clientId) === casa(b.clientId)).sort((x, y) => x.inicio.localeCompare(y.inicio));
// resto: pagamento separado — o que fica por receber das outras pessoas (só se grava ao receber)
// editar = corrigir um pagamento já feito (valores e método), sem o anular
export function caixa(b, resto, editar) {
  const ant = editar && b.pago ? b.pago : null; if (ant) resto = null;
  const so = !!resto || (!!b.separado && M.pessoas(b).length === 1); // esta pessoa paga só o seu
  const pi = ant && ant.itens && ant.itens.length ? ant.itens : null;
  const it = pi ? pi.map(i => ({ nome: i.nome, preco: +i.preco || 0 })) : b.items.map(i => ({ nome: i.nome, preco: +i.preco || 0 }));
  if (ant && !pi) it.forEach((i, k) => { if (k) i.preco = 0; else i.preco = (+ant.total || 0) + (+ant.desconto || 0); });
  // serviço sem valor escrito na marcação: o campo fica vazio com o PVP em sombreado
  const pvp = ant ? it.map(() => '') : b.items.map(i => { const s = i.serviceId && M.service(i.serviceId), v = s && s.pvp; return !(+i.preco) && v != null && v !== '' ? (typeof v === 'number' ? money(v) : String(v)) : ''; });
  const p = ant ? { metodo: ant.metodo || 'Dinheiro', desconto: +ant.desconto || 0 } : { metodo: 'Dinheiro', desconto: 0 };
  // outras marcações do mesmo agregado nesse dia, por receber (ex.: mãe e filha marcadas à parte): pagam-se juntas aqui
  const J = ant || resto ? [] : juntaveis(b).map(x => ({ b: x, on: true, it: x.items.map(i => ({ nome: i.nome, preco: +i.preco || 0 })), pvp: x.items.map(pvpDe) }));
  // sugestão do registo de gastos (só ao receber a marcação inteira)
  const cg = !ant && !so && temGasto(b) ? contaGasto(b) : null, sug = cg ? cg.sug : 0;
  const pn = sheet(sheetHead((ant ? 'Editar pagamento · ' : 'Caixa · ') + M.whoName(b)) + `<div class="form">
    ${ant && !M.METODOS.includes(p.metodo) ? `<p class="hint">Estava como «${h(p.metodo)}». Escolhe como foi pago.</p>` : ''}
    ${resto ? `<p class="hint">Pagamento separado: só <b>${h(M.nomeUm(M.pessoas(b)[0]))}</b>. Fica por receber: ${h(M.whoName(resto))}, ${eur(M.bTotal(resto))}.</p>`
      : M.temFamSimples(b) ? `<p class="hint">Paga: <b>${h((so ? M.pessoas(b) : M.pagadores(b)).map(M.nomeUm).join(' e '))}</b></p>` : ''}
    <div data-its></div>
    ${J.length ? `<div class="fld"><label>Pagar também (mesma família, neste dia)</label><div class="chips" data-jun>${J.map((x, j) => `<button class="chip on" data-j="${j}">${h(M.whoName(x.b))} · ${x.b.inicio}</button>`).join('')}</div></div><div data-jits></div>` : ''}
    ${sug ? '<div class="gs-cx"><span data-sgt></span><button class="btn sm primary" data-usar>Usar</button></div>' : ''}
    <div class="li in"><label for="cx-desc">Desconto</label><span><input id="cx-desc" inputmode="decimal" value="${money(p.desconto)}"> €</span></div>
    <div class="fld"><label>Pagamento</label><div class="chips" data-met>${M.METODOS.map(m => `<button class="chip${m === p.metodo ? ' on' : ''}" data-m="${m}">${m}</button>`).join('')}</div></div>
    <div class="li tot big"><span>Total</span><span data-tot></span></div>
    <button class="btn primary big" data-pay></button>
    ${!ant && !resto && M.pessoas(b).length > 1 ? '<button class="btn big" data-separar>Separar pagamento</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  if (q('[data-separar]')) q('[data-separar]').onclick = () => { pn.close(); separarPag(b); };
  const soma = L => L.reduce((t, i) => t + i.preco, 0);
  const extra = () => J.filter(x => x.on).reduce((t, x) => t + soma(x.it), 0);
  const tot = () => Math.max(0, soma(it) + extra() - p.desconto);
  const jits = () => { const e = q('[data-jits]'); if (e) e.innerHTML = J.map((x, j) => x.on ? x.it.map((i, k) => `<div class="li in"><label for="cx-j${j}-${k}">${h(i.nome)} <small class="muted">${h(M.whoName(x.b).split(' ')[0])}</small></label><span><input id="cx-j${j}-${k}" data-jx="${j}:${k}" inputmode="decimal" value="${x.pvp[k] && !i.preco ? '' : money(i.preco)}"${x.pvp[k] && !i.preco ? ` placeholder="${h(x.pvp[k])}"` : ''}> €</span></div>`).join('') : '').join(''); };
  if (J.length) {
    jits();
    q('[data-jun]').onclick = e => { const c = e.target.closest('[data-j]'); if (!c) return; const x = J[+c.dataset.j]; x.on = !x.on; c.classList.toggle('on', x.on); jits(); upd(); };
    q('[data-jits]').addEventListener('input', e => { const v = e.target.dataset.jx; if (!v) return; const [j, k] = v.split(':').map(Number); J[j].it[k].preco = num(e.target.value); upd(); });
  }
  const usa = q('[data-usar]');
  if (usa) usa.onclick = () => { // a diferença vai para o serviço mais demorado; os outros ficam como estão (se não couber, reparte-se por todos)
    let k = 0; b.items.forEach((i, n) => { if ((+i.dur || 0) > (+b.items[k].dur || 0)) k = n; });
    const r = v => Math.round(v * 100) / 100, outros = soma(it) - it[k].preco;
    if (sug - outros >= 0) it[k].preco = r(sug - outros); else { const t = soma(it); let falta = sug; it.forEach((i, n) => { i.preco = n === it.length - 1 ? r(falta) : r(i.preco * sug / t); falta -= i.preco; }); }
    p.desconto = 0; q('#cx-desc').value = money(0); it.forEach((i, n) => { q('#cx-' + n).value = money(i.preco); }); upd(); };
  const upd = () => { if (usa) { const ig = Math.abs(soma(it) - p.desconto - sug) < 0.005; usa.hidden = ig; q('[data-sgt]').textContent = `Sugestão pelos gastos: ${eur(sug)}${ig ? ' ✓' : ''}${cg.semSty ? ' (sem styling)' : ''}`; }
    q('[data-tot]').textContent = eur(tot()); q('[data-pay]').textContent = (ant ? 'Guardar · ' : 'Receber ') + eur(tot()); };
  q('[data-its]').innerHTML = it.map((i, k) => `<div class="li in"><label for="cx-${k}">${h(i.nome)}${M.pessoas(b).length > 1 ? ` <small class="muted">${h(M.nomeUm(M.pesItem(b, b.items[k])).split(' ')[0])}</small>` : ''}</label><span><input id="cx-${k}" data-k="${k}" inputmode="decimal" value="${pvp[k] ? '' : money(i.preco)}"${pvp[k] ? ` placeholder="${h(pvp[k])}"` : ''}> €</span></div>`).join('');
  q('[data-its]').addEventListener('input', e => { const k = e.target.dataset.k; if (k == null) return; it[+k].preco = num(e.target.value); upd(); });
  q('#cx-desc').addEventListener('input', e => { p.desconto = num(e.target.value); upd(); });
  q('[data-met]').onclick = e => { const m = e.target.closest('[data-m]'); if (!m) return; p.metodo = m.dataset.m; pn.querySelectorAll('[data-m]').forEach(x => x.classList.toggle('on', x === m)); };
  q('[data-pay]').onclick = async () => {
    const falta = [...pn.querySelectorAll('[data-k],[data-jx]')].find(x => !x.value.trim());
    if (falta) { toast('Escreve o valor de ' + (falta.dataset.k != null ? it[+falta.dataset.k].nome : (([j, k]) => J[j].it[k].nome)(falta.dataset.jx.split(':').map(Number)))); falta.focus(); return; }
    if (ant) {
      if (!M.METODOS.includes(p.metodo) && !(await confirmBox('Fica como «' + p.metodo + '»?', 'Fica assim'))) return;
      const n = Object.assign({}, ant, { metodo: p.metodo, itens: it, desconto: p.desconto, total: Math.round(tot() * 100) / 100 });
      b.pago = n; await db.put('bookings', b);
      toast('Pagamento corrigido · ' + eur(n.total) + ' · ' + p.metodo); pn.close(); return;
    }
    const em = new Date().toISOString(), Jon = J.filter(x => x.on), r2 = v => Math.round(v * 100) / 100;
    // cada marcação fica com o seu valor; juntas ficam ligadas por pago.com / pago.junto
    // o desconto fica na que abriste; se for maior do que os serviços dela, o resto desconta nas outras (a soma é sempre o total recebido)
    const desc = Jon.length ? Math.min(p.desconto, soma(it)) : p.desconto; let sobra = r2(p.desconto - desc);
    b.pago = { metodo: p.metodo, itens: it, desconto: r2(desc), total: r2(Math.max(0, soma(it) - desc)), em };
    if (so) b.pago.proprio = true;
    if (Jon.length) b.pago.junto = Jon.map(x => x.b.id);
    if (b.estado === 'pre' || b.estado === 'falta') b.estado = 'marcada';
    await db.put('bookings', b);
    for (const x of Jon) {
      const dx = r2(Math.min(sobra, soma(x.it))); sobra = r2(sobra - dx);
      x.b.pago = { metodo: p.metodo, itens: x.it, desconto: dx, total: r2(soma(x.it) - dx), em, com: b.id };
      if (x.b.estado === 'pre' || x.b.estado === 'falta') x.b.estado = 'marcada';
      await db.put('bookings', x.b);
    }
    if (resto) await db.put('bookings', resto);
    toast('Recebido ' + eur(tot()) + ' · ' + p.metodo + (Jon.length ? ' (' + (Jon.length + 1) + ' marcações)' : '')); pn.close();
    if (resto) caixa(resto); // segue para quem falta pagar
  };
  upd();
}
