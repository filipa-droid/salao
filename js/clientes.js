// Clientes: lista e ficha
import * as db from './db.js';
import * as M from './model.js';
import { fora, h, icon, sheet, sheetHead, toast, eur, money, num, dShort, dRel, dWeek, todayIso, norm, confirmBox, durTxt, enhanceDates, iso, addIso } from './util.js';
import { bookingForm } from './marcacao.js';
import { bookingActions } from './caixa.js';
import { go, back } from './app.js';
import * as SR from './series.js';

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
    <div class="seg cl-seg" data-vista><button data-v="ativas">Ativas</button><button data-v="inativas">Inativas</button><button data-v="bl" hidden>Blacklist</button><button data-v="prov" hidden>Provisórias</button><button data-v="freq">Frequentes</button><button data-v="com">Com marcação</button><button data-v="sem">Sem marcação</button></div>
    <p class="muted cl-info" data-info hidden>Clientes sem marcações há mais de ${M.MESES_INATIVA} meses. Voltam a ativas sozinhas quando lhes fazes uma marcação.</p>
    <button class="btn sm cl-zobs" data-zobs hidden></button>
    <button class="btn sm cl-zobs" data-provall hidden></button>
    <button class="btn sm cl-zobs" data-series hidden>Procurar marcações que se repetem</button>
    <div class="list" data-list></div>`;
  // Provisórias: passar de uma vez as observações da Zappy para as observações da app
  el.querySelector('[data-zobs]').onclick = async () => {
    const L = M.clients().filter(c => c.provisoria && c.zappy && (c.zappy.obs || '').trim());
    if (!L.length || !(await confirmBox(`Passar as observações da Zappy para as observações da app em ${L.length} ${L.length === 1 ? 'ficha provisória' : 'fichas provisórias'}? O texto da Zappy junta-se ao que já lá estiver e a caixa «Dados da Zappy» dessas fichas desaparece.`, 'Passar'))) return;
    for (const c of L) {
      const z = c.zappy.obs.trim(), o = (c.obs || '').trim();
      if (!o.includes(z)) c.obs = o ? o + '\n\n' + z : z;
      delete c.zappy.obs; c.zappyApagado = Object.assign(c.zappyApagado || {}, { obs: true });
      if (!(c.zappy.hist || []).length) delete c.zappy;
      await db.put('clients', c);
    }
    toast('Observações passadas em ' + L.length + (L.length === 1 ? ' ficha' : ' fichas'));
  };
  // Com marcação: encontrar marcações que se repetem sempre com o mesmo intervalo e pô-las em série «para sempre»
  el.querySelector('[data-series]').onclick = () => {
    const C = SR.detetar(), DS = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];
    if (!C.length) { toast('Não encontrei marcações que se repitam sempre com o mesmo intervalo'); return; }
    const pn = sheet(sheetHead('Marcações que se repetem') + `<div class="form">
      <p class="muted">Clientes cujas marcações futuras são todas no mesmo dia da semana, sempre com o mesmo intervalo. Escolhe as que queres pôr em série: ficam a repetir para sempre (a app vai criando sempre 12 meses à frente).</p>
      <div class="card">${C.map((c, i) => { const w = c.dias / 7, a = c.list[0], z = c.list[c.list.length - 1];
        return `<label class="li sr-row"><input type="checkbox" data-sr="${i}" checked><span><b>${h(c.nome)}</b><small>${w === 1 ? 'Todas as semanas' : 'De ' + w + ' em ' + w + ' semanas'} · ${DS[new Date(a.data + 'T12:00').getDay()]} às ${a.inicio} · ${c.list.length} marcações (${h(dShort(a.data))} a ${h(dShort(z.data))})</small><small>${h(M.bServ(z))}</small></span></label>`; }).join('')}</div>
      <button class="btn primary big" data-srok>Pôr em série, a repetir para sempre</button></div>`);
    pn.querySelector('[data-srok]').onclick = async () => {
      const esc = [...pn.querySelectorAll('[data-sr]:checked')].map(x => C[+x.dataset.sr]);
      if (!esc.length) { toast('Escolhe pelo menos uma'); return; }
      const n = await SR.criar(esc); pn.close();
      toast(esc.length + (esc.length === 1 ? ' série criada' : ' séries criadas') + (n ? ' · ' + n + ' marcações novas à frente' : ''));
    };
  };
  // Provisórias: passar todas para definitivas de uma vez
  el.querySelector('[data-provall]').onclick = async () => {
    const L = M.clients().filter(c => c.provisoria);
    if (!L.length || !(await confirmBox(`Passar ${L.length} ${L.length === 1 ? 'ficha provisória' : 'fichas provisórias'} para a lista normal de clientes?`, 'Passar todas'))) return;
    for (const c of L) { c.provisoria = false; await db.put('clients', c); }
    toast(L.length + (L.length === 1 ? ' ficha passou' : ' fichas passaram') + ' para a lista de clientes'); vista = 'ativas'; go('clientes', true);
  };
  const draw = () => {
    const ult = M.ultimasMarcacoes(), corte = M.corteInativa();
    // as fichas provisórias (vindas da Zappy) ficam à parte até carregares em «Guardar ficha»
    // blacklist primeiro: não entra nas outras vistas
    const blk = new Set(M.clients().filter(M.bl).map(c => c.id));
    const prov = new Set(M.clients().filter(c => c.provisoria && !blk.has(c.id)).map(c => c.id));
    const ina = new Set(M.clients().filter(c => !c.provisoria && !blk.has(c.id) && M.inativa(c, ult, corte)).map(c => c.id));
    const nI = ina.size, nP = prov.size, nB = blk.size, nA = M.clients().length - nI - nP - nB;
    // Frequentes: mais de 3 marcações (dela, sem contar familiares) nos últimos 12 meses, sem faltas nem desmarcadas.
    // Com / sem marcação: tem ou não uma marcação futura (dela ou de um familiar). Fora a blacklist e as provisórias.
    const t = todayIso(), ano = addIso(t, -365), agora = new Date(), hm = String(agora.getHours()).padStart(2, '0') + ':' + String(agora.getMinutes()).padStart(2, '0');
    const cnt = {}, futS = new Set();
    for (const b of M.bookings()) {
      if (!b.clientId || b.estado === 'cancelada' || b.estado === 'falta') continue;
      for (const p of M.pessoas(b)) {
        if (!p.famId && b.data >= ano && (b.data < t || (b.data === t && b.inicio < hm))) cnt[p.clientId] = (cnt[p.clientId] || 0) + 1;
        if (!b.pago && (b.data > t || (b.data === t && b.inicio >= hm))) futS.add(p.clientId);
      }
    }
    const norm_ = M.clients().filter(c => !blk.has(c.id) && !prov.has(c.id));
    const extra = { freq: new Set(norm_.filter(c => (cnt[c.id] || 0) > 3).map(c => c.id)), com: new Set(norm_.filter(c => futS.has(c.id)).map(c => c.id)), sem: new Set(norm_.filter(c => !futS.has(c.id)).map(c => c.id)) };
    el.querySelector('[data-v=freq]').textContent = 'Frequentes · ' + extra.freq.size;
    el.querySelector('[data-v=com]').textContent = 'Com marcação · ' + extra.com.size;
    el.querySelector('[data-v=sem]').textContent = 'Sem marcação · ' + extra.sem.size;
    if (!nP && vista === 'prov') vista = 'ativas';
    if (!nB && vista === 'bl') vista = 'ativas';
    const bb = el.querySelector('[data-v=bl]'); bb.hidden = !nB; bb.innerHTML = '<i class="bl-dot"></i> Blacklist · ' + nB;
    el.querySelector('[data-v=ativas]').textContent = 'Ativas · ' + nA; el.querySelector('[data-v=inativas]').textContent = 'Inativas · ' + nI;
    const bp = el.querySelector('[data-v=prov]'); bp.hidden = !nP; bp.textContent = 'Provisórias · ' + nP;
    const grupo = c => (blk.has(c.id) ? 'bl' : prov.has(c.id) ? 'prov' : ina.has(c.id) ? 'inativas' : 'ativas');
    el.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === vista && !lastQ));
    // a procurar, aparecem todas (as inativas com etiqueta); sem procura, só as da vista escolhida
    const list = M.searchClients(lastQ).filter(c => lastQ || (extra[vista] ? extra[vista].has(c.id) : grupo(c) === vista));
    el.querySelector('[data-n]').textContent = M.clients().length + ' clientes';
    let L = '', html = '';
    const inf = el.querySelector('[data-info]'); inf.hidden = lastQ || vista === 'ativas';
    const nZ = M.clients().filter(c => prov.has(c.id) && c.zappy && (c.zappy.obs || '').trim()).length, bz = el.querySelector('[data-zobs]');
    el.querySelector('[data-series]').hidden = lastQ || vista !== 'com';
    const bpa = el.querySelector('[data-provall]'); bpa.hidden = lastQ || vista !== 'prov' || !prov.size; bpa.textContent = `Passar todas para definitivas (${prov.size} fichas)`;
    bz.hidden = lastQ || vista !== 'prov' || !nZ; bz.textContent = `Passar observações da Zappy para a app (${nZ} ${nZ === 1 ? 'ficha' : 'fichas'})`;
    inf.textContent = vista === 'freq' ? 'Clientes com mais de 3 marcações nos últimos 12 meses (sem contar faltas, desmarcadas e marcações de familiares).' : vista === 'com' ? 'Clientes que já têm uma marcação marcada para a frente.' : vista === 'sem' ? 'Clientes sem nenhuma marcação para a frente.' : vista === 'bl' ? 'Clientes que não queres voltar a atender. Têm uma bolinha vermelha ao lado do nome; ao marcar, a app avisa. Para tirar, abre a ficha.' : vista === 'prov' ? 'Fichas vindas da Zappy. Abre cada uma, passa os dados e o histórico para a ficha e toca em Guardar ficha: passa para a lista normal.' : 'Clientes sem marcações há mais de ' + M.MESES_INATIVA + ' meses, ou que passaste à mão para inativas na ficha. Voltam a ativas sozinhas quando lhes fazes uma marcação.';
    if (!lastQ && vista !== 'ativas' && !list.length) html = `<div class="empty"><p>${{ bl: 'Ninguém na blacklist.', freq: 'Nenhuma cliente frequente.', com: 'Nenhuma cliente com marcação.', sem: 'Todas as clientes têm marcação.' }[vista] || 'Nenhuma cliente inativa.'}</p></div>`;
    if (!M.clients().length) html = `<div class="empty"><p>Ainda não tens clientes.</p><p>Toca em <b>Nova cliente</b> ou cria-as ao fazer uma marcação.</p></div>`;
    list.forEach(c => {
      const l = norm(c.nome).charAt(0).toUpperCase();
      if (l !== L && !lastQ) { L = l; html += `<div class="lhd">${h(l)}</div>`; }
      const nx = M.nextBooking(c.id), v = M.visits(c.id), off = ina.has(c.id) && !prov.has(c.id);
      html += `<button class="row" data-id="${c.id}"><span><b>${M.blDot(c)}${h(c.nome)}${c.num ? ` <i class="cnum">nº ${c.num}</i>` : ''}${off && lastQ ? ' <i class="cnum ina">inativa</i>' : ''}${c.provisoria ? ' <i class="cnum prv">provisória</i>' : ''}</b><small>${off ? (ult[c.id] ? 'Última marcação: ' + h(dShort(ult[c.id])) : 'Nunca marcou') + (v ? ' · ' + v + (v === 1 ? ' visita' : ' visitas') : '') : (v ? v + (v === 1 ? ' visita' : ' visitas') : 'Primeira visita') + ' · ' + (nx ? 'Próxima: ' + dRel(nx.data) + ' às ' + nx.inicio : 'Sem marcação futura')}</small>${c.obs ? `<small class="obs">${h(c.obs)}</small>` : ''}</span>${icon('right', 18)}</button>`;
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

// Repetidas: procura o mesmo nome (sem acentos/maiúsculas) ou o mesmo telemóvel (últimos 9 dígitos) noutras fichas e familiares
function repetidas(nome, tel, skip) {
  const n = norm(nome), t = telD(tel), r = { nome: null, tel: null };
  for (const x of M.clients()) {
    if (x.id === skip) continue;
    if (!r.nome && n) { if (norm(x.nome) === n) r.nome = x.nome + (x.num ? ' (nº ' + x.num + ')' : ''); else { const f = (x.familia || []).find(m => norm(m.nome) === n); if (f) r.nome = f.nome + ' (família de ' + x.nome + ')'; } }
    if (!r.tel && t.length === 9 && telD(x.tel) === t) r.tel = x.nome + (x.num ? ' (nº ' + x.num + ')' : '');
  }
  return r;
}
// Avisos ao escrever, por baixo do nome e do telemóvel
function avisosVivos(pn, idN, idT, skip) {
  const fN = pn.querySelector(idN), fT = pn.querySelector(idT);
  for (const f of [fN, fT]) f.insertAdjacentHTML('afterend', '<p class="dup-av" hidden></p>');
  const upd = () => {
    const r = repetidas(fN.value, fT.value, skip), aN = fN.nextElementSibling, aT = fT.nextElementSibling;
    aN.hidden = !r.nome; aN.textContent = r.nome ? '⚠ Este nome já existe: ' + r.nome : '';
    aT.hidden = !r.tel; aT.textContent = r.tel ? '⚠ Este contacto já existe: ' + r.tel : '';
  };
  fN.addEventListener('input', upd); fT.addEventListener('input', upd); upd();
}
// Ao guardar: se houver repetição, deixa editar ou guardar mesmo assim
function avisoRepetida(r, fN, fT) {
  return new Promise(res => {
    let done = false;
    const l = [r.nome && '<p class="confirm-msg"><b>Este nome já existe.</b><br>' + h(r.nome) + '</p>', r.tel && '<p class="confirm-msg"><b>Este contacto já existe.</b><br>' + h(r.tel) + '</p>'].filter(Boolean).join('');
    const pn = sheet(l + '<p class="muted">Se for outra cliente, edita o nome para as distinguires (ex.: acrescenta o apelido).</p><div class="row-btns"><button class="btn primary" data-ed>Editar</button><button class="btn" data-ok>Guardar mesmo assim</button></div>',
      { onClose: () => { if (!done) { res(false); const f = r.nome ? fN : fT; setTimeout(() => { f.focus(); f.select(); }, 50); } } });
    pn.querySelector('[data-ed]').onclick = () => pn.close();
    pn.querySelector('[data-ok]').onclick = () => { done = true; res(true); pn.close(); };
  });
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
      <h3 class="sub-h">Observações</h3><textarea id="n-obs" rows="3"></textarea></section>
    <section class="card"><div class="card-hd"><h3>Família</h3></div><p class="muted">Filhos, mãe, irmã… que marcas em nome desta cliente.</p><div class="nc-row fam nc-lbl" data-famlbl hidden><small>Nº</small><small>Nome</small><small>Notas</small><span></span></div><div data-fams></div><button class="link" data-addfam>+ Adicionar familiar</button></section>
    <section class="card"><div class="card-hd"><h3>Preços desta cliente</h3></div><p class="muted">Se paga outro valor ou demora mais num serviço, entra sozinho nas marcações.</p><div class="nc-row pr nc-lbl" data-prlbl hidden><small>Serviço</small><small>Valor (€)</small><small>Minutos</small><span></span></div><div data-prs></div>
      ${servs.length ? '<button class="link" data-addpr>+ Adicionar preço</button>' : '<p class="hint">Primeiro cria os serviços em Menu › Serviços.</p>'}</section>
    <button class="btn primary big" data-save>Guardar cliente</button></div>`);
  const q = s => pn.querySelector(s);
  avisosVivos(pn, '#n-nome', '#n-tel');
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
    const rep = repetidas(n, q('#n-tel').value);
    if ((rep.nome || rep.tel) && !(await avisoRepetida(rep, q('#n-nome'), q('#n-tel')))) return;
    const f = q('#n-for').value.trim();
    const c = { num: cn, nome: n, tel: q('#n-tel').value.trim(), disp: q('#n-disp').value.trim(), obs: q('#n-obs').value.trim(), formula: f, formulas: f ? [{ data: todayIso(), txt: f }] : [], familia: fam, precos: {}, criada: todayIso() };
    pn.querySelectorAll('[data-prrow]').forEach(r => { c.precos[M.novaPk(c.precos, r.querySelector('[data-ps]').value)] = { preco: num(r.querySelector('[data-pv]').value), dur: parseInt(r.querySelector('[data-pd]').value, 10) || 0 }; });
    const saved = await db.put('clients', c);
    toast('Cliente criada: ' + saved.nome); pn.close();
    if (onSave) onSave(saved); else go('cliente/' + saved.id);
  };
}

