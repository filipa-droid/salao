// Nova marcação / editar marcação / bloquear agenda
import * as db from './db.js';
import * as M from './model.js';
import { newClientForm, renderFicha } from './clientes.js';
import { depoisDeMarcar } from './espera.js';
import { go } from './app.js';
import { enhanceDates, h, icon, sheet, sheetHead, toast, todayIso, addIso, parse, iso, addDays, toMin, toHM, dLong, durTxt, money, num, eur, norm, confirmBox, aoGuardar } from './util.js';

function timeOpts(sel, incEnd) {
  const s = db.settings(); let o = '';
  for (let m = 0; m < 24 * 60 + (incEnd ? 1 : 0); m += 5) o += `<option${toHM(m) === sel ? ' selected' : ''}>${toHM(m)}</option>`;
  if (sel && !o.includes(`>${sel}<`)) o = `<option selected>${sel}</option>` + o;
  return o;
}
// põe uma hora na lista, mesmo que não seja de 5 em 5 minutos
function poeHora(s, hm) { if (![...s.options].some(o => o.value === hm)) s.add(new Option(hm), 0); s.value = hm; }
// Lista de serviços: primeiro os preços personalizados da cliente (se tiver), depois a tabela normal
function servOpts(sel, clientId, famId) {
  const c = clientId && M.client(clientId), pr = M.precosDe(clientId, famId), quem = famId ? M.famMember(c, famId) : c;
  const meus = M.precosItens(pr);
  let marcado = false;
  // na tabela normal, um serviço que ela tem com preço próprio leva «|n»: escolhido daí entra o preço normal
  const op = (s, txt, normal) => { const v = s.id + (normal && pr[s.id] ? '|n' : ''), on = !marcado && v === sel; if (on) marcado = true; return `<option value="${v}"${on ? ' selected' : ''}>${h(txt)}</option>`; };
  const pers = meus.length ? `<optgroup label="${h('Preços de ' + quem.nome.split(' ')[0])}">${meus.map(({ k, s, p }) => { const on = !marcado && k === sel; if (on) marcado = true; return `<option value="${k}"${on ? ' selected' : ''}>${h((p.nome || s.nome) + ' · ' + eur(p.preco))}</option>`; }).join('')}</optgroup>` : '';
  const byCat = {};
  M.services().forEach(s => (byCat[s.cat || 'Outros'] = byCat[s.cat || 'Outros'] || []).push(s));
  const zs = sel && !marcado && M.service(sel); // serviço da Zappy (escondido) de uma marcação importada
  const zap = zs && zs.zappy ? `<optgroup label="Serviço da Zappy"><option value="${zs.id}" selected>${h(zs.nome)}</option></optgroup>` : '';
  return '<option value="">Escolher serviço…</option>' + zap + pers + Object.keys(byCat).map(k => `<optgroup label="${h(k)}">${byCat[k].map(s => op(s, s.nome, true)).join('')}</optgroup>`).join('') + `<option value="_outro"${sel === '_outro' ? ' selected' : ''}>Outro (escrever)…</option>`;
}

// Ficha da cliente por cima do formulário (sem sair da marcação que estás a editar)
function verFicha(id, fid) {
  const pn = sheet(sheetHead('Ficha da cliente') + '<div class="ficha-sh"></div>', { wide: true });
  const box = pn.querySelector('.ficha-sh');
  const draw = () => { renderFicha(box, [id, fid && fid !== M.FAM && M.famMember(M.client(id), fid) ? fid : undefined]); box.querySelectorAll('.back,[data-book],[data-provok]').forEach(x => x.remove()); enhanceDates(box); };
  draw();
  const un = db.onChange(() => { if (box.isConnected) draw(); else un(); });
}

