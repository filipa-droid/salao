// Clientes: lista e ficha
import * as db from './db.js';
import * as M from './model.js';
import { h, icon, sheet, sheetHead, toast, eur, money, num, dShort, dRel, dWeek, todayIso, norm, confirmBox, durTxt, enhanceDates, iso } from './util.js';
import { bookingForm } from './marcacao.js';
import { bookingActions } from './caixa.js';
import { go, back } from './app.js';

let lastQ = '', vista = 'ativas';
// Nº de cliente: tem de ser um número inteiro e não pode estar a ser usado por outra pessoa (cliente ou familiar)
function quemTem(n, skip) {
  for (const c of M.clients()) { if (c.id !== skip && +c.num === n) return c.nome; for (const f of c.familia || []) if (f.id !== skip && +f.num === n) return f.nome + ' (família de ' + c.nome + ')'; }
  return null;
}
function lerNum(inp, skip, outros) {
  const v = String(inp.value).trim();
  if (!/^\d{1,6}$/.test(v) || +v < 1) { toast('Escreve o nº de cliente'); inp.focus(); return null; }
  const n = +v, dono = quemTem(n, skip) || (outros && outros[n]);
  if (dono) { toast('O nº ' + n + ' já é de ' + dono); inp.focus(); inp.select(); return null; }
  return n;
}
const numFld = (id, v) => `<div class="fld num-fld"><label for="${id}">Nº de cliente</label><input id="${id}" inputmode="numeric" value="${h(v)}" autocomplete="off"></div>`;
export function renderList(el) {
  el.innerHTML = `<header class="scr-hd"><div class="ttl"><h1>Clientes</h1><p class="sub" data-n></p></div><button class="btn primary" data-new>Nova cliente</button></header>
    <label class="search">${icon('search', 18)}<input type="search" placeholder="Procurar por nome, telemóvel ou nº" value="${h(lastQ)}" data-q aria-label="Procurar cliente"></label>
    <div class="seg cl-seg" data-vista><button data-v="ativas">Ativas</button><button data-v="inativas">Inativas</button><button data-v="prov" hidden>Provisórias</button></div>
    <p class="muted cl-info" data-info hidden>Clientes sem marcações há mais de ${M.MESES_INATIVA} meses. Voltam a ativas sozinhas quando lhes fazes uma marcação.</p>
    <div class="list" data-list></div>`;
  const draw = () => {
    const ult = M.ultimasMarcacoes(), corte = M.corteInativa();
    // as fichas provisórias (vindas da Zappy) ficam à parte até carregares em «Guardar ficha»
    const prov = new Set(M.clients().filter(c => c.provisoria).map(c => c.id));
    const ina = new Set(M.clients().filter(c => !c.provisoria && M.inativa(c, ult, corte)).map(c => c.id));
    const nI = ina.size, nP = prov.size, nA = M.clients().length - nI - nP;
    if (!nP && vista === 'prov') vista = 'ativas';
    el.querySelector('[data-v=ativas]').textContent = 'Ativas · ' + nA; el.querySelector('[data-v=inativas]').textContent = 'Inativas · ' + nI;
    const bp = el.querySelector('[data-v=prov]'); bp.hidden = !nP; bp.textContent = 'Provisórias · ' + nP;
    const grupo = c => (prov.has(c.id) ? 'prov' : ina.has(c.id) ? 'inativas' : 'ativas');
    el.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === vista && !lastQ));
    // a procurar, aparecem todas (as inativas com etiqueta); sem procura, só as da vista escolhida
    const list = M.searchClients(lastQ).filter(c => lastQ || grupo(c) === vista);
    el.querySelector('[data-n]').textContent = M.clients().length + ' clientes';
    let L = '', html = '';
    const inf = el.querySelector('[data-info]'); inf.hidden = lastQ || vista === 'ativas';
    inf.textContent = vista === 'prov' ? 'Fichas vindas da Zappy. Abre cada uma, passa os dados e o histórico para a ficha e toca em Guardar ficha: passa para a lista normal.' : 'Clientes sem marcações há mais de ' + M.MESES_INATIVA + ' meses. Voltam a ativas sozinhas quando lhes fazes uma marcação.';
    if (!lastQ && vista !== 'ativas' && !list.length) html = '<div class="empty"><p>Nenhuma cliente inativa.</p></div>';
    if (!M.clients().length) html = `<div class="empty"><p>Ainda não tens clientes.</p><p>Toca em <b>Nova cliente</b> ou cria-as ao fazer uma marcação.</p></div>`;
    list.forEach(c => {
      const l = norm(c.nome).charAt(0).toUpperCase();
      if (l !== L && !lastQ) { L = l; html += `<div class="lhd">${h(l)}</div>`; }
      const nx = M.nextBooking(c.id), v = M.visits(c.id), off = ina.has(c.id) && !prov.has(c.id);
      html += `<button class="row" data-id="${c.id}"><span><b>${h(c.nome)}${c.num ? ` <i class="cnum">nº ${c.num}</i>` : ''}${off && lastQ ? ' <i class="cnum ina">inativa</i>' : ''}${c.provisoria ? ' <i class="cnum prv">provisória</i>' : ''}</b><small>${off ? (ult[c.id] ? 'Última marcação: ' + h(dShort(ult[c.id])) : 'Nunca marcou') + (v ? ' · ' + v + (v === 1 ? ' visita' : ' visitas') : '') : (v ? v + (v === 1 ? ' visita' : ' visitas') : 'Primeira visita') + ' · ' + (nx ? 'Próxima: ' + dRel(nx.data) + ' às ' + nx.inicio : 'Sem marcação futura')}</small>${c.obs ? `<small class="obs">${h(c.obs)}</small>` : ''}</span>${icon('right', 18)}</button>`;
    });
    if (lastQ && !list.length) html = `<div class="empty"><p>Nenhuma cliente com «${h(lastQ)}».</p></div>`;
    el.querySelector('[data-list]').innerHTML = html;
  };
  el.querySelector('[data-q]').oninput = e => { lastQ = e.target.value; draw(); };
  el.querySelector('[data-vista]').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; vista = b.dataset.v; if (lastQ) { lastQ = ''; el.querySelector('[data-q]').value = ''; } draw(); };
  el.querySelector('[data-list]').onclick = e => { const r = e.target.closest('[data-id]'); if (r) go('cliente/' + r.dataset.id); };
  el.querySelector('[data-new]').onclick = () => newClientForm();
  draw();
}