export function clientForm(edit, acoes = []) {
  const c = edit ? Object.assign({}, edit) : { nome: '', tel: '', disp: '', obs: '', familia: [] };
  const pn = sheet(sheetHead(edit ? 'Editar cliente' : 'Nova cliente') + `<div class="form">
    ${numFld('c-num', c.num || db.nextNum())}
    <div class="fld"><label for="c-nome">Nome</label><input id="c-nome" value="${h(c.nome)}" autocomplete="off" autofocus></div>
    <div class="fld"><label for="c-tel">Telemóvel</label><input id="c-tel" type="tel" value="${h(c.tel || '')}"></div>
    <div class="fld"><label for="c-disp">Disponibilidade</label><input id="c-disp" placeholder="Ex.: sábados de manhã" value="${h(c.disp || '')}"></div>
    <button class="btn primary big" data-save>Guardar cliente</button>
    ${acoes.length ? `<div class="cf-acts">${acoes.map((a, i) => `<button class="link ina-lnk" data-acao="${i}">${h(a.t)}</button>`).join('')}</div>` : ''}
    ${edit ? '<button class="btn danger-ghost" data-del>Apagar cliente</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  // ações da ficha (passar a inativa, blacklist, fundir) só aparecem aqui, no Editar
  pn.querySelectorAll('[data-acao]').forEach(b => (b.onclick = () => { pn.close(); acoes[+b.dataset.acao].fn(); }));
  avisosVivos(pn, '#c-nome', '#c-tel', c.id);
  q('[data-save]').onclick = async () => {
    c.nome = q('#c-nome').value.trim().replace(/\s+/g, ' ');
    if (!c.nome) { toast('Escreve o nome'); q('#c-nome').focus(); return; }
    const cn = lerNum(q('#c-num'), c.id); if (cn == null) return; c.num = cn;
    const rep = repetidas(c.nome, q('#c-tel').value, c.id);
    if ((rep.nome || rep.tel) && !(await avisoRepetida(rep, q('#c-nome'), q('#c-tel')))) return;
    Object.assign(c, { tel: q('#c-tel').value.trim(), disp: q('#c-disp').value.trim() });
    if (!c.criada) c.criada = todayIso();
    const saved = await db.put('clients', c);
    toast(edit ? 'Cliente guardada' : 'Cliente criada'); pn.close();
    if (!edit) go('cliente/' + saved.id);
  };
  const dl = q('[data-del]');
  if (dl) dl.onclick = async () => {
    const n = M.clientBookings(c.id).filter(b => M.pessoas(b).every(p => p.clientId === c.id)).length, part = M.clientBookings(c.id).length - n;
    if (!(await confirmBox(`Apagar ${c.nome}?` + (n ? ` As ${n} marcações dela também são apagadas, e o que recebeste delas sai dos relatórios.` : '') + (part ? ` Marcações partilhadas com outras pessoas do agregado: ${part}. Essas ficam para as outras pessoas.` : ''), 'Apagar', true))) return;
    for (const b of M.clientBookings(c.id)) {
      const outra = M.pessoas(b).find(p => p.clientId !== c.id); // partilhada com outra pessoa do agregado: fica para ela
      if (!outra) { await db.del('bookings', b.id); continue; }
      M.trocaPessoa(b, p => p.clientId === c.id && outra); await db.put('bookings', b);
    }
    for (const x of M.completas(c.id)) { delete x.agregado; await db.put('clients', x); }
    await db.del('clients', c.id); toast('Cliente apagada'); pn.close(); go('clientes', true);
  };
}

export function renderFicha(el, [id, fid]) {
  const c = M.client(id);
  if (c && fid) return renderFam(el, c, fid);
  if (!c) { el.innerHTML = `<button class="back" data-back>‹ Voltar</button><div class="empty"><p>Esta cliente já não existe.</p></div>`; el.querySelector('[data-back]').onclick = back; return; }
  const membros = c.agregado ? [] : M.completas(c.id);
  const proprias = M.clientBookings(c.id), nx = M.nextBooking(c.id);
  // última marcação = a mais recente até agora que não foi cancelada nem falta (a próxima não conta)
  const agora = todayIso() + ' ' + new Date().toTimeString().slice(0, 5);
  const ult = proprias.find(b => b.estado !== 'cancelada' && b.estado !== 'falta' && (!nx || b.id !== nx.id) && (b.data + ' ' + b.inicio) <= agora);
  // no histórico da cliente principal entram também as marcações das fichas completas do agregado
  const hist = membros.length ? [...new Set(proprias.concat(...membros.map(x => M.clientBookings(x.id))))].sort((a, b) => (b.data + b.inicio).localeCompare(a.data + a.inicio)) : proprias;
  const gasto = proprias.reduce((t, b) => t + (b.pago ? M.valorDe(b, p => { const x = M.pagador(b, p); return x.clientId === c.id && !x.famId; }) : 0), 0), vis = M.visits(c.id);
  const precos = M.precosItens(c.precos);
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>${M.blDot(c)}${h(c.nome)}</h1><p class="sub">${c.provisoria ? '<i class="cnum prv">Provisória</i> ' : ''}${!c.provisoria && M.inativa(c) ? '<i class="cnum ina">Inativa</i> ' : ''}</p></div>
      <div class="hd-btns">${c.tel ? `<a class="icon-btn bd" href="tel:${h(c.tel.replace(/\s/g, ''))}" aria-label="Ligar">${icon('phone', 20)}</a>` : ''}<button class="btn primary" data-book>Marcar</button></div></header>
    <div class="cards">
      ${c.provisoria ? `<section class="card prov"><div><b>Ficha provisória</b><small>Veio da Zappy só com nº, nome e telemóvel. Quando acabares de passar tudo, toca em Guardar ficha e ela passa para a lista normal de clientes.</small></div><button class="btn sm primary" data-provok>Guardar ficha</button></section>` : ''}
      <section class="card dados-mini"><div class="card-hd"><h3>Dados</h3><button class="link" data-edit>Editar</button></div>
        <div class="dm-kv">
          <span>Ficha</span><span>${c.num ? 'Nº ' + c.num + ' · ' : ''}${vis} ${vis === 1 ? 'visita' : 'visitas'}${gasto ? ' · ' + eur(gasto) + ' no total' : ''}</span>
          <span>Telemóvel</span><span>${c.tel ? `<a href="tel:${h(c.tel.replace(/\s/g, ''))}">${h(c.tel)}</a>` : 'Sem telemóvel'}</span>
          <span>Última marcação</span><span>${ult ? `<button class="link dm-bk" data-bk="${ult.id}">${h(dShort(ult.data))} · ${h(M.bServ(ult))}</button>` : '—'}</span>
          <span>Próxima marcação</span><span>${nx ? `<button class="link dm-bk" data-bk="${nx.id}">${h(dWeek(nx.data))} · ${nx.inicio} · ${h(M.bServ(nx))}</button>` : '—'}</span>
          ${c.disp ? `<span>Disponibilidade</span><span>${h(c.disp)}</span>` : ''}
        </div>
        ${c.provisoria ? '' : c.inativaManual ? `<div class="ina-box"><small>Inativa desde ${h(dShort(c.inativaManual))} (posta à mão). Volta sozinha às ativas quando lhe fizeres uma marcação.</small><button class="btn sm" data-inat="0">Passar para ativas</button></div>`
          : M.inativa(c) ? `<p class="hint">Inativa: sem marcações há mais de ${M.MESES_INATIVA} meses.</p>` : '<button class="link ina-lnk" data-inat="1">Passar a inativa</button>'}
        ${M.bl(c) ? `<div class="ina-box bl-box"><small><b>Na blacklist</b> desde ${h(dShort(c.blacklist.em))}${c.blacklist.motivo ? ': ' + h(c.blacklist.motivo) : ''}</small><button class="btn sm" data-blk="0">Tirar da blacklist</button></div>` : '<button class="link ina-lnk" data-blk="1">Blacklist</button>'}
        <button class="link ina-lnk" data-fundir>Fundir duplicada</button></section>
      <section class="card"><div class="card-hd"><h3>Fórmula</h3></div>
        <div class="for-ed" data-foredit hidden><textarea data-for rows="${Math.max(2, (c.formula || '').split('\n').length + 1)}" placeholder="Ex.: Raiz 6.0 + 7.1 · 20 vol">${h(c.formula || '')}</textarea><button class="btn sm primary" data-savefor hidden>Guardar fórmula</button></div>
        ${(() => { // fórmulas no formato simples «data | texto», da mais recente para a mais antiga; tocar na atual abre a edição
          const L = (c.formulas || []).slice().sort((x, y) => (y.data || '').localeCompare(x.data || ''));
          if (c.formula && (!L.length || L[0].txt !== c.formula)) L.unshift({ data: '', txt: c.formula });
          return L.length ? `<div class="mini-hist for-list">${L.map((f, i) => i === 0
            ? `<button class="li sm for-ver" data-forver aria-label="Editar fórmula"><span>${f.data ? h(dShort(f.data)) : 'Atual'}</span><span>${h(f.txt)}</span></button>`
            : `<div class="li sm"><span>${h(dShort(f.data))}</span><span>${h(f.txt)}</span></div>`).join('')}</div>`
            : '<button class="link for-ver for-nova" data-forver>+ Escrever fórmula</button>'; })()}
        <h3 class="sub-h">Observações</h3>
        <div class="for-ed" data-obsedit hidden><textarea data-obs rows="${Math.max(3, (c.obs || '').split('\n').length + 1)}">${h(c.obs || '')}</textarea><button class="btn sm primary" data-saveobs hidden>Guardar observações</button></div>
        ${c.obs ? `<button class="obs-ver" data-obsver aria-label="Editar observações">${h(c.obs)}</button>` : '<button class="link for-ver for-nova" data-obsver>+ Adicionar observação</button>'}</section>
      ${c.zappy && c.zappy.obs ? `<section class="card zappy"><div class="card-hd"><h3>Dados da Zappy</h3><button class="icon-btn sm" data-zdel="obs" aria-label="Apagar dados da Zappy">${icon('trash', 18)}</button></div>
        <p class="muted">Observações e fórmulas que estavam na Zappy. Passa-as para a ficha e depois apaga esta caixa.</p><div class="ztxt">${h(c.zappy.obs)}</div></section>` : ''}
      <section class="card hist"><div class="card-hd"><h3>Histórico de marcações</h3><button class="btn sm primary" data-hadd>Adicionar</button></div>
        ${hist.length ? histFiltros(c.id, hist, c, membros) + '<button class="link" data-hclr hidden>Limpar filtros</button><div data-hlist></div>' : '<p class="muted">Ainda sem marcações. Toca em <b>Adicionar</b> para pôr marcações antigas.</p>'}</section>
      <section class="card"><div class="card-hd"><h3>Calculadora de preços</h3><button class="btn sm primary" data-calcp>Calcular preço</button></div>
        ${(c.orcs || []).length ? (c.orcs || []).map(o => `<div class="li"><span>${h(o.nome)}<small>${h(dShort(o.em))} · ${o.min} min${o.preco ? ' · cobras ' + eur(o.preco) : ''}</small>${o.preco > 0 && o.sug > 0 ? `<small class="orc-mn${o.preco - o.sug <= -0.5 ? ' orc-dn' : ''}">${Math.abs(o.preco - o.sug) < 0.5 ? 'igual ao valor mínimo' : o.preco > o.sug ? eur(o.preco - o.sug) + ' acima do valor mínimo' : eur(o.sug - o.preco) + ' abaixo do valor mínimo'} para ${h(o.nome)}${o.sug - o.preco >= 0.5 ? ': sobe para ' + eur(o.sug) : ''}</small>` : ''}${o.notas ? `<small class="orc-nt">${h(o.notas)}</small>` : ''}</span><span><small class="muted">pelo menos</small> <b>${eur(o.sug)}</b><button class="icon-btn sm" data-orcdel="${o.id}" aria-label="Apagar cálculo">${icon('x', 14)}</button></span></div>`).join('') : '<p class="muted">Calcula quanto cobrar a esta cliente a partir de um serviço standard (outras gramas, outra marca, mais tempo…).</p>'}</section>
      ${familiaCard(c)}
      <section class="card"><div class="card-hd"><h3>Preços desta cliente</h3><button class="link" data-addpr>+ Adicionar</button></div>
        ${precos.length ? precosLista(c.precos) : ultimaVez(c, null) || '<p class="muted">Se esta cliente paga outro valor ou demora mais num serviço, fica aqui e entra sozinho na marcação.</p>'}</section>
      ${zappyCard(c)}
    </div>`;
  const q = s => el.querySelector(s);
  q('[data-back]').onclick = back;
  q('[data-book]').onclick = () => bookingForm({ clientId: c.id });
  q('[data-calcp]').onclick = () => go('calc/' + c.id);
  el.querySelectorAll('[data-orcdel]').forEach(b => (b.onclick = async () => { if (await confirmBox('Apagar este cálculo da ficha?', 'Apagar', true)) { const c2 = db.get('clients', c.id); c2.orcs = (c2.orcs || []).filter(o => o.id !== b.dataset.orcdel); db.put('clients', c2); } }));
  // «Passar a inativa», «Blacklist» e «Fundir duplicada» ficam escondidos na ficha e aparecem no Editar (carregam nos botões escondidos)
  q('[data-edit]').onclick = () => clientForm(c, [...el.querySelectorAll('.dados-mini > .ina-lnk')].map(b => ({ t: b.textContent, fn: () => b.click() })));
  q('[data-fundir]').onclick = () => fundirEscolher(c);
  q('[data-blk]').onclick = async () => {
    if (q('[data-blk]').dataset.blk === '0') { delete c.blacklist; await db.put('clients', c); toast(c.nome + ' saiu da blacklist'); return; }
    const pn = sheet(sheetHead('Pôr na blacklist') + `<div class="form"><p class="muted">${h(c.nome)} fica com uma bolinha vermelha ao lado do nome e passa para o separador Blacklist. Ao marcar, a app avisa.</p>
      <div class="fld"><label for="bl-m">Motivo (opcional, só tu vês)</label><textarea id="bl-m" rows="2" placeholder="Ex.: faltou 3 vezes sem avisar"></textarea></div>
      <button class="btn primary big" data-blok>Pôr na blacklist</button></div>`);
    pn.querySelector('[data-blok]').onclick = async () => { c.blacklist = { em: todayIso(), motivo: pn.querySelector('#bl-m').value.trim() }; await db.put('clients', c); pn.close(); toast(c.nome + ' está na blacklist'); };
  };
  const ib = q('[data-inat]');
  if (ib) ib.onclick = async () => {
    if (ib.dataset.inat === '1') {
      if (!(await confirmBox(`Passar ${c.nome} para as clientes inativas? Volta sozinha às ativas quando lhe fizeres uma marcação.`, 'Passar para inativas'))) return;
      c.inativaManual = todayIso(); await db.put('clients', c); toast(c.nome + ' está nas inativas');
    } else { delete c.inativaManual; await db.put('clients', c); toast(c.nome + ' está nas ativas'); }
  };
  el.querySelectorAll('[data-bk]').forEach(x => (x.onclick = () => bookingActions(db.get('bookings', x.dataset.bk))));
  q('[data-hadd]').onclick = () => { const f = hf[c.id], qm = f && f.quem; bookingForm(qm && qm.startsWith('c:') ? { clientId: qm.slice(2), passada: true } : { clientId: c.id, famId: qm && qm !== 'eu' ? qm : null, passada: true }); };
  if (hist.length) histLigar(el, c.id, hist, () => renderFicha(el, [c.id]), c, membros);
  try { zappyLigar(el, c); } catch (e) { console.error(e); } // um erro aqui não pode deixar o resto da ficha sem botões
  const pk = q('[data-provok]'); if (pk) pk.onclick = async () => { if (!(await confirmBox('Guardar a ficha de ' + c.nome + '? Passa para a lista normal de clientes.', 'Guardar ficha'))) return; c.provisoria = false; await db.put('clients', c); toast('Ficha guardada: ' + c.nome + ' está na lista de clientes'); };
  el.querySelectorAll('[data-zdel]').forEach(b => (b.onclick = async () => {
    const k = b.dataset.zdel;
    if (!(await confirmBox(k === 'obs' ? 'Apagar os dados da Zappy desta cliente? Confirma que já passaste tudo para a ficha.' : 'Apagar o histórico da Zappy desta cliente? Confirma que já passaste as marcações que querias.', 'Apagar', true))) return;
    delete c.zappy[k]; c.zappyApagado = Object.assign(c.zappyApagado || {}, { [k]: true }); if (!c.zappy.obs && !(c.zappy.hist || []).length) delete c.zappy;
    await db.put('clients', c); toast(k === 'obs' ? 'Dados da Zappy apagados' : 'Histórico da Zappy apagado');
  }));
  const fo = q('[data-for]'), fs = q('[data-savefor]');
  // a fórmula atual aparece só como texto; ao tocar abre a caixa de edição com «Guardar fórmula»
  const fv = q('[data-forver]'), fe = q('[data-foredit]');
  fv.onclick = () => { fv.hidden = true; fe.hidden = false; fo.focus(); fo.setSelectionRange(fo.value.length, fo.value.length); };
  // Os botões Guardar estão sempre à vista (no iPhone o texto colado ou ditado às vezes não avisava e o botão não aparecia).
  // E ao sair da caixa, o que escreveste fica guardado sozinho.
  const ob = q('[data-obs]'), os = q('[data-saveobs]');
  // observações como a fórmula: só o texto; ao tocar abre a caixa com «Guardar observações»
  const ov = q('[data-obsver]'), oe = q('[data-obsedit]');
  ov.onclick = () => { ov.hidden = true; oe.hidden = false; ob.focus(); ob.setSelectionRange(ob.value.length, ob.value.length); };
  fs.hidden = false; os.hidden = false;
  const gObs = async () => { const t = ob.value.trim(); if (t === (c.obs || '')) return false; c.obs = t; await db.put('clients', c); toast('Observações guardadas'); return true; };
  const gFor = async () => {
    const t = fo.value.trim(); if (t === (c.formula || '')) return false; c.formula = t;
    if (t) { c.formulas = c.formulas || []; if (!c.formulas.length || c.formulas[0].txt !== t || c.formulas[0].data !== todayIso()) c.formulas.unshift({ data: todayIso(), txt: t }); }
    await db.put('clients', c); toast('Fórmula guardada'); return true;
  };
  os.onclick = async () => { if (!(await gObs())) toast('Observações guardadas'); };
  fs.onclick = async () => { if (!(await gFor())) toast('Fórmula guardada'); };
  ob.addEventListener('change', gObs); fo.addEventListener('change', gFor);
  // tocar fora da caixa: guarda e fecha (volta a mostrar só o texto)
  fora(fe, () => !fe.hidden, async () => { fo.blur(); if (!(await gFor())) { fe.hidden = true; fv.hidden = false; } });
  fora(oe, () => !oe.hidden, async () => { ob.blur(); if (!(await gObs())) { oe.hidden = true; ov.hidden = false; } });
  familiaLigar(el, c);
  q('[data-addpr]').onclick = () => priceForm(c);
  el.querySelectorAll('[data-uv]').forEach(x => (x.onclick = () => priceForm(c, null, null, UV[+x.dataset.uv])));
  el.querySelectorAll('[data-pr]').forEach(x => (x.onclick = () => priceForm(c, x.dataset.pr)));
}

function famForm(c, f) {
  const m = f ? JSON.parse(JSON.stringify(f)) : { id: db.uid(), nome: '', notas: '' };
  const pn = sheet(sheetHead(f ? 'Editar ' + m.nome : 'Adicionar familiar') + `<div class="form">
    ${numFld('fm-k', m.num || db.nextNum())}
    <div class="fld"><label for="fm-n">Nome</label><input id="fm-n" value="${h(m.nome)}" autofocus></div>
    <div class="fld"><label for="fm-o">Notas</label><textarea id="fm-o" rows="2" placeholder="Ex.: cabelo comprido, sem franja">${h(m.notas || '')}</textarea></div>
    <p class="muted">Família de ${h(c.nome)}. ${f ? '' : 'Depois de guardar abre a ficha dele, onde pões os preços personalizados.'}</p>
    <button class="btn primary big" data-save>Guardar</button>${f ? '<button class="btn danger-ghost" data-del>Tirar da família</button>' : ''}</div>`);
  pn.querySelector('[data-save]').onclick = async () => {
    m.nome = pn.querySelector('#fm-n').value.trim(); m.notas = pn.querySelector('#fm-o').value.trim();
    if (!m.nome) { toast('Escreve o nome'); return; }
    const k = lerNum(pn.querySelector('#fm-k'), m.id); if (k == null) return; m.num = k;
    const old = (c.familia || []).find(x => x.id === m.id);
    if (old && old.precos) m.precos = old.precos;
    c.familia = (c.familia || []).filter(x => x.id !== m.id).concat(m);
    await db.put('clients', c); toast('Família guardada'); pn.close();
    if (!f) go('cliente/' + c.id + '/' + m.id);
  };
  const d = pn.querySelector('[data-del]');
  if (d) d.onclick = async () => {
    const n = M.clientBookings(c.id).filter(b => M.ePessoa(b, c.id, m.id)).length;
    if (!(await confirmBox(`Tirar ${m.nome} da família?` + (n ? ` As ${n} marcações dele ficam no histórico de ${c.nome}.` : ''), 'Tirar', true))) return;
    c.familia = c.familia.filter(x => x.id !== m.id); await db.put('clients', c); toast('Tirado da família'); pn.close(); go('cliente/' + c.id, true);
  };
}

// Lista de preços personalizados (cliente ou familiar): nome próprio se lhe deste um
function precosLista(pr) {
  return M.precosItens(pr).map(({ k, s, p }) => { const nm = p.nome && p.nome !== s.nome;
    return `<button class="li btnli" data-pr="${k}"><span>${h(nm ? p.nome : s.nome)}<small>${nm ? h(s.nome) + ' · ' : ''}${durTxt(p.dur || s.dur)} · normal ${eur(s.preco)}</small></span><span><b>${eur(p.preco)}</b> ›</span></button>`; }).join('');
}

// Sem preços personalizados: sugestões a partir do que fez antes («Última vez»): o valor que pagou da última vez
// em cada serviço (sem canceladas nem faltas; o valor pago se já pagou). Tocar abre o preço já preenchido para guardar.
let UV = [];
function ultimaVez(c, fid) {
  const vistos = {}; UV = [];
  M.clientBookings(c.id).filter(b => b.estado !== 'cancelada' && b.estado !== 'falta' && b.data <= todayIso())
    .sort((a, b) => (b.data + b.inicio).localeCompare(a.data + a.inicio)).forEach(b => (b.items || []).forEach((i, k) => {
      const ps = M.pesItem(b, i), s = M.service(i.serviceId);
      if (ps.clientId !== c.id || (ps.famId || null) !== (fid || null) || !s || s.zappy || vistos[s.id]) return;
      const pg = b.pago && b.pago.itens && b.pago.itens[k], preco = pg && pg.preco != null ? pg.preco : i.preco;
      if (preco == null) return;
      vistos[s.id] = 1; UV.push({ sid: s.id, preco, dur: i.dur || s.dur, nome: i.nome && i.nome !== s.nome ? i.nome : '', data: b.data });
    }));
  UV = UV.slice(0, 10);
  if (!UV.length) return '';
  return `<p class="muted">Ainda sem preços próprios. Da última vez pagou (toca para guardar como preço dela):</p>` + UV.map((u, n) => { const s = M.service(u.sid);
    return `<button class="li btnli uv" data-uv="${n}"><span>${h(u.nome || s.nome)}<small>Última vez ${h(dShort(u.data))} · ${durTxt(u.dur)} · normal ${eur(s.preco)}</small></span><span><b>${eur(u.preco)}</b> ›</span></button>`; }).join('');
}

// Preço personalizado da cliente ou de um familiar dela (fid). O nome é opcional: é o que aparece na marcação.
// sug = sugestão «Última vez» ({sid, preco, dur, nome}): abre como preço novo já preenchido.
function priceForm(c, sid, fid, sug) {
  const opts = M.services();
  if (!opts.length) { toast('Primeiro cria os serviços no Menu › Serviços'); return; }
  const dono = fid ? M.famMember(c, fid) : c; if (!dono) return;
  const pk = sid; sid = M.pkSid(pk); // pk: qual dos preços deste serviço se está a editar
  const cur = pk ? (dono.precos || {})[pk] : sug ? { preco: sug.preco, dur: sug.dur, nome: sug.nome } : null, s0 = M.service(sid || (sug && sug.sid) || opts[0].id);
  const pn = sheet(sheetHead('Preço de ' + dono.nome.split(' ')[0]) + `<div class="form">
    <div class="fld"><label for="p-s">Serviço</label><select id="p-s" ${sid ? 'disabled' : ''}>${opts.map(s => `<option value="${s.id}"${s.id === s0.id ? ' selected' : ''}>${h(s.nome)} · ${eur(s.preco)}</option>`).join('')}</select></div>
    <div class="fld"><label for="p-n">Nome nas marcações</label><input id="p-n" value="${h(cur && cur.nome ? cur.nome : s0.nome)}" placeholder="${h(s0.nome)}" autocomplete="off"><p class="hint">Podes mudar o nome só para ${h(dono.nome.split(' ')[0])}. Ex.: «Madeixas cabelo comprido».</p></div>
    <div class="row2"><div class="fld"><label for="p-v">Valor (€)</label><input id="p-v" inputmode="decimal" value="${money(cur ? cur.preco : s0.preco)}"></div><div class="fld"><label for="p-d">Duração (min)</label><input id="p-d" inputmode="numeric" value="${cur && cur.dur ? cur.dur : s0.dur}"></div></div>
    <button class="btn primary big" data-save>Guardar</button>${sid ? '<button class="btn danger-ghost" data-del>Apagar este preço</button>' : ''}</div>`);
  const q = x => pn.querySelector(x);
  let antes = s0.nome;
  q('#p-s').onchange = () => { const s = M.service(q('#p-s').value), n = q('#p-n'); q('#p-v').value = money(s.preco); q('#p-d').value = s.dur; if (!n.value.trim() || n.value.trim() === antes) n.value = s.nome; n.placeholder = s.nome; antes = s.nome; };
  q('[data-save]').onclick = async () => {
    const sv = M.service(q('#p-s').value), nm = q('#p-n').value.trim().replace(/\s+/g, ' ');
    const p = { preco: num(q('#p-v').value), dur: parseInt(q('#p-d').value, 10) || 0 };
    if (nm && nm !== sv.nome) p.nome = nm;
    dono.precos = dono.precos || {}; dono.precos[pk || M.novaPk(dono.precos, sv.id)] = p;
    await db.put('clients', c); toast('Preço guardado'); pn.close();
  };
  const d = q('[data-del]');
  if (d) d.onclick = async () => { delete dono.precos[pk]; await db.put('clients', c); toast('Preço normal'); pn.close(); };
}

// ---------- Ficha de um familiar: dados, preços dele e só as marcações dele ----------
function renderFam(el, c, fid) {
  const f = M.famMember(c, fid);
  if (!f || f.generico) { go('cliente/' + c.id, true); return; }
  const dele = p => p.clientId === c.id && p.famId === fid;
  const hist = M.clientBookings(c.id).filter(b => M.ePessoa(b, c.id, fid)), nx = hist.filter(b => b.estado !== 'cancelada' && b.estado !== 'falta' && !b.pago && b.data >= todayIso()).sort((a, b) => (a.data + a.inicio).localeCompare(b.data + b.inicio))[0];
  const gasto = hist.reduce((t, b) => t + (b.pago && b.pago.proprio ? M.valorDe(b, dele) : 0), 0), vis = hist.filter(b => b.pago).length;
  const key = c.id + '/' + fid, temPr = M.precosItens(f.precos).length > 0;
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button>
    <header class="scr-hd"><div class="ttl"><h1>${h(f.nome)}</h1><p class="sub">${f.num ? 'Nº ' + f.num + ' · ' : ''}${vis} ${vis === 1 ? 'visita' : 'visitas'}${gasto ? ' · ' + eur(gasto) + ' pagos à parte' : vis ? ' · pagamentos na ficha de ' + h(c.nome.split(' ')[0]) : ''}</p></div>
      <div class="hd-btns">${c.tel ? `<a class="icon-btn bd" href="tel:${h(c.tel.replace(/\s/g, ''))}" aria-label="Ligar a ${h(c.nome)}">${icon('phone', 20)}</a>` : ''}<button class="btn primary" data-book>Marcar</button></div></header>
    <div class="cards">
      <button class="card fam-de" data-mae><small>Família de</small><b>${h(c.nome)}${c.num ? ` <i class="cnum">nº ${c.num}</i>` : ''}</b><span>Ver ficha ›</span></button>
      ${nx ? `<button class="card next" data-bk="${nx.id}"><small>Próxima marcação</small><b>${h(dWeek(nx.data))} · ${nx.inicio}</b><span>${h(M.bServ(nx))}</span></button>` : ''}
      <section class="card"><div class="card-hd"><h3>Dados</h3><button class="link" data-edit>Editar</button></div>
        <div class="kv"><span>Notas</span><p>${h(f.notas || '—')}</p></div>
        <div class="ina-box"><small>Precisas de fórmula, observações, telemóvel e o resto? Passa a ficha completa: continua no agregado de ${h(c.nome.split(' ')[0])}.</small><button class="btn sm" data-completa>Passar a ficha completa</button></div></section>
      <section class="card"><div class="card-hd"><h3>Preços de ${h(f.nome.split(' ')[0])}</h3><button class="link" data-addpr>+ Adicionar</button></div>
        ${temPr ? precosLista(f.precos) : ultimaVez(c, fid) || `<p class="muted">Preços e nomes de serviço só para ${h(f.nome.split(' ')[0])}. Nas marcações para ele aparecem primeiro e entram sozinhos.</p>`}</section>
      ${zappyCard(c, fid)}
      <section class="card hist"><div class="card-hd"><h3>Histórico de marcações</h3><button class="btn sm primary" data-hadd>Adicionar</button></div>
        ${hist.length ? histFiltros(key, hist) + '<button class="link" data-hclr hidden>Limpar filtros</button><div data-hlist></div>' : `<p class="muted">Ainda sem marcações de ${h(f.nome.split(' ')[0])}. Toca em <b>Adicionar</b> para pôr marcações antigas.</p>`}</section>
    </div>`;
  const q = s => el.querySelector(s);
  q('[data-back]').onclick = back;
  q('[data-mae]').onclick = () => go('cliente/' + c.id);
  q('[data-book]').onclick = () => bookingForm({ clientId: c.id, famId: fid });
  q('[data-edit]').onclick = () => famForm(c, f);
  q('[data-completa]').onclick = () => passarCompleta(c, f);
  q('[data-addpr]').onclick = () => priceForm(c, null, fid);
  el.querySelectorAll('[data-uv]').forEach(x => (x.onclick = () => priceForm(c, null, fid, UV[+x.dataset.uv])));
  el.querySelectorAll('[data-pr]').forEach(x => (x.onclick = () => priceForm(c, x.dataset.pr, fid)));
  el.querySelectorAll('[data-bk]').forEach(x => (x.onclick = () => bookingActions(db.get('bookings', x.dataset.bk))));
  q('[data-hadd]').onclick = () => bookingForm({ clientId: c.id, famId: fid, passada: true });
  try { zappyLigar(el, c, fid); } catch (e) { console.error(e); }
  if (hist.length) histLigar(el, key, hist, () => renderFam(el, c, fid), null, [], dele);
}

// ---------- Histórico de marcações da ficha, com filtros ----------
const EST = { concluida: 'Concluída', confirmada: 'Confirmada', receber: 'Por receber', pre: 'Pré-marcação', falta: 'Faltou', cancelada: 'Desmarcada', desm: 'Desmarcou' };
export function estadoDe(b) {
  if (b.pago) return 'concluida';
  if (M.isDesm(b)) return 'desm';
  if (b.estado === 'cancelada' || b.estado === 'falta' || b.estado === 'pre') return b.estado;
  const t = todayIso(), now = new Date(), hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  return b.data < t || (b.data === t && b.inicio < hm) ? 'receber' : 'confirmada';
}
const hf = {}; // filtros lembrados por ficha enquanto a app está aberta
// key: id da ficha (cliente, ou «cliente/familiar»); c só na ficha da cliente com família → botões com o nome de cada um
function histFiltros(key, hist, c, membros = []) {
  const f = hf[key] || (hf[key] = { de: '', ate: '', est: '', serv: '', quem: '' });
  const servs = [...new Set(hist.flatMap(b => (b.items || []).map(i => i.nome)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
  const fam = (c && c.familia) || [], n = q => hist.filter(b => quemOk(b, q, c)).length;
  const chip = (v, t, k) => `<button class="chip${f.quem === v ? ' on' : ''}" data-quem="${v}">${h(t)} <small>${k}</small></button>`;
  // filtros fechados por defeito (sempre · todos · todos): só uma linha; tocar nela abre os campos
  return `${fam.length || membros.length ? `<div class="chips quem" role="group" aria-label="Ver por pessoa">${chip('', 'Todos', hist.length)}${chip('eu', c.nome.split(' ')[0], n('eu'))}${fam.map(x => chip(x.id, x.nome.split(' ')[0], n(x.id))).join('')}${membros.map(x => chip('c:' + x.id, x.nome.split(' ')[0], n('c:' + x.id))).join('')}</div>` : ''}
    <button class="hfsum" data-hfsum aria-expanded="${!!f.aberto}"><span data-hftxt></span><i>${f.aberto ? '▴' : 'Filtrar ›'}</i></button>
    <div class="hfil" data-hfil${f.aberto ? '' : ' hidden'}>
    <div class="row2"><div class="fld"><label for="h-de">Desde</label><input type="date" id="h-de" class="compact" data-ph="Sempre" value="${f.de}"></div>
      <div class="fld"><label for="h-ate">Até</label><input type="date" id="h-ate" class="compact" data-ph="Sempre" value="${f.ate}"></div></div>
    <div class="row2"><div class="fld"><label for="h-est">Estado</label><select id="h-est"><option value="">Todos</option>${Object.entries(EST).map(([k, l]) => `<option value="${k}"${f.est === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="fld"><label for="h-serv">Serviço</label><select id="h-serv"><option value="">Todos</option>${servs.map(x => `<option${f.serv === x ? ' selected' : ''}>${h(x)}</option>`).join('')}</select></div></div>
  </div>`;
}
// filtro «para quem»: 'eu' = a própria, id de familiar simples, ou 'c:<id>' = ficha completa do agregado
const quemP = (p, q, c) => !q || (q === 'eu' ? p.clientId === c.id && !p.famId : q.startsWith('c:') ? p.clientId === q.slice(2) : p.famId === q);
const quemOk = (b, q, c) => !q || M.pessoas(b).some(p => quemP(p, q, c));
// daqui: que pessoas interessam nesta ficha (numa marcação para várias pessoas só contam os serviços e o valor delas)
function histLigar(el, key, hist, redraw, c, membros = [], daqui = p => p.clientId === c.id || membros.some(x => x.id === p.clientId)) {
  const f = hf[key], q = s => el.querySelector(s), comFam = c && ((c.familia || []).length || membros.length);
  const meu = p => daqui(p) && quemP(p, f.quem, c || {});
  // valor: numa marcação paga, o da pessoa principal inclui os familiares simples que vieram com ela; o de um familiar diz quem pagou
  const paga = b => p => meu(p) || (!!b.pago && !!p.famId && meu(M.pagador(b, p)));
  const porQuem = b => { const L = M.pessoas(b).filter(meu); return L.length && L.every(p => p.famId) ? ' por ' + [...new Set(L.map(p => M.nomeUm(M.pagador(b, p)).split(' ')[0]))].join(' e ') : ''; };
  const inclui = b => { const L = M.pessoas(b).filter(p => !meu(p) && paga(b)(p)); return L.length ? ' · inclui ' + L.map(p => M.nomeUm(p).split(' ')[0]).join(' e ') : ''; };
  const quem = b => M.pessoas(b).filter(meu).map(p => M.nomeUm(p).split(' ')[0]).join(' + ');
  const draw = () => {
    const L = hist.filter(b => (!f.de || b.data >= f.de) && (!f.ate || b.data <= f.ate) && (!f.est || estadoDe(b) === f.est)
      && (!f.serv || (b.items || []).some(i => i.nome === f.serv && meu(M.pesItem(b, i)))) && quemOk(b, f.quem, c || {}));
    const pago = L.reduce((t, b) => t + (b.pago ? M.valorDe(b, p => meu(M.pagador(b, p))) : 0), 0); // o dinheiro de um familiar simples soma só na pessoa principal
    const on = f.de || f.ate || f.est || f.serv || f.quem;
    q('[data-hclr]').hidden = !on;
    q('[data-hftxt]').innerHTML = [f.de || f.ate ? (f.de ? 'desde ' + dShort(f.de) : '') + (f.de && f.ate ? ' ' : '') + (f.ate ? 'até ' + dShort(f.ate) : '') : 'Sempre',
      f.est ? EST[f.est] : 'todos os estados', f.serv || 'todos os serviços'].map((t, i) => i && !/^todos/.test(t) || (i === 0 && t !== 'Sempre') ? '<b>' + h(t) + '</b>' : h(t)).join(' · ');
    el.querySelectorAll('[data-quem]').forEach(x => x.classList.toggle('on', x.dataset.quem === f.quem));
    const lim = f.tudo || on ? 300 : 5; // sem filtros, só as 5 mais recentes; «Ver todas» mostra o resto
    q('[data-hlist]').innerHTML = (L.length ? L.slice(0, lim).map(b => { const e = estadoDe(b); return `<button class="hrow" data-bk="${b.id}">
        <span class="hd"><b>${h(dShort(b.data))}</b><small>${b.inicio}</small></span>
        <span class="hs">${comFam ? `<i class="quem${b.famId || b.clientId !== c.id ? ' f' : ''}">${h(quem(b))}</i>` : ''}${h(M.servDe(b, meu) || '—')}${b.pago && b.pago.em ? `<small>Pago${h(porQuem(b))} ${h(dShort(b.pago.dia || iso(new Date(b.pago.em))))} · ${h(b.pago.metodo || '')}${h(inclui(b))}</small>` : ''}</span>
        <span class="hv"><b>${eur(M.valorDe(b, paga(b)))}</b><small class="est e-${e}">${EST[e]}</small></span></button>`; }).join('')
      : `<p class="muted">Nenhuma marcação${on ? ' com estes filtros' : ''}.</p>`)
      + (!on && L.length > 5 ? `<button class="link" data-htudo>${f.tudo ? 'Ver só as 5 mais recentes' : 'Ver todas (' + L.length + ')'}</button>` : '')
      + (L.length ? `<div class="li tot"><span>${L.length} ${L.length === 1 ? 'marcação' : 'marcações'}</span><span>${pago ? eur(pago) + ' pagos' : ''}</span></div>` : '');
    const ht = q('[data-htudo]'); if (ht) ht.onclick = () => { f.tudo = !f.tudo; draw(); };
    q('[data-hlist]').querySelectorAll('[data-bk]').forEach(x => (x.onclick = () => bookingActions(db.get('bookings', x.dataset.bk))));
  };
  [['#h-de', 'de'], ['#h-ate', 'ate'], ['#h-est', 'est'], ['#h-serv', 'serv']].forEach(([s, k]) => { const i = q(s); if (i) i.addEventListener('change', () => { f[k] = i.value; draw(); }); });
  el.querySelectorAll('[data-quem]').forEach(x => (x.onclick = () => { f.quem = x.dataset.quem; draw(); }));
  const abreF = v => { f.aberto = v; q('[data-hfil]').hidden = !v; q('[data-hfsum] i').textContent = v ? '▴' : 'Filtrar ›'; q('[data-hfsum]').setAttribute('aria-expanded', v); };
  q('[data-hfsum]').onclick = () => abreF(!f.aberto);
  fora([q('[data-hfil]'), q('[data-hfsum]'), q('[data-hclr]')], () => f.aberto, () => abreF(false)); // filtros já se aplicam ao mudar
  q('[data-hclr]').onclick = () => { hf[key] = { de: '', ate: '', est: '', serv: '', quem: '', aberto: f.aberto }; redraw(); enhanceDates(el); };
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

// ---------- Histórico da Zappy (na ficha da cliente; na do familiar só as linhas que lhe deste) ----------
// Uma visita com vários serviços (z.itens) pode ser desdobrada numa linha por serviço; cada linha pode ser
// passada para um familiar (z.famId) e aparece também na ficha dele. O + já abre a marcação para essa pessoa.
const zvalor = z => (z.preco != null && z.preco !== '' ? (typeof z.preco === 'number' ? eur(z.preco) : h(z.preco)) : '');
function zappyCard(c, fid) {
  const all = (c.zappy && c.zappy.hist) || [];
  const zh = zappyOrdem(all).filter(x => !fid || x.z.famId === fid);
  if (!zh.length) return '';
  const fam = c.familia || [], nf = zh.filter(x => x.z.feito).length;
  const quem = z => { const f = z.famId && M.famMember(c, z.famId); return f ? f.nome.split(' ')[0] : c.nome.split(' ')[0]; };
  const sel = (z, i) => `<select class="zquem" data-zquem="${i}" aria-label="Para quem"><option value="">${h(c.nome.split(' ')[0])}</option>${fam.map(f => `<option value="${f.id}"${z.famId === f.id ? ' selected' : ''}>${h(f.nome.split(' ')[0])}</option>`).join('')}</select>`;
  const porPassar = zh.filter(x => !x.z.feito).length;
  // recolhido numa linha; só abre ao tocar (lembra-se enquanto a app está aberta)
  return `<details class="card zappy zfold" data-zfold="${c.id + '/' + (fid || '')}"${zAberto[c.id + '/' + (fid || '')] ? ' open' : ''}><summary><b>Histórico da Zappy</b><small>${zh.length} ${zh.length === 1 ? 'marcação' : 'marcações'}${porPassar ? ' · ' + porPassar + ' por passar' : ''}</small><i>›</i></summary>
    <div class="card-hd zf-hd"><span></span><span class="row-btns">${porPassar > 1 ? '<button class="btn sm" data-zsel>Selecionar</button>' : ''}${fid ? '' : `<button class="icon-btn sm" data-zdel="hist" aria-label="Apagar histórico da Zappy">${icon('trash', 18)}</button>`}</span></div>
    <p class="muted">${fid ? `Marcações da Zappy que passaste para ${h(quem({ famId: fid }))} na ficha de ${h(c.nome)}` : 'Marcações passadas e futuras da Zappy'}${nf ? ` · ${nf} de ${zh.length} já na app` : ''}. Toca em <b>+</b> para a passares para a app: as futuras vão para a agenda, as passadas para o histórico.${!fid && fam.length ? ' Se uma visita tem serviços de várias pessoas, toca em <b>Desdobrar</b> e escolhe para quem é cada um.' : ''}</p>
    <div class="zhist">${zh.map(({ z, i, fut }) => { const n = (z.itens || []).length;
      return `<div class="zrow${z.feito ? ' done' : ''}${fut ? ' fut' : ''}">${z.feito ? '' : `<label class="zchk"><input type="checkbox" data-zchk="${i}" aria-label="Selecionar ${h(z.data ? dShort(z.data) : '')}"></label>`}<span class="hd"><b>${h(z.data ? dShort(z.data) : '—')}</b><small>${h(z.hora || '')}</small></span>
      <span class="hs">${h(z.servico || '—')}${z.notas ? `<small class="znota">${h(z.notas)}</small>` : ''}${fut ? '<small class="zfut">Futura</small>' : ''}
        ${!fid && fam.length && !z.feito ? `<span class="zpara">Para ${sel(z, i)}</span>` : z.famId && !fid ? `<small class="zpara-t">Para ${h(quem(z))}</small>` : ''}
        ${!z.feito && n > 1 ? `<button class="link zsplit" data-zsplit="${i}">Desdobrar em ${n}</button>` : ''}</span>
      <span class="hv"><b>${zvalor(z)}</b><small>${h(z.estado || '')}</small></span>${z.feito ? `<span class="zok" title="Já está na app">${icon('check', 16)}</span>` : `<button class="icon-btn sm zadd" data-zadd="${i}" aria-label="Passar para a app">+</button>`}</div>`; }).join('')}</div>
    <div class="zbar" data-zbar hidden><button class="link" data-zall>Todas</button><span data-zn>0 selecionadas</span><button class="btn sm primary" data-zgo disabled>Passar para a app</button></div></details>`;
}
const zAberto = {};
function zappyLote(c, idx) {
  const hist = c.zappy.hist, rows = idx.map(i => ({ i, z: hist[i], fut: zFutura(hist[i]) })), nP = rows.filter(r => !r.fut).length, nF = rows.length - nP;
  const fams = [...new Set(rows.map(r => r.z.famId && M.famMember(c, r.z.famId) ? r.z.famId : ''))], famId = fams.length === 1 ? fams[0] || null : null;
  const pr = M.precosDe(c.id, famId), meus = M.precosItens(pr);
  const byCat = {}; M.services().forEach(s => (byCat[s.cat || 'Outros'] = byCat[s.cat || 'Outros'] || []).push(s));
  const opts = '<option value="">Escolher serviço…</option>' + (meus.length ? `<optgroup label="Preços personalizados">${meus.map(({ k, s, p }) => `<option value="${k}">${h((p.nome || s.nome) + ' · ' + eur(p.preco))}</option>`).join('')}</optgroup>` : '')
    + Object.keys(byCat).map(k => `<optgroup label="${h(k)}">${byCat[k].map(s => `<option value="${s.id}|n">${h(s.nome)}</option>`).join('')}</optgroup>`).join('') + '<option value="_outro">Outro (escrever)…</option>';
  const pn = sheet(sheetHead('Passar ' + rows.length + ' para a app') + `<div class="form">
    <p class="muted">${[nP ? nP + (nP === 1 ? ' marcação passada vai' : ' marcações passadas vão') + ' para o histórico' : '', nF ? nF + (nF === 1 ? ' futura vai' : ' futuras vão') + ' para a agenda' : ''].filter(Boolean).join(' e ')}, cada uma no seu dia e hora, todas com este serviço e valor. A nota da Zappy de cada uma fica nas notas.</p>
    <div class="fld"><label for="zl-s">Serviço</label><select id="zl-s">${opts}</select></div>
    <div class="fld" data-zlnome hidden><label for="zl-n">Nome do serviço</label><input id="zl-n" placeholder="Nome do serviço"></div>
    <div class="row2"><div class="fld"><label for="zl-v">Valor (€) de cada</label><input id="zl-v" inputmode="decimal" placeholder="0,00"></div>
      <div class="fld"><label for="zl-d">Duração (min)</label><input id="zl-d" inputmode="numeric" value="30"></div></div>
    ${nP ? `<div class="fld"><label for="zl-e">Estado das passadas</label><select id="zl-e"><option value="concluida">Concluída (pagou)</option><option value="receber">Concluída, por receber</option><option value="falta">Faltou</option><option value="cancelada">Desmarcada</option></select></div>
    <div class="fld" data-zlpag><label for="zl-m">Pagamento</label><select id="zl-m">${M.METODOS.map(m => `<option>${m}</option>`).join('')}</select></div>` : ''}
    <button class="btn primary big" data-zlok>Passar ${rows.length} para a app</button></div>`);
  const q = x => pn.querySelector(x);
  q('#zl-s').onchange = () => {
    const v = q('#zl-s').value, [k, n] = v.split('|'), id = M.pkSid(k), s = M.service(id);
    q('[data-zlnome]').hidden = v !== '_outro';
    if (s) { const p = n === 'n' ? M.priceFor(null, id) : M.priceFor(c.id, id, famId, k); q('#zl-v').value = money(p.preco); q('#zl-d').value = p.dur || s.dur || 30; }
  };
  const e = q('#zl-e'); if (e) e.onchange = () => { q('[data-zlpag]').hidden = e.value !== 'concluida'; };
  q('[data-zlok]').onclick = async () => {
    const v = q('#zl-s').value, [k, n] = v.split('|'), id = M.pkSid(k), s = M.service(id);
    const nome = v === '_outro' ? q('#zl-n').value.trim() : s ? ((n !== 'n' && pr[k] && pr[k].nome) || s.nome) : '';
    if (!nome) { toast('Escolhe o serviço'); return; }
    const preco = num(q('#zl-v').value), dur = Math.max(5, parseInt(q('#zl-d').value, 10) || 30), est = e ? e.value : 'concluida', met = q('#zl-m') ? q('#zl-m').value : '';
    for (const r of rows) {
      const z = r.z, nota = 'Zappy: ' + [z.servico, zvalor(z), z.estado].filter(x => x && !/por indicar/.test(x)).join(' · ') + (z.notas ? '\n' + z.notas : '');
      const b = { data: z.data, inicio: z.hora || '10:00', clientId: c.id, famId: z.famId && M.famMember(c, z.famId) ? z.famId : null, items: [{ serviceId: s ? id : '', nome, dur, preco }], notas: nota };
      if (r.fut) b.estado = 'marcada';
      else {
        b.estado = est === 'falta' || est === 'cancelada' ? est : 'marcada'; b.manual = true;
        if (est === 'concluida') b.pago = { metodo: met, itens: [{ nome, preco }], desconto: 0, total: preco, em: b.data + 'T' + b.inicio + ':00', manual: true };
      }
      await db.put('bookings', b);
    }
    const cc = M.client(c.id); rows.forEach(r => { if (cc.zappy.hist[r.i]) cc.zappy.hist[r.i].feito = true; }); await db.put('clients', cc);
    pn.close(); toast(rows.length + (rows.length === 1 ? ' marcação passada' : ' marcações passadas') + ' para a app');
  };
}
function zappyLigar(el, c, fid) {
  el.querySelectorAll('[data-zfold]').forEach(d => { d.addEventListener('toggle', () => (zAberto[d.dataset.zfold] = d.open)); fora(d, () => d.open, () => (d.open = false)); });
  // Selecionar várias: escolhes as linhas, dizes o serviço e o valor uma vez, e passam todas para a app
  const bs = el.querySelector('[data-zsel]'), card = bs && bs.closest('.card'); // a ficha pode ter duas caixas da Zappy (dados e histórico)
  if (card && bs) {
    const chks = () => [...card.querySelectorAll('[data-zchk]')], marc = () => chks().filter(x => x.checked);
    const conta = () => { const n = marc().length; card.querySelector('[data-zn]').textContent = n + (n === 1 ? ' selecionada' : ' selecionadas'); card.querySelector('[data-zgo]').disabled = !n; card.querySelector('[data-zall]').textContent = n === chks().length ? 'Nenhuma' : 'Todas'; };
    bs.onclick = () => { const on = card.classList.toggle('sel'); bs.textContent = on ? 'Cancelar' : 'Selecionar'; card.querySelector('[data-zbar]').hidden = !on; if (!on) chks().forEach(x => (x.checked = false)); conta(); };
    card.addEventListener('change', e => { if (e.target.matches('[data-zchk]')) conta(); });
    card.querySelector('[data-zall]').onclick = () => { const all = marc().length !== chks().length; chks().forEach(x => (x.checked = all)); conta(); };
    card.querySelector('[data-zgo]').onclick = () => zappyLote(c, marc().map(x => +x.dataset.zchk));
  }
  el.querySelectorAll('[data-zadd]').forEach(x => (x.onclick = () => {
    const i = +x.dataset.zadd, z = c.zappy.hist[i], fut = zFutura(z);
    const nota = 'Zappy: ' + [z.servico, zvalor(z), z.estado].filter(v => v && !/por indicar/.test(v)).join(' · ') + (z.notas ? '\n' + z.notas : '');
    bookingForm({ clientId: c.id, famId: z.famId && M.famMember(c, z.famId) ? z.famId : null, data: z.data, inicio: z.hora || '', passada: !fut, notas: nota, onSave: async () => {
      const cc = M.client(c.id); if (cc && cc.zappy && cc.zappy.hist && cc.zappy.hist[i]) { cc.zappy.hist[i].feito = true; await db.put('clients', cc); }
    } });
  }));
  el.querySelectorAll('[data-zquem]').forEach(x => (x.onchange = async () => {
    const z = c.zappy.hist[+x.dataset.zquem]; if (x.value) z.famId = x.value; else delete z.famId;
    await db.put('clients', c); toast(x.value ? 'Passa para a ficha de ' + M.famMember(c, x.value).nome : 'Fica na ficha de ' + c.nome);
  }));
  el.querySelectorAll('[data-zsplit]').forEach(x => (x.onclick = async () => {
    const i = +x.dataset.zsplit, z = c.zappy.hist[i], its = z.itens;
    if (!(await confirmBox(`Desdobrar ${dShort(z.data)} em ${its.length} linhas, uma por serviço? Depois escolhes para quem é cada uma.`, 'Desdobrar'))) return;
    const extra = (z.notas || '').split('\n').slice(1).join('\n');
    const novas = its.map((t, k) => { const r = { data: z.data, hora: t.hora || z.hora, estado: z.estado, servico: t.servico, preco: t.preco, de: z.servico }; if (extra && k === 0) r.notas = extra; if (z.famId) r.famId = z.famId; return r; });
    c.zappy.hist.splice(i, 1, ...novas);
    await db.put('clients', c); toast('Desdobrada em ' + novas.length);
  }));
}

// ---------- Fundir duas fichas duplicadas ----------
// Escolhes a outra ficha, depois qual fica. A que fica recebe as marcações, família, preços, fórmulas,
// observações e Zappy da outra; nos dados (nome, telemóvel, nº…) ganha a que fica e só se aproveita da outra o que lhe falta.
const telD = t => String(t || '').replace(/\D/g, '').slice(-9);
function fundirEscolher(c) {
  const parecidas = M.clients().filter(x => x.id !== c.id && (norm(x.nome) === norm(c.nome) || (telD(c.tel).length === 9 && telD(x.tel) === telD(c.tel))
    || norm(x.nome).split(' ')[0] === norm(c.nome).split(' ')[0] && norm(x.nome).split(' ').pop() === norm(c.nome).split(' ').pop()));
  const linha = x => `<button class="row" data-fx="${x.id}"><span><b>${h(x.nome)}${x.num ? ` <i class="cnum">nº ${x.num}</i>` : ''}${x.provisoria ? ' <i class="cnum prv">provisória</i>' : ''}</b><small>${h(x.tel || 'Sem telemóvel')} · ${((n) => n + (n === 1 ? ' marcação' : ' marcações'))(M.clientBookings(x.id).length)}</small></span>${icon('right', 18)}</button>`;
  const pn = sheet(sheetHead('Fundir ' + c.nome + ' com…') + `<div class="form">
    <p class="muted">Escolhe a ficha duplicada. No passo seguinte escolhes qual das duas fica.</p>
    ${parecidas.length ? `<h3 class="sub-h">Parecidas</h3><div class="list">${parecidas.map(linha).join('')}</div>` : ''}
    <label class="search">${icon('search', 18)}<input type="search" placeholder="Procurar por nome, telemóvel ou nº" data-fq aria-label="Procurar a outra ficha"></label>
    <div class="list" data-fl></div></div>`);
  const fl = pn.querySelector('[data-fl]');
  pn.querySelector('[data-fq]').oninput = e => { const v = e.target.value.trim(); fl.innerHTML = v ? M.searchClients(v).filter(x => x.id !== c.id).slice(0, 30).map(linha).join('') || '<p class="muted" style="padding:10px">Nenhuma ficha.</p>' : ''; };
  pn.addEventListener('click', e => { const r = e.target.closest('[data-fx]'); if (r) { pn.close(); fundirConfirmar(c, M.client(r.dataset.fx)); } });
}
function fundirConfirmar(a, b) {
  const nA = M.clientBookings(a.id).length, nB = M.clientBookings(b.id).length;
  const cartao = (x, n, v) => `<label class="fus-op"><input type="radio" name="fica" value="${v}"${v === 'a' ? ' checked' : ''}><span><b>${h(x.nome)}</b><small>${x.num ? 'Nº ' + x.num + ' · ' : ''}${h(x.tel || 'sem telemóvel')}</small><small>${n} ${n === 1 ? 'marcação' : 'marcações'}${(x.familia || []).length ? ' · ' + x.familia.length + ' na família' : ''}${x.provisoria ? ' · provisória' : ''}</small></span></label>`;
  const pn = sheet(sheetHead('Fundir fichas') + `<div class="form">
    <p class="muted">Qual fica? A outra é apagada, mas tudo o que tem passa para esta: marcações, família, preços, fórmulas, observações e Zappy. Nos dados (nome, telemóvel, nº, disponibilidade) ficam os da ficha escolhida; da outra só entra o que faltar.</p>
    <div class="fus">${cartao(a, nA, 'a')}${cartao(b, nB, 'b')}</div>
    <button class="btn primary big" data-fok>Fundir</button></div>`);
  pn.querySelector('[data-fok]').onclick = async () => {
    const fica = pn.querySelector('input[name=fica]:checked').value === 'a' ? a : b, sai = fica === a ? b : a;
    if (!(await confirmBox(`Fundir ${sai.nome}${sai.num ? ' (nº ' + sai.num + ')' : ''} em ${fica.nome}${fica.num ? ' (nº ' + fica.num + ')' : ''}? A ficha ${sai.num ? 'nº ' + sai.num : 'de ' + sai.nome} deixa de existir. Não dá para desfazer.`, 'Fundir', true))) return;
    pn.close();
    const n = await fundir(fica, sai);
    toast(`Fichas fundidas: ${fica.nome}${n ? ' com mais ' + n + (n === 1 ? ' marcação' : ' marcações') : ''}`);
    go('cliente/' + fica.id, true);
  };
}
async function fundir(k, o) {
  k = M.client(k.id); o = M.client(o.id);
  const junta = (x, y) => { x = (x || '').trim(); y = (y || '').trim(); return !y || x.includes(y) ? x : !x || y.includes(x) ? y : x + '\n\n' + y; };
  for (const f of ['nome', 'tel', 'disp']) if (!k[f] && o[f]) k[f] = o[f];
  if (!k.num && o.num) k.num = o.num;
  k.obs = junta(k.obs, o.obs);
  k.formula = junta(k.formula, o.formula);
  k.formulas = (k.formulas || []).concat(o.formulas || []).sort((x, y) => (y.data || '').localeCompare(x.data || ''));
  const ids = new Set((k.familia || []).map(f => f.id));
  k.familia = (k.familia || []).concat((o.familia || []).filter(f => !ids.has(f.id)));
  k.precos = Object.assign({}, o.precos || {}, k.precos || {});
  if (o.criada && (!k.criada || o.criada < k.criada)) k.criada = o.criada;
  k.provisoria = !!(k.provisoria && o.provisoria) || undefined; if (!k.provisoria) delete k.provisoria;
  if (k.inativaManual && !o.inativaManual) delete k.inativaManual;
  if (o.zappy) {
    const z = k.zappy || {}, ch = x => [x.data, x.hora, x.servico].join('|'), tem = new Set((z.hist || []).map(ch));
    k.zappy = { obs: junta(z.obs, o.zappy.obs), hist: (z.hist || []).concat((o.zappy.hist || []).filter(x => !tem.has(ch(x)))) };
    if (!k.zappy.obs) delete k.zappy.obs; if (!k.zappy.hist.length) delete k.zappy.hist; if (!k.zappy.obs && !k.zappy.hist) delete k.zappy;
  }
  // orçamentos guardados (máx. 20, os mais recentes), blacklist e pedidos na lista de espera
  if ((o.orcs || []).length) k.orcs = (k.orcs || []).concat(o.orcs).sort((x, y) => (y.em || '').localeCompare(x.em || '')).slice(0, 20);
  if (o.blacklist && !k.blacklist) k.blacklist = o.blacklist;
  for (const e of db.all('espera').filter(x => x.clientId === o.id)) { e.clientId = k.id; await db.put('espera', e); }
  if (!k.agregado && o.agregado && o.agregado !== k.id) k.agregado = o.agregado;
  if (k.agregado === o.id) delete k.agregado;
  for (const x of M.completas(o.id)) if (x.id !== k.id) { x.agregado = k.id; await db.put('clients', x); }
  const bs = M.clientBookings(o.id);
  for (const b of bs) { M.trocaPessoa(b, p => p.clientId === o.id && { clientId: k.id, famId: p.famId }); await db.put('bookings', b); }
  await db.del('clients', o.id);
  await db.put('clients', k);
  return bs.length;
}

// ---------- Família / agregado na ficha ----------
// Cliente principal: familiares simples (só nome, nº, notas e preços) e fichas completas juntas a ela.
// Ficha completa do agregado: é uma cliente normal; aqui mostra de que agregado é e quem mais está nele.
function familiaCard(c) {
  const chipF = (hd, f) => `<button class="chip" data-famgo="cliente/${hd.id}/${f.id}">${h(f.nome)}${f.num ? ` <i class="cnum">nº ${f.num}</i>` : ''}</button>`;
  const chipC = x => `<button class="chip completa" data-famgo="cliente/${x.id}">${h(x.nome)}${x.num ? ` <i class="cnum">nº ${x.num}</i>` : ''}</button>`;
  if (c.agregado && M.cabeca(c) !== c) {
    const hd = M.cabeca(c), outros = M.completas(hd.id).filter(x => x.id !== c.id);
    return `<section class="card"><div class="card-hd"><h3>Agregado</h3><button class="link" data-sair>Sair do agregado</button></div>
      <p class="muted">Ficha completa no agregado de <b>${h(hd.nome)}</b>. Funciona como as outras fichas; no histórico de ${h(hd.nome.split(' ')[0])} aparecem também as marcações desta.</p>
      <div class="chips">${chipC(hd)}${(hd.familia || []).map(f => chipF(hd, f)).join('')}${outros.map(chipC).join('')}</div></section>`;
  }
  const mem = M.completas(c.id), fam = c.familia || [];
  return `<section class="card fam-mini"><div class="card-hd"><h3>Família</h3><button class="link" data-addfam>+ Adicionar</button></div>
    ${fam.length || mem.length ? `<div class="chips">${fam.map(f => chipF(c, f)).join('')}${mem.map(chipC).join('')}</div>${mem.length ? '<p class="hint">Com contorno: ficha completa.</p>' : ''}` : ''}
    <button class="link ina-lnk" data-juntar>Juntar com outra ficha</button></section>`;
}
function familiaLigar(el, c) {
  el.querySelectorAll('[data-famgo]').forEach(x => (x.onclick = () => go(x.dataset.famgo)));
  const q = s => el.querySelector(s);
  if (q('[data-addfam]')) q('[data-addfam]').onclick = () => famForm(c);
  // um só botão: primeiro pergunta em que sentido se juntam
  if (q('[data-juntar]')) q('[data-juntar]').onclick = () => {
    const n = c.nome.split(' ')[0], pn = sheet(sheetHead('Juntar com outra ficha') + `<div class="form"><p class="muted">As duas fichas continuam completas. Muda só quem é a pessoa principal da família.</p>
      <button class="btn big" data-ca>${h(n)} é a principal</button><button class="btn big" data-la>A outra pessoa é a principal</button></div>`);
    pn.querySelector('[data-ca]').onclick = () => { pn.close(); outraEntra(); };
    pn.querySelector('[data-la]').onclick = () => { pn.close(); estaEntra(); };
  };
  const outraEntra = () => escolherFicha('Juntar ao agregado de ' + c.nome.split(' ')[0], 'Escolhe a ficha que entra no agregado de ' + c.nome + '.', c, x => juntarAgregado(x, c));
  const estaEntra = () => escolherFicha('Juntar ' + c.nome.split(' ')[0] + ' a…', 'Escolhe uma pessoa do agregado a que ' + c.nome + ' vai pertencer.', c, x => juntarAgregado(c, x));
  if (q('[data-sair]')) q('[data-sair]').onclick = async () => {
    const hd = M.cabeca(c);
    if (!(await confirmBox(`Tirar ${c.nome} do agregado de ${hd.nome}? A ficha e as marcações dela ficam iguais.`, 'Sair do agregado'))) return;
    delete c.agregado; await db.put('clients', c); toast(c.nome + ' saiu do agregado');
  };
}
function escolherFicha(titulo, texto, c, feito) {
  const linha = x => `<button class="row" data-fx="${x.id}"><span><b>${h(x.nome)}${x.num ? ` <i class="cnum">nº ${x.num}</i>` : ''}</b><small>${h(x.tel || 'Sem telemóvel')}${x.agregado && M.cabeca(x) !== x ? ' · agregado de ' + h(M.cabeca(x).nome) : ''}</small></span>${icon('right', 18)}</button>`;
  const pn = sheet(sheetHead(titulo) + `<div class="form"><p class="muted">${h(texto)}</p>
    <label class="search">${icon('search', 18)}<input type="search" placeholder="Procurar por nome, telemóvel ou nº" data-fq aria-label="Procurar ficha" autofocus></label><div class="list" data-fl></div></div>`);
  const fl = pn.querySelector('[data-fl]');
  pn.querySelector('[data-fq]').oninput = e => { const v = e.target.value.trim(); fl.innerHTML = v ? M.searchClients(v).filter(x => x.id !== c.id).slice(0, 30).map(linha).join('') || '<p class="muted" style="padding:10px">Nenhuma ficha.</p>' : ''; };
  pn.addEventListener('click', e => { const r = e.target.closest('[data-fx]'); if (r) { pn.close(); feito(M.client(r.dataset.fx)); } });
}
// Junta a ficha x ao agregado de quem (se quem já está num agregado, vai para esse). Os familiares simples de x
// passam para a cliente principal, com as marcações; as fichas completas que estavam com x vêm também.
async function juntarAgregado(x, quem) {
  const hd = M.cabeca(quem);
  if (hd.id === x.id || M.cabeca(x).id === hd.id) { toast(x.nome + ' já está neste agregado'); return; }
  const fs = x.familia || [], ms = M.completas(x.id);
  if (!(await confirmBox(`Juntar ${x.nome} ao agregado de ${hd.nome}?` + (fs.length ? ` Os familiares de ${x.nome.split(' ')[0]} (${fs.map(f => f.nome).join(', ')}) passam também para lá.` : '') + ` A ficha de ${x.nome.split(' ')[0]} continua completa e igual.`, 'Juntar'))) return;
  if (fs.length) {
    const ids = new Set(fs.map(f => f.id));
    for (const b of M.clientBookings(x.id).filter(b => M.pessoas(b).some(p => ids.has(p.famId)))) { M.trocaPessoa(b, p => ids.has(p.famId) && { clientId: hd.id, famId: p.famId }); await db.put('bookings', b); }
    const zm = ((x.zappy && x.zappy.hist) || []).filter(z => ids.has(z.famId));
    if (zm.length) { x.zappy.hist = x.zappy.hist.filter(z => !ids.has(z.famId)); hd.zappy = hd.zappy || {}; hd.zappy.hist = (hd.zappy.hist || []).concat(zm); }
    for (const e of db.all('espera').filter(e => e.clientId === x.id && ids.has(e.famId))) { e.clientId = hd.id; await db.put('espera', e); }
    hd.familia = (hd.familia || []).concat(fs); x.familia = [];
    await db.put('clients', hd);
  }
  for (const m of ms) { m.agregado = hd.id; await db.put('clients', m); }
  x.agregado = hd.id; await db.put('clients', x);
  toast(x.nome + ' juntou-se ao agregado de ' + hd.nome);
}
// Familiar simples → ficha completa: passa a cliente normal (mesmo nº, notas vão para observações, preços, marcações
// e linhas da Zappy dele), e fica no agregado da cliente principal.
async function passarCompleta(c, f) {
  if (!(await confirmBox(`Passar ${f.nome} a ficha completa? Fica com fórmula, observações, telemóvel e tudo o resto, aparece na lista de clientes e continua no agregado de ${c.nome}.`, 'Passar a ficha completa'))) return;
  const bs = M.clientBookings(c.id).filter(b => M.ePessoa(b, c.id, f.id));
  const zm = ((c.zappy && c.zappy.hist) || []).filter(z => z.famId === f.id).map(z => { const r = Object.assign({}, z); delete r.famId; return r; });
  const datas = bs.map(b => b.data).sort();
  c.familia = (c.familia || []).filter(x => x.id !== f.id);
  if (zm.length) c.zappy.hist = c.zappy.hist.filter(z => z.famId !== f.id);
  await db.put('clients', c);
  const n = await db.put('clients', { num: f.num, nome: f.nome, tel: '', disp: '', obs: f.notas || '', formula: '', formulas: [], familia: [], precos: f.precos || {},
    criada: datas[0] || todayIso(), agregado: c.id, ...(zm.length ? { zappy: { hist: zm } } : {}) });
  for (const b of bs) { M.trocaPessoa(b, p => p.clientId === c.id && p.famId === f.id && { clientId: n.id, famId: null }); await db.put('bookings', b); }
  for (const e of db.all('espera').filter(e => e.clientId === c.id && e.famId === f.id)) { e.clientId = n.id; e.famId = null; await db.put('espera', e); }
  toast(f.nome + ' tem agora ficha completa');
  go('cliente/' + n.id, true);
}