export function bookingForm({ data, inicio, clientId, famId, edit, passada, notas, onSave, copia, serieTodas, itens } = {}) {
  // copia: nova marcação igual a outra (pessoa, serviços, valores, duração, notas); escolhes o dia e a hora
  if (copia) { const c = JSON.parse(JSON.stringify(copia)); data = data || c.data; inicio = inicio || c.inicio; clientId = c.clientId; famId = c.famId || null; notas = c.notas || ''; copia = c.items || []; }
  // passada: adicionar à mão uma marcação que já aconteceu (fica logo concluída, faltou ou desmarcada)
  const b = edit ? JSON.parse(JSON.stringify(edit)) : { data: data || (passada ? addIso(todayIso(), -1) : todayIso()), inicio: inicio || '', clientId: clientId || null, famId: famId || null, items: [], estado: 'marcada', notas: notas || '' };
  if (copia) b.items = copia.map(i => ({ serviceId: i.serviceId || '', pk: i.pk, nome: i.nome, dur: i.dur, preco: i.preco, desl: i.desl, cid: i.cid, fid: i.fid })).map(i => { for (const k of ['pk', 'desl', 'cid', 'fid']) if (i[k] == null || i[k] === '') delete i[k]; return i; });
  // itens: serviços já escolhidos (ex.: o que a cliente da lista de espera quer); o valor entra ao abrir, com os preços dela
  if (itens && itens.length && !edit && !copia) b.items = itens.map(i => ({ serviceId: i.serviceId || '', nome: i.nome, dur: +i.dur || 30, preco: 0 }));
  if (!b.items.length) b.items.push({ serviceId: '', nome: '', dur: 30, preco: 0 });
  const est0 = b.estado, data0 = edit && (db.get('bookings', edit.id) || edit).data; // como estava ao abrir
  const st = { rep: '', ate: addIso(b.data, 91) };
  // marcação já paga: tudo editável (pessoa, serviços, valores, duração, dia); a data do pagamento não muda
  const pg = edit && edit.pago, somaIt = () => b.items.reduce((t, i) => t + (+i.preco || 0), 0);
  const mets = pg ? [...new Set([...M.METODOS, pg.metodo].filter(Boolean))] : [];
  const pn = sheet(sheetHead(edit ? 'Editar marcação' : passada ? 'Adicionar marcação anterior' : copia ? 'Copiar marcação' : 'Nova marcação') + `<div class="form">
    ${edit || passada ? '' : '<button class="btn sm ghost" data-goblock>Bloquear agenda</button>'}
    <div class="fld"><label for="f-cli">Cliente</label><div data-clibox></div></div>
    <div data-fam></div>
    <div class="fld"><label>Serviços</label><div data-items></div><button class="link" data-additem>+ Adicionar serviço</button></div>
    <div class="row2"><div class="fld"><label for="f-data">Dia</label><input type="date" id="f-data" value="${b.data}"></div>
      <div class="fld"><label for="f-hora">Hora</label><select id="f-hora">${timeOpts(b.inicio || '10:00')}</select></div></div>
    <p class="hint" data-fim></p>
    ${passada ? `<div class="fld"><label for="f-est">Estado</label><select id="f-est"><option value="concluida">Concluída (pagou)</option><option value="receber">Concluída, por receber</option><option value="falta">Faltou</option><option value="cancelada">Desmarcada</option></select></div>
    <div data-pagbox><div class="row2"><div class="fld"><label for="f-pval">Valor pago (€)</label><input id="f-pval" inputmode="decimal" placeholder="0,00"></div>
      <div class="fld"><label for="f-pmet">Pagamento</label><select id="f-pmet">${M.METODOS.map(m => `<option>${m}</option>`).join('')}</select></div></div>
      <div class="fld"><label for="f-pdat">Data de pagamento</label><input type="date" id="f-pdat" data-ph="No dia da marcação"></div></div>`
    : pg ? `<div class="paged"><div class="row2"><div class="fld"><label for="f-pval">Valor pago (€)</label><input id="f-pval" inputmode="decimal" value="${money(pg.total)}"${Math.abs(pg.total - somaIt()) > 0.005 ? ' data-mao="1"' : ''}></div>
      <div class="fld"><label for="f-pmet">Pagamento</label><select id="f-pmet">${mets.map(m => `<option${m === pg.metodo ? ' selected' : ''}>${h(m)}</option>`).join('')}</select></div></div>
      <div class="fld"><label for="f-pdat">Dia em que recebeste</label><input type="date" id="f-pdat" data-ph="No dia da marcação" value="${pg.dia || ''}"></div>
      <p class="hint">Já está paga. O valor acompanha as alterações que fizeres e conta no dia em que recebeste.</p></div>`
    : `<label class="check"><input type="checkbox" id="f-pre"${b.estado === 'pre' ? ' checked' : ''}> Pré-marcação <small>(por confirmar com a cliente)</small></label>`}
    ${edit || passada ? '' : `<div class="fld"><label for="f-rep">Repetir</label><select id="f-rep"><option value="">Não repete</option><option value="7">Todas as semanas</option><option value="14">De 2 em 2 semanas</option><option value="21">De 3 em 3 semanas</option><option value="28">De 4 em 4 semanas</option><option value="35">De 5 em 5 semanas</option><option value="42">De 6 em 6 semanas</option><option value="49">De 7 em 7 semanas</option><option value="56">De 8 em 8 semanas</option><option value="63">De 9 em 9 semanas</option><option value="70">De 10 em 10 semanas</option><option value="77">De 11 em 11 semanas</option><option value="84">De 12 em 12 semanas (3 meses)</option></select></div>
    <div class="fld" data-atebox hidden><label for="f-ate">Até</label><input type="date" id="f-ate" value="${st.ate}"></div>`}
    <div class="fld"><label for="f-notas">Notas</label><textarea id="f-notas" rows="2" placeholder="Ex.: trazer foto da cor">${h(b.notas || '')}</textarea></div>
    <p class="warn" data-warn hidden></p>
    <button class="btn primary big" data-save>${edit ? 'Guardar alterações' : passada ? 'Adicionar ao histórico' : 'Guardar marcação'}</button></div>`);

  const q = s => pn.querySelector(s);
  // --- cliente ---
  const soUma = () => b.items.forEach(i => { delete i.cid; delete i.fid; }); // outra cliente: as pessoas do agregado anterior já não servem
  function cliBox() {
    const c = M.client(b.clientId);
    if (c) {
      q('[data-clibox]').innerHTML = `<div class="chosen"><span><b>${M.blDot(c)}${h(c.nome)}</b>${M.bl(c) ? `<small class="bl-aviso">Está na blacklist${c.blacklist.motivo ? ': ' + h(c.blacklist.motivo) : ''}</small>` : ''}${c.tel ? `<small>${h(c.tel)}</small>` : ''}${c.obs ? `<small class="obs">${h(c.obs)}</small>` : ''}</span><button class="link" data-chg>Trocar</button></div><button class="btn sm ficha-bt" data-ficha>${icon('clientes', 16)} Ficha de cliente</button>`;
      q('[data-ficha]').onclick = () => verFicha(b.clientId, b.famId);
      q('[data-chg]').onclick = () => { b.clientId = null; b.famId = null; soUma(); cliBox(); famBox(); setTimeout(() => q('#f-cli') && q('#f-cli').focus(), 0); };
    } else {
      q('[data-clibox]').innerHTML = `<input id="f-cli" autocomplete="off" placeholder="Nome, telemóvel ou nº" ${edit ? '' : 'autofocus'}><div class="sugs" data-sugs></div>`;
      const inp = q('#f-cli');
      const show = () => {
        const v = inp.value.trim(), list = v ? M.searchClients(v).slice(0, 40) : [];
        const hit = v ? M.byNum(v) : null;
        q('[data-sugs]').innerHTML = (hit && hit.f ? `<button data-cid="${hit.c.id}" data-fid="${hit.f.id}"><b>${h(hit.f.nome)} <i class="cnum">nº ${hit.f.num}</i></b><small>família de ${h(hit.c.nome)}</small></button>` : '')
          + list.map(c => `<button data-cid="${c.id}"><b>${M.blDot(c)}${h(c.nome)}${c.num ? ` <i class="cnum">nº ${c.num}</i>` : ''}</b><small>${h(c.tel || '')}</small></button>`).join('')
          + (v && !list.some(c => norm(c.nome) === norm(v)) ? `<button data-newcli><b>+ Nova cliente: ${h(v)}</b><small>abre a ficha para preencheres os dados</small></button>` : '');
      };
      inp.oninput = show;
      q('[data-sugs]').onclick = async e => {
        const c = e.target.closest('[data-cid]');
        if (c) { b.clientId = c.dataset.cid; b.famId = c.dataset.fid || null; }
        else if (e.target.closest('[data-newcli]')) {
          // abre a ficha completa da nova cliente; ao guardar fica escolhida nesta marcação
          const v = inp.value.trim(), tel = /^[\d\s+]{6,}$/.test(v) ? v : '';
          newClientForm({ nome: tel ? '' : v, tel, onSave: nc => { b.clientId = nc.id; cliBox(); famBox(); refreshItems(); } });
          return;
        } else return;
        cliBox(); famBox(); refreshItems();
      };
    }
  }
  // «Para quem»: todo o agregado — a cliente principal, os familiares dela e as fichas completas juntas a ela
  function agregado() {
    const c = M.client(b.clientId), hd = c && M.cabeca(c);
    return hd ? [{ cid: hd.id, fid: '', nome: hd.nome.split(' ')[0] + (hd.id === c.id && !c.agregado ? ' (a própria)' : '') },
      ...(hd.familia || []).map(f => ({ cid: hd.id, fid: f.id, nome: f.nome })), ...M.completas(hd.id).map(x => ({ cid: x.id, fid: '', nome: x.nome.split(' ')[0] })), { cid: hd.id, fid: M.FAM, nome: 'Familiar' }] : [];
  }
  function famBox() {
    const ops = agregado();
    q('[data-fam]').innerHTML = ops.length > 1 ? `<div class="fld"><label>Para quem</label><div class="chips">${ops.map(x => `<button class="chip${b.clientId === x.cid && (b.famId || '') === x.fid ? ' on' : ''}" data-famcid="${x.cid}" data-famid="${x.fid}">${h(x.nome)}</button>`).join('')}</div></div>` : '';
    q('[data-fam]').onclick = e => { const x = e.target.closest('[data-famid]'); if (!x) return; const mudou = b.clientId !== x.dataset.famcid; b.clientId = x.dataset.famcid; b.famId = x.dataset.famid || null; b.items.forEach(i => M.poePessoa(b, i, M.pesItem(b, i))); if (mudou) cliBox(); famBox(); refreshItems(); };
  }
  // --- serviços ---
  // Ao escolher o serviço entra logo o valor: o preço próprio da cliente, senão o valor standard do serviço.
  // Só fica vazio (com o PVP em sombreado) se o serviço não tem valor standard mas tem PVP.
  const pvpOf = it => { const sv = it.serviceId && M.service(it.serviceId), v = sv && sv.pvp; return v == null || v === '' ? '' : typeof v === 'number' ? money(v) : String(v); };
  function aplicar(it) {
    const p = M.pesItem(b, it), pr = M.precosDe(p.clientId, p.famId); if (it.pk && !pr[it.pk]) delete it.pk; // outra pessoa: o preço extra dela não existe
    const proprio = !it.normal && pr[it.pk || it.serviceId];
    Object.assign(it, it.normal ? M.priceFor(null, it.serviceId) : M.priceFor(p.clientId, it.serviceId, p.famId, it.pk));
    // nome: o que lhe deste no preço personalizado, senão o do serviço
    const sv = M.service(it.serviceId); if (sv && !it.outro) it.nome = (proprio && proprio.nome) || sv.nome;
    it.semValor = !proprio && !(+it.preco) && !!pvpOf(it);
    if (it.semValor) it.preco = 0;
  }
  function itemsBox() {
    const ops = b.items.length > 1 ? agregado() : [];
    // com vários serviços, cada um pode ser para uma pessoa diferente do agregado
    const para = it => { const p = M.pesItem(b, it), v = p.clientId + '|' + (p.famId || ''), L = ops.map(x => [x.cid + '|' + x.fid, x.nome]); if (!L.some(x => x[0] === v)) L.push([v, M.nomeUm(p)]);
      return L.length > 1 ? `<label class="mini">Para quem<span><select data-k="quem">${L.map(([k, n]) => `<option value="${k}"${k === v ? ' selected' : ''}>${h(n)}</option>`).join('')}</select></span></label>` : ''; };
    q('[data-items]').innerHTML = b.items.map((it, i) => `<div class="item" data-i="${i}">${ops.length ? para(it) : ''}
      <div class="item-top"><select data-k="serviceId" aria-label="Serviço">${servOpts(it.outro || (!it.serviceId && it.nome) ? '_outro' : it.pk || (it.serviceId + (it.normal ? '|n' : '')), M.pesItem(b, it).clientId, M.pesItem(b, it).famId)}</select>${b.items.length > 1 ? `<button class="icon-btn" data-rm aria-label="Tirar serviço">${icon('x', 18)}</button>` : ''}</div>
      ${it.outro || (!it.serviceId && it.nome) ? `<input data-k="nome" placeholder="Nome do serviço" value="${h(it.nome)}">` : ''}
      <div class="${b.items.length > 1 ? 'row3' : 'row2'}">${b.items.length > 1 ? `<label class="mini">Hora<span><select data-k="ini">${timeOpts('')}</select></span></label>` : ''}<label class="mini">Duração<span><input data-k="dur" inputmode="numeric" value="${it.dur}"> min</span></label><label class="mini">Valor<span><input data-k="preco" inputmode="decimal" value="${it.semValor ? '' : money(it.preco)}"${pvpOf(it) ? ` placeholder="${h(pvpOf(it))}"` : ''}> €</span></label></div></div>`).join('');
    fim();
  }
  function refreshItems() { // ao trocar de cliente, aplica os preços dela
    b.items.forEach(it => { if (it.serviceId && !it.cid) { it.normal = false; aplicar(it); } });
    itemsBox();
  }
  q('[data-items]').addEventListener('change', e => {
    const row = e.target.closest('[data-i]'); if (!row) return;
    const it = b.items[+row.dataset.i], k = e.target.dataset.k;
    if (k === 'serviceId') {
      if (e.target.value === '_outro') { it.serviceId = ''; it.outro = true; it.nome = ''; }
      else { const [k, n] = e.target.value.split('|'), id = M.pkSid(k), s = M.service(id); it.serviceId = id; it.normal = n === 'n'; if (k !== id) it.pk = k; else delete it.pk; it.outro = false; it.nome = s ? s.nome : ''; aplicar(it); }
      itemsBox();
      if (it.outro) { const f = q(`[data-i="${row.dataset.i}"] [data-k=nome]`); if (f) f.focus(); }
    } else if (k === 'quem') { // este serviço é para outra pessoa do agregado: entram os preços dela
      const [cid, fid] = e.target.value.split('|'); M.poePessoa(b, it, { clientId: cid, famId: fid || null });
      if (it.serviceId) { it.normal = false; aplicar(it); } itemsBox();
    } else if (k === 'ini') { // hora própria deste serviço: pode ficar por cima de outro
      b.inicio = q('#f-hora').value; it.desl = toMin(e.target.value) - toMin(b.inicio);
      M.acertaHoras(b); poeHora(q('#f-hora'), b.inicio); fim();
    } else if (k === 'nome') it.nome = e.target.value.trim();
    else if (k === 'dur') { it.dur = Math.max(5, parseInt(e.target.value, 10) || 30); fim(); }
    else if (k === 'preco') { it.preco = num(e.target.value); it.semValor = !e.target.value.trim(); }
  });
  q('[data-items]').addEventListener('click', e => { const r = e.target.closest('[data-rm]'); if (!r) return; b.items.splice(+r.closest('[data-i]').dataset.i, 1); b.inicio = q('#f-hora').value; M.acertaHoras(b); poeHora(q('#f-hora'), b.inicio);
    if (b.items.length === 1 && b.items[0].cid) { M.acertaPessoas(b); cliBox(); famBox(); } itemsBox(); });
  q('[data-additem]').onclick = () => { b.items.push({ serviceId: '', nome: '', dur: 30, preco: 0 }); itemsBox(); };

  function fim() {
    const ini = q('#f-hora').value, d = q('#f-data').value, dur = M.bDur(b), end = toMin(ini) + dur;
    M.itemHoras(b.items).forEach(([a], n) => { const s = q(`[data-i="${n}"] [data-k=ini]`); if (s) poeHora(s, toHM(toMin(ini) + a)); });
    q('[data-fim]').textContent = `${dLong(d)} · ${ini} às ${toHM(end)} (${durTxt(dur)})`;
    const clash = M.dayBookings(d).filter(x => x.id !== b.id && !x.oculta && x.estado !== 'falta' && toMin(x.inicio) < end && M.bEnd(x) > toMin(ini));
    const blk = M.dayBlocks(d).filter(k => toMin(k.inicio) < end && toMin(k.fim) > toMin(ini));
    const w = q('[data-warn]');
    const msgs = [];
    if (clash.length) msgs.push('Já tens a esta hora: ' + clash.map(x => M.whoName(x) + ' (' + x.inicio + ')').join(', ') + '.');
    if (blk.length) msgs.push('Esta hora está bloqueada: ' + blk.map(k => k.motivo || 'bloqueio').join(', ') + '.');
    w.hidden = passada || !msgs.length; w.textContent = msgs.join(' ');
    // «Valor pago» acompanha a soma dos valores dos serviços, até o mudares à mão
    const pv = q('#f-pval'); if (pv && !pv.dataset.mao) pv.value = money(b.items.reduce((t, i) => t + (+i.preco || 0), 0));
  }
  q('#f-hora').onchange = fim; q('#f-data').onchange = fim;
  q('[data-items]').addEventListener('input', e => {
    const row = e.target.closest('[data-i]');
    if (e.target.dataset.k === 'ini') return; // trata-se no «change»
    if (row && e.target.dataset.k === 'preco') { const it = b.items[+row.dataset.i]; it.preco = num(e.target.value); it.semValor = !e.target.value.trim(); }
    setTimeout(fim, 0);
  });
  const pvi = q('#f-pval'); if (pvi) pvi.oninput = () => { if (pvi.value.trim()) pvi.dataset.mao = 1; else delete pvi.dataset.mao; };
  const est = q('#f-est'); if (est) est.onchange = () => { q('[data-pagbox]').hidden = est.value !== 'concluida'; };
  // «Até»: 3 meses para repetições curtas, 1 ano a partir das 5 semanas (se ainda não mudaste a data à mão)
  const ateDef = v => addIso(q('#f-data').value || b.data, +v >= 35 ? 365 : 91);
  const rep = q('#f-rep'); if (rep) { let auto = q('#f-ate').value; rep.onchange = () => { q('[data-atebox]').hidden = !rep.value; const a = q('#f-ate'); if (a.value === auto) { a.value = auto = ateDef(rep.value); a.dispatchEvent(new Event('change')); } }; }
  const gb = q('[data-goblock]'); if (gb) gb.onclick = () => { pn.close(); blockForm({ data: q('#f-data').value, inicio: q('#f-hora').value }); };

  aoGuardar(q('[data-save]'), async () => {
    if (!b.clientId) { toast('Escolhe ou cria a cliente'); q('#f-cli') && q('#f-cli').focus(); return; }
    const cb = M.client(b.clientId);
    if (!edit && !passada && M.bl(cb) && !(await confirmBox(`${cb.nome} está na blacklist${cb.blacklist.motivo ? ' (' + cb.blacklist.motivo + ')' : ''}. Marcar mesmo assim?`, 'Marcar mesmo assim', true))) return;
    b.items = b.items.filter(i => i.serviceId || i.nome);
    if (!b.items.length) { b.items.push({ serviceId: '', nome: '', dur: 30, preco: 0 }); itemsBox(); toast('Escolhe pelo menos um serviço'); return; }
    b.items.forEach(i => { delete i.outro; delete i.semValor; delete i.normal; i.dur = +i.dur || 30; i.preco = +i.preco || 0; });
    if (!q('#f-data').value) { toast('Escolhe o dia'); return; }
    b.data = q('#f-data').value; b.inicio = q('#f-hora').value; M.acertaHoras(b); M.acertaPessoas(b);
    if (passada) {
      const e = est.value;
      if (b.data > todayIso() && !(await confirmBox('Este dia ainda não passou. Adicionar mesmo assim?', 'Adicionar'))) return;
      b.estado = e === 'falta' || e === 'cancelada' ? e : 'marcada';
      if (e === 'concluida') {
        const tot = b.items.reduce((t, i) => t + i.preco, 0), v = q('#f-pval').value.trim() ? num(q('#f-pval').value) : tot;
        b.pago = { metodo: q('#f-pmet').value, itens: b.items.map(i => ({ nome: i.nome, preco: i.preco })), desconto: Math.max(0, Math.round((tot - v) * 100) / 100), total: Math.round(v * 100) / 100, em: (q('#f-pdat').value || b.data) + 'T' + b.inicio + ':00', manual: true };
        M.poeDia(b.pago, q('#f-pdat').value, b.data);
      }
      b.manual = true;
    } else if (pg) {
      const tot = somaIt(), v = q('#f-pval').value.trim() ? num(q('#f-pval').value) : tot;
      b.pago = Object.assign({}, b.pago, { metodo: q('#f-pmet').value, itens: b.items.map(i => ({ nome: i.nome, preco: i.preco })), desconto: Math.max(0, Math.round((tot - v) * 100) / 100), total: Math.round(v * 100) / 100 }); // `em` fica: é quando se registou
      M.poeDia(b.pago, q('#f-pdat').value, b.data);
    } else b.estado = q('#f-pre').checked ? 'pre' : (b.estado === 'pre' ? 'marcada' : (b.estado || 'marcada'));
    b.notas = q('#f-notas').value.trim();
    // o que este formulário não edita pode ter mudado entretanto (no outro aparelho): fica o mais recente
    const agora = edit && db.get('bookings', edit.id);
    if (agora) {
      for (const k of ['gasto', 'lembrete', 'oculta', 'desm', 'serie', 'separado']) if (agora[k] !== undefined) b[k] = agora[k]; else delete b[k];
      if (!pg && agora.pago) { b.pago = agora.pago; b.estado = agora.estado; }
      else if (agora.estado !== est0) b.estado = agora.estado;
    }
    const antes = edit && db.get('bookings', edit.id), mudouDia = !passada && (!antes || antes.data !== b.data || antes.inicio !== b.inicio || antes.clientId !== b.clientId);
    // mudou de dia, hora ou pessoa: o lembrete que já foi (com a data antiga) deixa de valer
    if (antes && (antes.data !== b.data || antes.inicio !== b.inicio || antes.clientId !== b.clientId)) delete b.lembrete;
    const every = rep ? rep.value : '';
    if (every) {
      const ate = q('#f-ate').value || ateDef(every), serie = db.uid();
      const prox = d0 => addIso(d0, +every);
      let d = b.data, n = 0;
      while (d <= ate && n < 60) { await db.put('bookings', Object.assign(JSON.parse(JSON.stringify(b)), { id: null, data: d, serie, gasto: undefined })); n++; d = prox(d); }
      toast(n + ' marcações guardadas');
    } else {
      await db.put('bookings', b);
      if (serieTodas) { // mesma mudança nas outras da série: pessoa, serviços, hora, notas e o mesmo desvio de dias
        const delta = Math.round((parse(b.data) - parse(data0)) / 864e5); let n = 0;
        for (const x of serieAbertas(edit)) {
          if (x.id === b.id) continue;
          if (delta || x.inicio !== b.inicio || x.clientId !== b.clientId) delete x.lembrete;
          Object.assign(x, { clientId: b.clientId, famId: b.famId, items: JSON.parse(JSON.stringify(b.items)), notas: b.notas, inicio: b.inicio, data: addIso(x.data, delta) });
          if (b.estado === 'pre' || b.estado === 'marcada') x.estado = b.estado;
          await db.put('bookings', x); n++;
        }
        toast((n + 1) + ' marcações da série alteradas');
      } else toast(edit ? 'Marcação alterada' : passada ? 'Adicionada ao histórico' : 'Marcação guardada');
    }
    // cliente posta à mão nas inativas volta às ativas quando lhe fazes uma marcação nova (não ao pôr histórico antigo)
    if (!edit && !passada) for (const cl of new Set(M.pessoas(b).map(p => M.client(p.clientId)))) if (cl && cl.inativaManual) { delete cl.inativaManual; await db.put('clients', cl); toast(cl.nome + ' voltou às clientes ativas'); }
    pn.close();
    if (onSave) onSave(b);
    if (mudouDia && b.estado !== 'cancelada') depoisDeMarcar(b);
  });
  cliBox(); famBox(); if (itens && itens.length && !edit && !copia) refreshItems(); else itemsBox();
  return pn;
}

