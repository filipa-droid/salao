// Clientes: lista e ficha
import * as db from './db.js';
import * as M from './model.js';
import { h, icon, sheet, sheetHead, toast, eur, money, num, dShort, dRel, dWeek, todayIso, norm, confirmBox, durTxt } from './util.js';
import { bookingForm } from './marcacao.js';
import { bookingActions } from './caixa.js';
import { go, back } from './app.js';

let lastQ = '';
export function renderList(el) {
  el.innerHTML = `<header class="scr-hd"><div class="ttl"><h1>Clientes</h1><p class="sub" data-n></p></div><button class="btn primary" data-new>Nova cliente</button></header>
    <label class="search">${icon('search', 18)}<input type="search" placeholder="Procurar por nome ou telemóvel" value="${h(lastQ)}" data-q aria-label="Procurar cliente"></label>
    <div class="list" data-list></div>`;
  const draw = () => {
    const list = M.searchClients(lastQ);
    el.querySelector('[data-n]').textContent = M.clients().length + ' clientes';
    let L = '', html = '';
    if (!M.clients().length) html = `<div class="empty"><p>Ainda não tens clientes.</p><p>Toca em <b>Nova cliente</b> ou cria-as ao fazer uma marcação.</p></div>`;
    list.forEach(c => {
      const l = norm(c.nome).charAt(0).toUpperCase();
      if (l !== L && !lastQ) { L = l; html += `<div class="lhd">${h(l)}</div>`; }
      const nx = M.nextBooking(c.id), v = M.visits(c.id);
      html += `<button class="row" data-id="${c.id}"><span><b>${h(c.nome)}</b><small>${v ? v + (v === 1 ? ' visita' : ' visitas') : 'Primeira visita'} · ${nx ? 'Próxima: ' + dRel(nx.data) + ' às ' + nx.inicio : 'Sem marcação futura'}</small>${c.obs ? `<small class="obs">${h(c.obs)}</small>` : ''}</span>${icon('right', 18)}</button>`;
    });
    if (lastQ && !list.length) html = `<div class="empty"><p>Nenhuma cliente com «${h(lastQ)}».</p></div>`;
    el.querySelector('[data-list]').innerHTML = html;
  };
  el.querySelector('[data-q]').oninput = e => { lastQ = e.target.value; draw(); };
  el.querySelector('[data-list]').onclick = e => { const r = e.target.closest('[data-id]'); if (r) go('cliente/' + r.dataset.id); };
  el.querySelector('[data-new]').onclick = () => newClientForm();
  draw();
}