// Nova cliente: ficha completa em branco (dados, fórmula, família e preços), tudo guardado de uma vez
export function newClientForm({ nome = '', tel = '', onSave } = {}) {
  const servs = M.services();
  const famRow = n => `<div class="nc-row fam" data-famrow><div class="fld"><input data-fk inputmode="numeric" value="${n}" aria-label="Nº de cliente do familiar" title="Nº de cliente"></div><div class="fld"><input data-fn placeholder="Nome (ex.: Leonor)" aria-label="Nome do familiar"></div><div class="fld"><input data-fo placeholder="Notas (opcional)" aria-label="Notas do familiar"></div><button class="icon-btn sm" data-rmrow aria-label="Tirar">${icon('x', 16)}</button></div>`;
  const prRow = () => `<div class="nc-row pr" data-prrow><div class="fld"><select data-ps aria-label="Serviço">${servs.map(s => `<option value="${s.id}">${h(s.nome)} · ${eur(s.preco)}</option>`).join('')}</select></div><div class="fld"><input data-pv inputmode="decimal" placeholder="Valor €" aria-label="Valor"></div><div class="fld"><input data-pd inputmode="numeric" placeholder="min" aria-label="Duração em minutos"></div><button class="icon-btn sm" data-rmrow aria-label="Tirar">${icon('x', 16)}</button></div>`;
  const pn = sheet(sheetHead('Nova cliente') + `<div class="form">
    <section class="card"><h3>Dados</h3>
      ${numFld('n-num', db.nextNum())}
      <div class="fld"><label for="n-nome">Nome</label><input id="n-nome" value="${h(nome)}" autocomplete="off" ${nome ? '' : 'autofocus'}></div>
      <div class="fld"><label for="n-tel">Telemóvel</label><input id="n-tel" type="tel" value="${h(tel)}" ${nome && !tel ? 'autofocus' : ''}></div>
      <div class="fld"><label for="n-disp">Disponibilidade</label><input id="n-disp" placeholder="Ex.: sábados de manhã"></div>
</section>
    <section class="card"><h3>Fórmula</h3><textarea id="n-for" rows="2" placeholder="Ex.: Raiz 6.0 + 7.1 · 20 vol"></textarea>
      <h3 class="sub-h">Observações</h3><textarea id="n-obs" rows="3" placeholder="Ex.: alérgica a amoníaco, cabelo fino…"></textarea></section>
    <section class="card"><div class="card-hd"><h3>Família</h3></div><p class="muted">Filhos, mãe, irmã… que marcas em nome desta cliente.</p><div class="nc-row fam nc-lbl" data-famlbl hidden><small>Nº</small><small>Nome</small><small>Notas</small><span></span></div><div data-fams></div><button class="link" data-addfam>+ Adicionar familiar</button></section>
    <section class="card"><div class="card-hd"><h3>Preços desta cliente</h3></div><p class="muted">Se paga outro valor ou demora mais num serviço, entra sozinho nas marcações.</p><div class="nc-row pr nc-lbl" data-prlbl hidden><small>Serviço</small><small>Valor (€)</small><small>Minutos</small><span></span></div><div data-prs></div>
      ${servs.length ? '<button class="link" data-addpr>+ Adicionar preço</button>' : '<p class="hint">Primeiro cria os serviços em Menu › Serviços.</p>'}</section>
    <button class="btn primary big" data-save>Guardar cliente</button></div>`);
  const q = s => pn.querySelector(s);
  pn.addEventListener('click', e => { const r = e.target.closest('[data-rmrow]'); if (r) r.parentElement.remove(); });
  const usados = () => [q('#n-num').value].concat([...pn.querySelectorAll('[data-fk]')].map(x => x.value)).filter(x => /^\d+$/.test(String(x).trim()));
  q('[data-addfam]').onclick = () => { q('[data-fams]').insertAdjacentHTML('beforeend', famRow(db.nextNum(usados()))); q('[data-famlbl]').hidden = false; const l = pn.querySelectorAll('[data-fn]'); l[l.length - 1].focus(); };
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
    const cn = lerNum(q('#n-num')); if (cn == null) return;
    const outros = { [cn]: n }, fam = [];
    for (const r of pn.querySelectorAll('[data-famrow]')) {
      const fn = r.querySelector('[data-fn]').value.trim(); if (!fn) continue;
      const fk = lerNum(r.querySelector('[data-fk]'), null, outros); if (fk == null) return;
      outros[fk] = fn; fam.push({ id: db.uid(), num: fk, nome: fn, notas: r.querySelector('[data-fo]').value.trim() });
    }
    const dup = M.clients().find(x => norm(x.nome) === norm(n));
    if (dup && !(await confirmBox('Já existe uma cliente chamada ' + dup.nome + '. Guardar mesmo assim?', 'Guardar'))) return;
    const f = q('#n-for').value.trim();
    const c = { num: cn, nome: n, tel: q('#n-tel').value.trim(), disp: q('#n-disp').value.trim(), obs: q('#n-obs').value.trim(), formula: f, formulas: f ? [{ data: todayIso(), txt: f }] : [], familia: fam, precos: {}, criada: todayIso() };
    pn.querySelectorAll('[data-prrow]').forEach(r => { c.precos[r.querySelector('[data-ps]').value] = { preco: num(r.querySelector('[data-pv]').value), dur: parseInt(r.querySelector('[data-pd]').value, 10) || 0 }; });
    const saved = await db.put('clients', c);
    toast('Cliente criada: ' + saved.nome); pn.close();
    if (onSave) onSave(saved); else go('cliente/' + saved.id);
  };
}