// ---------- Bloquear agenda ----------
// Marcação ou bloqueio que se repete: perguntar se a mudança é só neste ou em todos da série
export function escolhaSerie(titulo, txtUm, txtTodos) {
  return new Promise(res => {
    let done = false;
    const pn = sheet(`<p class="confirm-msg"><b>${h(titulo)}</b><br>Faz parte de uma série que se repete.</p><div class="form"><button class="btn primary big" data-um>${h(txtUm)}</button><button class="btn big" data-todos>${h(txtTodos)}</button></div>`,
      { onClose: () => { if (!done) res(null); } });
    pn.querySelector('[data-um]').onclick = () => { done = true; res('um'); pn.close(); };
    pn.querySelector('[data-todos]').onclick = () => { done = true; res('todos'); pn.close(); };
  });
}
// marcações da série que ainda se podem mudar (não pagas, nem faltas, nem desmarcadas)
export const serieAbertas = b => b.serie ? M.bookings().filter(x => x.serie === b.serie && !x.pago && x.estado !== 'falta' && x.estado !== 'cancelada') : [];

// Tocar num bloqueio: como nas marcações, abre as opções (editar, copiar, tirar)
export function blockActions(k, dia) {
  if (!k) return;
  const repTxt = { diario: 'Repete todos os dias', semanal: 'Repete todas as semanas', quinzenal: 'Repete de 2 em 2 semanas' }[k.rep] || '';
  const pn = sheet(sheetHead(k.motivo || 'Bloqueio') + `<div class="form">
    <div class="bk-sum"><span class="pill blq">Agenda bloqueada</span>
      <p><b>${h(dLong(dia || k.data))} · ${k.inicio}–${k.fim}</b></p>${repTxt ? `<p class="muted">${repTxt}${k.ate ? ' até ' + h(dLong(k.ate)) : ''}</p>` : ''}</div>
    <div class="acts"><div class="grid2"><button class="btn" data-a="editar">Editar</button><button class="btn" data-a="copiar">Copiar</button></div>
      <button class="link danger-link" data-a="tirar">${icon('trash', 16)} Tirar bloqueio</button></div></div>`);
  const d0 = dia || k.data;
  pn.querySelector('[data-a=editar]').onclick = async () => {
    pn.close();
    if (!k.rep) return blockForm({ edit: k });
    const r = await escolhaSerie('Editar bloqueio', 'Editar este (' + dLong(d0) + ')', 'Editar todos desta série'); if (!r) return;
    if (r === 'todos') blockForm({ edit: k }); else blockForm({ copia: Object.assign({}, k, { data: d0 }), excluir: { k, dia: d0 } });
  };
  pn.querySelector('[data-a=copiar]').onclick = () => { M.copiar('blk', Object.assign({}, k, { data: dia || k.data })); pn.close(); toast('Copiado. Vai ao dia e toca em Colar'); go(location.hash.slice(2), true); };
  pn.querySelector('[data-a=tirar]').onclick = async () => {
    if (k.rep) {
      const r = await escolhaSerie('Tirar bloqueio', 'Tirar só este (' + dLong(d0) + ')', 'Tirar todos desta série'); if (!r) return;
      if (r === 'um') { k.excl = [...new Set([...(k.excl || []), d0])]; await db.put('blocks', k); toast('Bloqueio tirado neste dia'); pn.close(); go(location.hash.slice(2), true); return; }
      await db.del('blocks', k.id); toast('Bloqueios tirados'); pn.close(); go(location.hash.slice(2), true); return;
    }
    if (await confirmBox('Tirar este bloqueio' + (k.rep ? ' (todas as repetições)' : '') + '?', 'Tirar', true)) { await db.del('blocks', k.id); toast('Bloqueio tirado'); pn.close(); go(location.hash.slice(2), true); } };
}