// Nova cliente: ficha completa em branco (dados, fórmula, família e preços), tudo guardado de uma vez
export function newClientForm({ nome = '', tel = '', onSave } = {}) {
  const servs = M.services();
  const famRow = () => `<div class="nc-row" data-famrow><div class="fld"><input data-fn placeholder="Nome (ex.: Leonor)" aria-label="Nome do familiar"></div><div class="fld"><input data-fo placeholder="Notas (opcional)" aria-label="Notas do familiar"></div><button class="icon-btn sm" data-rmrow aria-label="Tirar">${icon('x', 16)}</button></div>`;
  const prRow = () => `<div class="nc-row pr" data-prrow><div class="fld"><select data-ps aria-label="Serviço">${servs.map(s => `<option value="${s.id}">${h(s.nome)} · ${eur(s.preco)}</option>`).join('')}</select></div><div class="fld"><input data-pv inputmode="decimal" placeholder="Valor €" aria-label="Valor"></div><div class="fld"><input data-pd inputmode="numeric" placeholder="min" aria-label="Duração em minutos"></div><button class="icon-btn sm" data-rmrow aria-label="Tirar">${icon('x', 16)}</button></div>`;
  const pn = sheet(sheetHead('Nova cliente') + `<div class="form">
    <section class="card"><h3>Dados</h3>
      <div class="fld"><label for="n-nome">Nome</label><input id="n-nome" value="${h(nome)}" autocomplete="off" ${nome ? '' : 'autofocus'}></div>
      <div class="fld"><label for="n-tel">Telemóvel</label><input id="n-tel" type="tel" value="${h(tel)}" ${nome && !tel ? 'autofocus' : ''}></div>
      <div class="fld"><label for="n-disp">Disponibilidade</label><input id="n-disp" placeholder="Ex.: sábados de manhã"></div>
      <div class="fld"><label for="n-obs">Observações</label><textarea id="n-obs" rows="2" placeholder="Ex.: alérgica a amoníaco"></textarea></div></section>
    <section class="card"><h3>Fórmula</h3><textarea id="n-for" rows="2" placeholder="Ex.: Raiz 6.0 + 7.1 · 20 vol"></textarea></section>
    <section class="card"><div class="card-hd"><h3>Família</h3></div><p class="muted">Filhos, mãe, irmã… que marcas em nome desta cliente.</p><div data-fams></div><button class="link" data-addfam>+ Adicionar familiar</button></section>
    <section class="card"><div class="card-hd"><h3>Preços desta cliente</h3></div><p class="muted">Se paga outro valor ou demora mais num serviço, entra sozinho nas marcações.</p><div class="nc-row pr nc-lbl" data-prlbl hidden><small>Serviço</small><small>Valor (€)</small><small>Minutos</small><span></span></div><div data-prs></div>
      ${servs.length ? '<button class="link" data-addpr>+ Adicionar preço</button>' : '<p class="hint">Primeiro cria os serviços em Menu › Serviços.</p>'}</section>
    <button class="btn primary big" data-save>Guardar cliente</button></div>`);
  const q = s => pn.querySelector(s);
  pn.addEventListener('click', e => { const r = e.target.closest('[data-rmrow]'); if (r) r.parentElement.remove(); });
  q('[data-addfam]').onclick = () => { q('[data-fams]').insertAdjacentHTML('beforeend', famRow()); const l = pn.querySelectorAll('[data-fn]'); l[l.length - 1].focus(); };
  const ap = q('[data-addpr]');
  if (ap) ap.onclick = () => {
    q('[data-prs]').insertAdjacentHTML('beforeend', prRow()); q('[data-prlbl]').hidden = false;
    const r = pn.querySelectorAll('[data-prrow]'), row = r[r.length - 1], sel = row.querySelector('[data-ps]');
    const fill = () => { const s = M.service(sel.value); row.querySelector('[data-pv]').value = money(s.preco); row.querySelector('[data-pd]').value = s.dur; };
    sel.onchange = fill; fill(); row.querySelector('[data-pv]').select();
  };
  q('[data-save]').onclick = async () => {
    const n = q('#n-nome').value.trim().replace(/\s+/g, ' ');
    if (!n) { toast('Escreve o nome'); q('#n-nome').focus(); return; }
    const dup = M.clients().find(x => norm(x.nome) === norm(n));
    if (dup && !(await confirmBox('Já existe uma cliente chamada ' + dup.nome + '. Guardar mesmo assim?', 'Guardar'))) return;
    const f = q('#n-for').value.trim();
    const c = { nome: n, tel: q('#n-tel').value.trim(), disp: q('#n-disp').value.trim(), obs: q('#n-obs').value.trim(), formula: f, formulas: f ? [{ data: todayIso(), txt: f }] : [], familia: [], precos: {}, criada: todayIso() };
    pn.querySelectorAll('[data-famrow]').forEach(r => { const fn = r.querySelector('[data-fn]').value.trim(); if (fn) c.familia.push({ id: db.uid(), nome: fn, notas: r.querySelector('[data-fo]').value.trim() }); });
    pn.querySelectorAll('[data-prrow]').forEach(r => { c.precos[r.querySelector('[data-ps]').value] = { preco: num(r.querySelector('[data-pv]').value), dur: parseInt(r.querySelector('[data-pd]').value, 10) || 0 }; });
    const saved = await db.put('clients', c);
    toast('Cliente criada: ' + saved.nome); pn.close();
    if (onSave) onSave(saved); else go('cliente/' + saved.id);
  };
}