export function clientForm(edit) {
  const c = edit ? Object.assign({}, edit) : { nome: '', tel: '', disp: '', obs: '', familia: [] };
  const pn = sheet(sheetHead(edit ? 'Editar cliente' : 'Nova cliente') + `<div class="form">
    ${numFld('c-num', c.num || db.nextNum())}
    <div class="fld"><label for="c-nome">Nome</label><input id="c-nome" value="${h(c.nome)}" autocomplete="off" autofocus></div>
    <div class="fld"><label for="c-tel">Telemóvel</label><input id="c-tel" type="tel" value="${h(c.tel || '')}"></div>
    <div class="fld"><label for="c-disp">Disponibilidade</label><input id="c-disp" placeholder="Ex.: sábados de manhã" value="${h(c.disp || '')}"></div>
    <button class="btn primary big" data-save>Guardar cliente</button>${edit ? '<button class="btn danger-ghost" data-del>Apagar cliente</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  q('[data-save]').onclick = async () => {
    c.nome = q('#c-nome').value.trim().replace(/\s+/g, ' ');
    if (!c.nome) { toast('Escreve o nome'); q('#c-nome').focus(); return; }
    const cn = lerNum(q('#c-num'), c.id); if (cn == null) return; c.num = cn;
    const dup = M.clients().find(x => x.id !== c.id && norm(x.nome) === norm(c.nome));
    if (dup && !(await confirmBox('Já existe uma cliente chamada ' + dup.nome + '. Guardar mesmo assim?', 'Guardar'))) return;
    Object.assign(c, { tel: q('#c-tel').value.trim(), disp: q('#c-disp').value.trim() });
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
    <header class="scr-hd"><div class="ttl"><h1>${h(c.nome)}</h1><p class="sub">${c.provisoria ? '<i class="cnum prv">Provisória</i> ' : ''}${!c.provisoria && M.inativa(c) ? '<i class="cnum ina">Inativa</i> ' : ''}${c.num ? 'Nº ' + c.num + ' · ' : ''}${h(c.tel || 'Sem telemóvel')} · ${vis} ${vis === 1 ? 'visita' : 'visitas'}${gasto ? ' · ' + eur(gasto) + ' no total' : ''}</p></div>
      <div class="hd-btns">${c.tel ? `<a class="icon-btn bd" href="tel:${h(c.tel.replace(/\s/g, ''))}" aria-label="Ligar">${icon('phone', 20)}</a>` : ''}<button class="btn primary" data-book>Marcar</button></div></header>
    <div class="cards">
      ${nx ? `<button class="card next" data-bk="${nx.id}"><small>Próxima marcação</small><b>${h(dWeek(nx.data))} · ${nx.inicio}</b><span>${h(M.bServ(nx))}</span></button>` : ''}
      ${c.provisoria ? `<section class="card prov"><div><b>Ficha provisória</b><small>Veio da Zappy só com nº, nome e telemóvel. Quando acabares de passar tudo, toca em Guardar ficha e ela passa para a lista normal de clientes.</small></div><button class="btn sm primary" data-provok>Guardar ficha</button></section>` : ''}
      <section class="card"><div class="card-hd"><h3>Dados</h3><button class="link" data-edit>Editar</button></div>
        <div class="kv"><span>Disponibilidade</span><p>${h(c.disp || '—')}</p></div></section>
      <section class="card"><div class="card-hd"><h3>Fórmula</h3></div>
        <textarea data-for rows="2" placeholder="Ex.: Raiz 6.0 + 7.1 · 20 vol">${h(c.formula || '')}</textarea><button class="btn sm primary" data-savefor hidden>Guardar fórmula</button>
        ${(c.formulas || []).length ? `<div class="mini-hist">${c.formulas.slice(0, 6).map(f => `<div class="li sm"><span>${h(dShort(f.data))}</span><span>${h(f.txt)}</span></div>`).join('')}</div>` : ''}
        <h3 class="sub-h">Observações</h3>
        <textarea data-obs rows="3" placeholder="Ex.: alérgica a amoníaco, cabelo fino…">${h(c.obs || '')}</textarea><button class="btn sm primary" data-saveobs hidden>Guardar observações</button></section>
      ${c.zappy && c.zappy.obs ? `<section class="card zappy"><div class="card-hd"><h3>Dados da Zappy</h3><button class="icon-btn sm" data-zdel="obs" aria-label="Apagar dados da Zappy">${icon('trash', 18)}</button></div>
        <p class="muted">Observações e fórmulas que estavam na Zappy. Passa-as para a ficha e depois apaga esta caixa.</p><div class="ztxt">${h(c.zappy.obs)}</div></section>` : ''}
      <section class="card"><div class="card-hd"><h3>Família</h3><button class="link" data-addfam>+ Adicionar</button></div>
        ${(c.familia || []).length ? `<div class="chips">${c.familia.map(f => `<button class="chip" data-fam="${f.id}">${h(f.nome)}${f.num ? ` <i class="cnum">nº ${f.num}</i>` : ''}</button>`).join('')}</div>` : '<p class="muted">Filhos, mãe, irmã… que marcas em nome desta cliente.</p>'}</section>
      <section class="card"><div class="card-hd"><h3>Preços desta cliente</h3><button class="link" data-addpr>+ Adicionar</button></div>
        ${precos.length ? precos.map(k => { const s = M.service(k), p = c.precos[k]; return `<button class="li btnli" data-pr="${k}"><span>${h(s.nome)}<small>${durTxt(p.dur || s.dur)} · normal ${eur(s.preco)}</small></span><span><b>${eur(p.preco)}</b> ›</span></button>`; }).join('') : '<p class="muted">Se esta cliente paga outro valor ou demora mais num serviço, fica aqui e entra sozinho na marcação.</p>'}</section>
      ${c.zappy && (c.zappy.hist || []).length ? (() => { const zh = zappyOrdem(c.zappy.hist), nf = zh.filter(x => x.z.feito).length; return `<section class="card zappy"><div class="card-hd"><h3>Histórico da Zappy</h3><button class="icon-btn sm" data-zdel="hist" aria-label="Apagar histórico da Zappy">${icon('trash', 18)}</button></div>
        <p class="muted">Marcações passadas e futuras da Zappy${nf ? ` · ${nf} de ${zh.length} já na app` : ''}. Toca em <b>+</b> para a passares para a app com os serviços certos: as futuras vão para a agenda, as passadas para o histórico.</p>
        <div class="zhist">${zh.map(({ z, i, fut }) => `<div class="zrow${z.feito ? ' done' : ''}${fut ? ' fut' : ''}"><span class="hd"><b>${h(z.data ? dShort(z.data) : '—')}</b><small>${h(z.hora || '')}</small></span><span class="hs">${h(z.servico || '—')}${z.notas ? `<small class="znota">${h(z.notas)}</small>` : ''}${fut ? '<small class="zfut">Futura</small>' : ''}</span><span class="hv"><b>${z.preco != null && z.preco !== '' ? (typeof z.preco === 'number' ? eur(z.preco) : h(z.preco)) : ''}</b><small>${h(z.estado || '')}</small></span>${z.feito ? `<span class="zok" title="Já está na app">${icon('check', 16)}</span>` : `<button class="icon-btn sm zadd" data-zadd="${i}" aria-label="Passar para a app">+</button>`}</div>`).join('')}</div></section>`; })() : ''}
      <section class="card hist"><div class="card-hd"><h3>Histórico de marcações</h3><button class="btn sm primary" data-hadd>Adicionar</button></div>
        ${hist.length ? histFiltros(c, hist) + '<button class="link" data-hclr hidden>Limpar filtros</button><div data-hlist></div>' : '<p class="muted">Ainda sem marcações. Toca em <b>Adicionar</b> para pôr marcações antigas.</p>'}</section>
    </div>`;
  const q = s => el.querySelector(s);
  q('[data-back]').onclick = back;
  q('[data-book]').onclick = () => bookingForm({ clientId: c.id });
  q('[data-edit]').onclick = () => clientForm(c);
  el.querySelectorAll('[data-bk]').forEach(x => (x.onclick = () => bookingActions(db.get('bookings', x.dataset.bk))));
  q('[data-hadd]').onclick = () => { const f = hf[c.id]; bookingForm({ clientId: c.id, famId: f && f.quem && f.quem !== 'eu' ? f.quem : null, passada: true }); };
  if (hist.length) histLigar(el, c, hist);
  el.querySelectorAll('[data-zadd]').forEach(x => (x.onclick = () => {
    const i = +x.dataset.zadd, z = c.zappy.hist[i], fut = zFutura(z);
    const nota = 'Zappy: ' + [z.servico, z.preco !== '' && z.preco != null ? (typeof z.preco === 'number' ? eur(z.preco) : z.preco) : '', z.estado].filter(v => v && !/por indicar/.test(v)).join(' · ') + (z.notas ? '\n' + z.notas : '');
    bookingForm({ clientId: c.id, data: z.data, inicio: z.hora || '', passada: !fut, notas: nota, onSave: async () => {
      const cc = M.client(c.id); if (cc && cc.zappy && cc.zappy.hist && cc.zappy.hist[i]) { cc.zappy.hist[i].feito = true; await db.put('clients', cc); }
    } });
  }));
  const pk = q('[data-provok]'); if (pk) pk.onclick = async () => { if (!(await confirmBox('Guardar a ficha de ' + c.nome + '? Passa para a lista normal de clientes.', 'Guardar ficha'))) return; c.provisoria = false; await db.put('clients', c); toast('Ficha guardada: ' + c.nome + ' está na lista de clientes'); };
  el.querySelectorAll('[data-zdel]').forEach(b => (b.onclick = async () => {
    const k = b.dataset.zdel;
    if (!(await confirmBox(k === 'obs' ? 'Apagar os dados da Zappy desta cliente? Confirma que já passaste tudo para a ficha.' : 'Apagar o histórico da Zappy desta cliente? Confirma que já passaste as marcações que querias.', 'Apagar', true))) return;
    delete c.zappy[k]; if (!c.zappy.obs && !(c.zappy.hist || []).length) delete c.zappy;
    await db.put('clients', c); toast(k === 'obs' ? 'Dados da Zappy apagados' : 'Histórico da Zappy apagado');
  }));
  const fo = q('[data-for]'), fs = q('[data-savefor]');
  fo.oninput = () => { fs.hidden = fo.value.trim() === (c.formula || ''); };
  const ob = q('[data-obs]'), os = q('[data-saveobs]');
  ob.oninput = () => { os.hidden = ob.value.trim() === (c.obs || ''); };
  os.onclick = async () => { c.obs = ob.value.trim(); await db.put('clients', c); toast('Observações guardadas'); };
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
  const m = f ? JSON.parse(JSON.stringify(f)) : { id: db.uid(), nome: '', notas: '' };
  const servs = M.services(), pr = m.precos || {};
  const prRow = (sid, p) => `<div class="nc-row pr" data-prrow><div class="fld"><select data-ps aria-label="Serviço">${servs.map(s => `<option value="${s.id}"${s.id === sid ? ' selected' : ''}>${h(s.nome)} · ${eur(s.preco)}</option>`).join('')}</select></div><div class="fld"><input data-pv inputmode="decimal" placeholder="Valor €" aria-label="Valor" value="${p ? money(p.preco) : ''}"></div><div class="fld"><input data-pd inputmode="numeric" placeholder="min" aria-label="Duração em minutos" value="${p && p.dur ? p.dur : ''}"></div><button class="icon-btn sm" data-rmrow aria-label="Tirar">${icon('x', 16)}</button></div>`;
  const pk = Object.keys(pr).filter(k => M.service(k));
  const pn = sheet(sheetHead(f ? m.nome : 'Adicionar familiar') + `<div class="form">
    ${numFld('fm-k', m.num || db.nextNum())}
    <div class="fld"><label for="fm-n">Nome</label><input id="fm-n" value="${h(m.nome)}" autofocus></div>
    <div class="fld"><label for="fm-o">Notas</label><textarea id="fm-o" rows="2" placeholder="Ex.: cabelo comprido, sem franja">${h(m.notas || '')}</textarea></div>
    <div class="fld"><label>Preços personalizados</label><p class="muted fm-pr-hint">Só deste familiar. Nas marcações para ele aparecem primeiro e entram sozinhos.</p>
      <div class="nc-row pr nc-lbl" data-prlbl ${pk.length ? '' : 'hidden'}><small>Serviço</small><small>Valor (€)</small><small>Minutos</small><span></span></div>
      <div data-prs>${pk.map(k => prRow(k, pr[k])).join('')}</div>
      ${servs.length ? '<button class="link" data-addpr>+ Adicionar preço</button>' : '<p class="hint">Primeiro cria os serviços em Menu › Serviços.</p>'}</div>
    <p class="muted">Família de ${h(c.nome)}. Nas marcações escolhes para quem é.</p>
    <button class="btn primary big" data-save>Guardar</button>${f ? '<button class="btn danger-ghost" data-del>Tirar da família</button>' : ''}</div>`);
  const q = x => pn.querySelector(x);
  pn.addEventListener('click', e => { const r = e.target.closest('[data-rmrow]'); if (r) r.parentElement.remove(); });
  const ligar = row => { const sel = row.querySelector('[data-ps]'); sel.onchange = () => { const s = M.service(sel.value); row.querySelector('[data-pv]').value = money(s.preco); row.querySelector('[data-pd]').value = s.dur; }; };
  pn.querySelectorAll('[data-prrow]').forEach(ligar);
  const ap = q('[data-addpr]');
  if (ap) ap.onclick = () => {
    q('[data-prs]').insertAdjacentHTML('beforeend', prRow(servs[0].id)); q('[data-prlbl]').hidden = false;
    const r = pn.querySelectorAll('[data-prrow]'), row = r[r.length - 1]; ligar(row); row.querySelector('[data-ps]').onchange(); row.querySelector('[data-pv]').select();
  };
  pn.querySelector('[data-save]').onclick = async () => {
    m.nome = pn.querySelector('#fm-n').value.trim(); m.notas = pn.querySelector('#fm-o').value.trim();
    m.precos = {};
    pn.querySelectorAll('[data-prrow]').forEach(r => { const v = r.querySelector('[data-pv]').value.trim(); if (v) m.precos[r.querySelector('[data-ps]').value] = { preco: num(v), dur: parseInt(r.querySelector('[data-pd]').value, 10) || 0 }; });
    if (!m.nome) { toast('Escreve o nome'); return; }
    const k = lerNum(pn.querySelector('#fm-k'), m.id); if (k == null) return; m.num = k;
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

// ---------- Histórico de marcações da ficha, com filtros ----------
const EST = { concluida: 'Concluída', confirmada: 'Confirmada', receber: 'Por receber', pre: 'Pré-marcação', falta: 'Faltou', cancelada: 'Desmarcada' };
export function estadoDe(b) {
  if (b.pago) return 'concluida';
  if (b.estado === 'cancelada' || b.estado === 'falta' || b.estado === 'pre') return b.estado;
  const t = todayIso(), now = new Date(), hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  return b.data < t || (b.data === t && b.inicio < hm) ? 'receber' : 'confirmada';
}
const hf = {}; // filtros lembrados por cliente enquanto a app está aberta
function histFiltros(c, hist) {
  const f = hf[c.id] || (hf[c.id] = { de: '', ate: '', est: '', serv: '', quem: '' });
  const servs = [...new Set(hist.flatMap(b => (b.items || []).map(i => i.nome)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
  const fam = c.familia || [];
  return `<div class="hfil">
    <div class="row2"><div class="fld"><label for="h-de">Desde</label><input type="date" id="h-de" class="compact" data-ph="Início" value="${f.de}"></div>
      <div class="fld"><label for="h-ate">Até</label><input type="date" id="h-ate" class="compact" data-ph="Hoje e depois" value="${f.ate}"></div></div>
    <div class="row2"><div class="fld"><label for="h-est">Estado</label><select id="h-est"><option value="">Todos</option>${Object.entries(EST).map(([k, l]) => `<option value="${k}"${f.est === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="fld"><label for="h-serv">Serviço</label><select id="h-serv"><option value="">Todos</option>${servs.map(x => `<option${f.serv === x ? ' selected' : ''}>${h(x)}</option>`).join('')}</select></div></div>
    ${fam.length ? `<div class="fld"><label for="h-quem">Para quem</label><select id="h-quem"><option value="">Todos</option><option value="eu"${f.quem === 'eu' ? ' selected' : ''}>${h(c.nome)}</option>${fam.map(x => `<option value="${x.id}"${f.quem === x.id ? ' selected' : ''}>${h(x.nome)}</option>`).join('')}</select></div>` : ''}
  </div>`;
}
function histLigar(el, c, hist) {
  const f = hf[c.id], q = s => el.querySelector(s);
  const draw = () => {
    const L = hist.filter(b => (!f.de || b.data >= f.de) && (!f.ate || b.data <= f.ate) && (!f.est || estadoDe(b) === f.est)
      && (!f.serv || (b.items || []).some(i => i.nome === f.serv)) && (!f.quem || (f.quem === 'eu' ? !b.famId : b.famId === f.quem)));
    const pago = L.reduce((t, b) => t + M.paidValue(b), 0);
    const on = f.de || f.ate || f.est || f.serv || f.quem;
    q('[data-hclr]').hidden = !on;
    q('[data-hlist]').innerHTML = (L.length ? L.slice(0, 300).map(b => { const e = estadoDe(b); return `<button class="hrow" data-bk="${b.id}">
        <span class="hd"><b>${h(dShort(b.data))}</b><small>${b.inicio}</small></span>
        <span class="hs">${h(M.bServ(b) || '—')}${b.famId ? `<small>${h(M.whoName(b))}</small>` : ''}${b.pago && b.pago.em ? `<small>Pago ${h(dShort(iso(new Date(b.pago.em))))} · ${h(b.pago.metodo || '')}</small>` : ''}</span>
        <span class="hv"><b>${b.pago ? eur(b.pago.total) : eur(M.bTotal(b))}</b><small class="est e-${e}">${EST[e]}</small></span></button>`; }).join('')
      : `<p class="muted">Nenhuma marcação${on ? ' com estes filtros' : ''}.</p>`)
      + (L.length ? `<div class="li tot"><span>${L.length} ${L.length === 1 ? 'marcação' : 'marcações'}</span><span>${pago ? eur(pago) + ' pagos' : ''}</span></div>` : '');
    q('[data-hlist]').querySelectorAll('[data-bk]').forEach(x => (x.onclick = () => bookingActions(db.get('bookings', x.dataset.bk))));
  };
  [['#h-de', 'de'], ['#h-ate', 'ate'], ['#h-est', 'est'], ['#h-serv', 'serv'], ['#h-quem', 'quem']].forEach(([s, k]) => { const i = q(s); if (i) i.addEventListener('change', () => { f[k] = i.value; draw(); }); });
  q('[data-hclr]').onclick = () => { hf[c.id] = null; renderFicha(el, [c.id]); enhanceDates(el); };
  draw();
}

// Histórico da Zappy: futuras primeiro (da mais próxima para a mais longe), depois as passadas (da mais recente para a mais antiga)
function zFutura(z) {
  const t = todayIso(); if (!z.data) return false;
  if (z.data !== t) return z.data > t;
  const n = new Date(); return (z.hora || '00:00') >= String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0');
}
function zappyOrdem(hist) {
  const L = hist.map((z, i) => ({ z, i, fut: zFutura(z) }));
  const k = x => (x.z.data || '') + ' ' + (x.z.hora || '');
  return L.filter(x => x.fut).sort((a, b) => k(a).localeCompare(k(b))).concat(L.filter(x => !x.fut).sort((a, b) => k(b).localeCompare(k(a))));
}