export function blockForm({ data, inicio, edit, copia, excluir } = {}) {
  // excluir: editar só um dia de um bloqueio que se repete (esse dia sai da série e fica um bloqueio à parte)
  const k = edit || (copia ? { data: copia.data, inicio: copia.inicio, fim: copia.fim, motivo: copia.motivo || '', rep: '' } : { data: data || todayIso(), inicio: inicio || '13:00', fim: '', motivo: '', rep: '' });
  const fimDef = k.fim || toHM(Math.min(toMin(k.inicio) + 60, 24 * 60));
  const pn = sheet(sheetHead(edit ? 'Bloqueio' : excluir ? 'Editar este bloqueio' : copia ? 'Copiar bloqueio' : 'Bloquear agenda') + `<div class="form">
    <div class="fld"><label for="b-mot">Motivo</label><input id="b-mot" placeholder="Ex.: almoço, consulta, folga" value="${h(k.motivo || '')}"></div>
    <div class="fld"><label for="b-data" data-dlab>${k.rep === 'diario' ? 'De' : 'Dia'}</label><input type="date" id="b-data" value="${k.data}"></div>
    <div class="row2"><div class="fld"><label for="b-ini">Das</label><select id="b-ini">${timeOpts(k.inicio)}</select></div><div class="fld"><label for="b-fim">Às</label><select id="b-fim">${timeOpts(fimDef, true)}</select></div></div>
    <div class="fld"><label for="b-rep">Repetir</label><select id="b-rep"><option value="">Só neste dia</option><option value="diario"${k.rep === 'diario' ? ' selected' : ''}>Todos os dias (de… até…)</option><option value="semanal"${k.rep === 'semanal' ? ' selected' : ''}>Todas as semanas</option><option value="quinzenal"${k.rep === 'quinzenal' ? ' selected' : ''}>De 2 em 2 semanas</option></select></div>
    <div class="fld" data-ate ${k.rep ? '' : 'hidden'}><label for="b-ate">Até <small data-ateh>${k.rep === 'diario' ? '(inclusive)' : '(vazio = sempre)'}</small></label><input type="date" id="b-ate" value="${k.ate || ''}"></div>
    <button class="btn primary big" data-save>Guardar bloqueio</button>${edit ? '<button class="btn" data-copy>Copiar</button><button class="btn danger-ghost" data-del>Tirar bloqueio</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  q('#b-rep').onchange = () => { const r = q('#b-rep').value; q('[data-ate]').hidden = !r; q('[data-dlab]').textContent = r === 'diario' ? 'De' : 'Dia'; q('[data-ateh]').textContent = r === 'diario' ? '(inclusive)' : '(vazio = sempre)'; };
  aoGuardar(q('[data-save]'), async () => {
    const o = Object.assign({}, k, { motivo: q('#b-mot').value.trim(), data: q('#b-data').value || k.data, inicio: q('#b-ini').value, fim: q('#b-fim').value, rep: q('#b-rep').value, ate: q('#b-ate').value || '' });
    if (toMin(o.fim) <= toMin(o.inicio)) { toast('A hora de fim tem de ser depois do início'); return; }
    if (o.rep === 'diario' && !o.ate) { toast('Escolhe até que dia'); return; }
    if (o.ate && o.ate < o.data) { toast('O «Até» tem de ser depois do primeiro dia'); return; }
    if (excluir) { excluir.k.excl = [...new Set([...(excluir.k.excl || []), excluir.dia])]; await db.put('blocks', excluir.k); }
    await db.put('blocks', o); toast(edit ? 'Bloqueio alterado' : 'Agenda bloqueada'); pn.close();
  });
  const cp = q('[data-copy]'); if (cp) cp.onclick = () => { M.copiar('blk', k); pn.close(); toast('Copiado. Vai ao dia e toca em Colar'); go(location.hash.slice(2), true); };
  const dl = q('[data-del]');
  if (dl) dl.onclick = async () => { if (await confirmBox('Tirar este bloqueio' + (k.rep ? ' (todas as repetições)' : '') + '?', 'Tirar', true)) { await db.del('blocks', k.id); toast('Bloqueio tirado'); pn.close(); } };
}