export function clientForm(edit) {
  const c = edit ? Object.assign({}, edit) : { nome: '', tel: '', disp: '', obs: '', familia: [] };
  const pn = sheet(sheetHead(edit ? 'Editar cliente' : 'Nova cliente') + `<div class="form">
    <div class="fld"><label for="c-nome">Nome</label><input id="c-nome" value="${h(c.nome)}" autocomplete="off" autofocus></div>
    <div class="fld"><label for="c-tel">Telemóvel</label><input id="c-tel" type="tel" value="${h(c.tel || '')}"></div>
    <div class="fld"><label for="c-disp">Disponibilidade</label><input id="c-disp" placeholder="Ex.: sábados de manhã" value="${h(c.disp || '')}"></div>
    <div class="fld"><label for="c-obs">Observações</label><textarea id="c-obs" rows="2" placeholder="Ex.: alérgica a amoníaco">${h(c.obs || '')}</textarea></div>
    <button class="btn primary big" data-save>Guardar cliente</button>${edit ? '<button class="btn danger-ghost" data-del>Apagar cliente</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  q('[data-save]').onclick = async () => {
    c.nome = q('#c-nome').value.trim().replace(/\s+/g, ' ');
    if (!c.nome) { toast('Escreve o nome'); q('#c-nome').focus(); return; }
    const dup = M.clients().find(x => x.id !== c.id && norm(x.nome) === norm(c.nome));
    if (dup && !(await confirmBox('Já existe uma cliente chamada ' + dup.nome + '. Guardar mesmo assim?', 'Guardar'))) return;
    Object.assign(c, { tel: q('#c-tel').value.trim(), disp: q('#c-disp').value.trim(), obs: q('#c-obs').value.trim() });
    if (!c.criada) c.criada = todayIso();
    const saved = await db.put('clients', c);
    toast(edit ? 'Cliente guardada' : 'Cliente criada'); pn.close();
    if (!edit) go('cliente/' + saved.id);
  };
  const dl = q('[data-del]');
  if (dl) dl.onclick = async () => {
    const n = M.clientBookings(c.id).length;
    if (!(await confirmBox(`Apagar ${c.nome}?` + (n ? ` As ${n} marcações dela também são apagadas, e o que recebeste delas sai dos relatórios.` : ''), 'Apagar', true))) return;
    for (const b of M.clientBookings(c.id)) await db.del('bookings', b.id);
    await db.del('clients', c.id); toast('Cliente apagada'); pn.close(); go('clientes', true);
  };
}

export function renderFicha(el, [id]) {
  const c = M.client(id);
  if (!c) { el.innerHTML = `<button class="back" data-back>‹ Voltar</button><div class="empty"><p>Esta cliente já não existe.</p></div>`; el.querySelector('[data-back]').onclick = back; return; }
  const hist = M.clientBookings(c.id), nx = M.nextBooking(c.id);
  const gasto = hist.reduce((t, b) => t + M.paidValue(b), 0), vis = M.visits(c.id);
  const precos = Object.keys(c.precos || {}).filter(k => M.service(k));
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>${h(c.nome)}</h1><p class="sub">${h(c.tel || 'Sem telemóvel')} · ${vis} ${vis === 1 ? 'visita' : 'visitas'}${gasto ? ' · ' + eur(gasto) + ' no total' : ''}</p></div>
      <div class="hd-btns">${c.tel ? `<a class="icon-btn bd" href="tel:${h(c.tel.replace(/\s/g, ''))}" aria-label="Ligar">${icon('phone', 20)}</a>` : ''}<button class="btn primary" data-book>Marcar</button></div></header>
    <div class="cards">
      ${nx ? `<button class="card next" data-bk="${nx.id}"><small>Próxima marcação</small><b>${h(dWeek(nx.data))} · ${nx.inicio}</b><span>${h(M.bServ(nx))}</span></button>` : ''}
      <section class="card"><div class="card-hd"><h3>Dados</h3><button class="link" data-edit>Editar</button></div>
        <div class="kv"><span>Disponibilidade</span><p>${h(c.disp || '—')}</p></div><div class="kv"><span>Observações</span><p>${h(c.obs || '—')}</p></div></section>
      <section class="card"><div class="card-hd"><h3>Fórmula</h3></div>
        <textarea data-for rows="2" placeholder="Ex.: Raiz 6.0 + 7.1 · 20 vol">${h(c.formula || '')}</textarea><button class="btn sm primary" data-savefor hidden>Guardar fórmula</button>
        ${(c.formulas || []).length ? `<div class="mini-hist">${c.formulas.slice(0, 6).map(f => `<div class="li sm"><span>${h(dShort(f.data))}</span><span>${h(f.txt)}</span></div>`).join('')}</div>` : ''}</section>
      <section class="card"><div class="card-hd"><h3>Família</h3><button class="link" data-addfam>+ Adicionar</button></div>
        ${(c.familia || []).length ? `<div class="chips">${c.familia.map(f => `<button class="chip" data-fam="${f.id}">${h(f.nome)}</button>`).join('')}</div>` : '<p class="muted">Filhos, mãe, irmã… que marcas em nome desta cliente.</p>'}</section>
      <section class="card"><div class="card-hd"><h3>Preços desta cliente</h3><button class="link" data-addpr>+ Adicionar</button></div>
        ${precos.length ? precos.map(k => { const s = M.service(k), p = c.precos[k]; return `<button class="li btnli" data-pr="${k}"><span>${h(s.nome)}<small>${durTxt(p.dur || s.dur)} · normal ${eur(s.preco)}</small></span><span><b>${eur(p.preco)}</b> ›</span></button>`; }).join('') : '<p class="muted">Se esta cliente paga outro valor ou demora mais num serviço, fica aqui e entra sozinho na marcação.</p>'}</section>
      <section class="card"><div class="card-hd"><h3>Histórico</h3></div>
        ${hist.length ? hist.slice(0, 40).map(b => `<button class="li btnli" data-bk="${b.id}"><span>${h(dShort(b.data))} · ${h(M.bServ(b))}${b.famId ? `<small>${h(M.whoName(b))}</small>` : ''}</span><span class="st-${b.pago ? 'paga' : b.estado}">${b.pago ? eur(b.pago.total) : b.estado === 'falta' ? 'Faltou' : b.estado === 'cancelada' ? 'Desmarcada' : b.data < todayIso() ? 'Por receber' : b.inicio}</span></button>`).join('') : '<p class="muted">Ainda sem marcações.</p>'}</section>
    </div>`;
  const q = s => el.querySelector(s);
  q('[data-back]').onclick = back;
  q('[data-book]').onclick = () => bookingForm({ clientId: c.id });
  q('[data-edit]').onclick = () => clientForm(c);
  el.querySelectorAll('[data-bk]').forEach(x => (x.onclick = () => bookingActions(db.get('bookings', x.dataset.bk))));
  const fo = q('[data-for]'), fs = q('[data-savefor]');
  fo.oninput = () => { fs.hidden = fo.value.trim() === (c.formula || ''); };
  fs.onclick = async () => {
    const t = fo.value.trim(); c.formula = t;
    if (t) { c.formulas = c.formulas || []; if (!c.formulas.length || c.formulas[0].txt !== t || c.formulas[0].data !== todayIso()) c.formulas.unshift({ data: todayIso(), txt: t }); }
    await db.put('clients', c); toast('Fórmula guardada');
  };
  q('[data-addfam]').onclick = () => famForm(c);
  el.querySelectorAll('[data-fam]').forEach(x => (x.onclick = () => famForm(c, c.familia.find(f => f.id === x.dataset.fam))));
  q('[data-addpr]').onclick = () => priceForm(c);
  el.querySelectorAll('[data-pr]').forEach(x => (x.onclick = () => priceForm(c, x.dataset.pr)));
}

function famForm(c, f) {
  const m = f ? Object.assign({}, f) : { id: db.uid(), nome: '', notas: '' };
  const pn = sheet(sheetHead(f ? m.nome : 'Adicionar familiar') + `<div class="form">
    <div class="fld"><label for="fm-n">Nome</label><input id="fm-n" value="${h(m.nome)}" autofocus></div>
    <div class="fld"><label for="fm-o">Notas</label><textarea id="fm-o" rows="2" placeholder="Ex.: cabelo comprido, sem franja">${h(m.notas || '')}</textarea></div>
    <p class="muted">Família de ${h(c.nome)}. Nas marcações escolhes para quem é.</p>
    <button class="btn primary big" data-save>Guardar</button>${f ? '<button class="btn danger-ghost" data-del>Tirar da família</button>' : ''}</div>`);
  pn.querySelector('[data-save]').onclick = async () => {
    m.nome = pn.querySelector('#fm-n').value.trim(); m.notas = pn.querySelector('#fm-o').value.trim();
    if (!m.nome) { toast('Escreve o nome'); return; }
    c.familia = (c.familia || []).filter(x => x.id !== m.id).concat(m);
    await db.put('clients', c); toast('Família guardada'); pn.close();
  };
  const d = pn.querySelector('[data-del]');
  if (d) d.onclick = async () => { c.familia = c.familia.filter(x => x.id !== m.id); await db.put('clients', c); toast('Tirado da família'); pn.close(); };
}

function priceForm(c, sid) {
  const opts = M.services();
  if (!opts.length) { toast('Primeiro cria os serviços no Menu › Serviços'); return; }
  const cur = sid ? c.precos[sid] : null, s0 = M.service(sid || opts[0].id);
  const pn = sheet(sheetHead('Preço desta cliente') + `<div class="form">
    <div class="fld"><label for="p-s">Serviço</label><select id="p-s" ${sid ? 'disabled' : ''}>${opts.map(s => `<option value="${s.id}"${s.id === s0.id ? ' selected' : ''}>${h(s.nome)} · ${eur(s.preco)}</option>`).join('')}</select></div>
    <div class="row2"><div class="fld"><label for="p-v">Valor (€)</label><input id="p-v" inputmode="decimal" value="${money(cur ? cur.preco : s0.preco)}"></div><div class="fld"><label for="p-d">Duração (min)</label><input id="p-d" inputmode="numeric" value="${cur && cur.dur ? cur.dur : s0.dur}"></div></div>
    <button class="btn primary big" data-save>Guardar</button>${sid ? '<button class="btn danger-ghost" data-del>Voltar ao preço normal</button>' : ''}</div>`);
  const q = x => pn.querySelector(x);
  q('#p-s').onchange = () => { const s = M.service(q('#p-s').value); q('#p-v').value = money(s.preco); q('#p-d').value = s.dur; };
  q('[data-save]').onclick = async () => {
    c.precos = c.precos || {}; c.precos[q('#p-s').value] = { preco: num(q('#p-v').value), dur: parseInt(q('#p-d').value, 10) || 0 };
    await db.put('clients', c); toast('Preço guardado'); pn.close();
  };
  const d = q('[data-del]');
  if (d) d.onclick = async () => { delete c.precos[sid]; await db.put('clients', c); toast('Preço normal'); pn.close(); };
}
