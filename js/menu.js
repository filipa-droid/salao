// Menu, Serviços, Notas e Definições (com cópias de segurança)
import * as db from './db.js';
import * as M from './model.js';
import { h, icon, sheet, sheetHead, toast, eur, money, num, durTxt, todayIso, dShort, dWeek, download, confirmBox, MF, parse, sortable, toHM, toMin, norm } from './util.js';
import { go, back } from './app.js';
import { pausaServ, sozinhoServ, leveServ } from './vagas.js';

// Itens do menu (usados no menu que abre por cima e na barra lateral do ecrã grande)
export function menuHtml() {
  const s = db.settings();
  const dias = s.ultimaCopia ? Math.floor((Date.now() - s.ultimaCopia) / 864e5) : null;
  const cur = (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'agenda';
  const sec = { cliente: 'clientes', produto: 'stock', grafico: 'compras' }[cur] || cur;
  const it = (k, ic, t, to, o = {}) => `<button class="dr-it${sec === k ? ' on' : ''}${o.sub ? ' sub' : ''}${o.soon ? ' soon' : ''}" ${o.soon ? 'data-soon' : `data-to="${to}"`}>${ic ? icon(ic) : ''}<span>${t}</span>${o.soon ? '<em>em breve</em>' : ''}</button>`;
  return `<nav aria-label="Menu principal">
      ${it('agenda', 'agenda', 'Agenda', 'agenda/dia')}
      ${it('clientes', 'clientes', 'Clientes', 'clientes')}
      ${it('servicos', 'scissors', 'Serviços', 'servicos')}
      ${it('contabilidade', 'wallet', 'Contabilidade', 'contabilidade')}
      ${it('relatorios', '', 'Relatórios', 'relatorios/mes', { sub: 1 })}
      ${it('despesas', '', 'Despesas gerais', 'despesas', { sub: 1 })}
      ${it('stock', 'box', 'Gestão de Stock', 'stock')}
      ${it('compras', '', 'Compras', 'compras', { sub: 1 })}
      ${it('consumos', '', 'Consumos', 'consumos', { sub: 1 })}
      ${it('notas', 'note', 'Notas', 'notas')}
      ${it('meses', 'agenda', 'Definir meses', 'meses')}
      ${it('definicoes', 'gear', 'Definições e cópias', 'definicoes')}
    </nav>
${dias === null || dias >= 7 ? `<button class="dr-copy" data-to="definicoes">${icon('download', 18)}<span><b>${dias === null ? 'Ainda sem cópia de segurança' : 'Última cópia há ' + dias + ' dias'}</b><small>Toca para guardar uma cópia</small></span></button>` : ''}`;
}

// Menu: gaveta lateral que abre por cima do ecrã (como no protótipo)
export function openDrawer() {
  if (document.querySelector('.drawer')) return;
  const wrap = document.createElement('div');
  wrap.className = 'drawer';
  wrap.innerHTML = `<div class="drawer-bd"></div><aside class="drawer-pn" role="dialog" aria-modal="true" aria-label="Menu">
    <div class="dr-hd"><b>Menu</b><button data-close aria-label="Fechar menu">${icon('x')}</button></div>
    ${menuHtml()}
  </aside>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.classList.remove('on'); setTimeout(() => wrap.remove(), 220); document.removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  wrap.firstElementChild.onclick = close;
  wrap.querySelector('[data-close]').onclick = close;
  wrap.querySelectorAll('[data-to]').forEach(b => (b.onclick = () => { close(); go(b.dataset.to); }));
  wrap.querySelectorAll('[data-soon]').forEach(b => (b.onclick = () => toast('Chega numa das próximas fases')));
  requestAnimationFrame(() => wrap.classList.add('on'));
}

// ---------- Serviços ----------
export function renderServicos(el) {
  const list = M.services(), byCat = {};
  list.forEach(s => (byCat[s.cat || 'Outros'] = byCat[s.cat || 'Outros'] || []).push(s));
  const cats = Object.keys(byCat);
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button><header class="scr-hd"><div class="ttl"><h1>Serviços</h1><p class="sub">Valor e tempo normal de cada serviço${list.length > 1 ? ' · arrasta ⋮⋮ para ordenar' : ''}</p></div><button class="btn primary" data-new>+ Novo serviço</button></header>
    ${list.length ? `<div class="groups" data-cats>${cats.map(c => `<div class="group" data-sid="${h(c)}"><div class="ghd">${cats.length > 1 ? `<span class="grip" data-cgrip aria-label="Arrastar categoria">${icon('grip', 16)}</span>` : ''}<span class="gn">${h(c)}</span><span>${byCat[c].length}</span></div>
      <div data-servs>${byCat[c].map(s => `<div class="srow" data-sid="${s.id}">${byCat[c].length > 1 ? `<span class="grip" data-sgrip aria-label="Arrastar serviço">${icon('grip', 18)}</span>` : ''}<button class="li btnli" data-id="${s.id}"><span><b>${h(s.nome)}</b><small>${durTxt(s.dur)}${pvpTxt(s.pvp) ? ' · PVP ' + h(pvpTxt(s.pvp)) : ''}${modoTxt(s) ? ' · ' + h(modoTxt(s)) : ''}</small></span><span><b>${eur(s.preco)}</b> ›</span></button></div>`).join('')}</div></div>`).join('')}</div>`
      : '<div class="empty"><p>Ainda não tens serviços.</p><p>Cria os que fazes (corte, coloração, madeixas…) com o preço e o tempo normal. Nas marcações entram sozinhos.</p></div>'}
    ${list.length ? `<label class="btn imp-nomes">${icon('upload', 18)} Importar nomes para as mensagens<input type="file" accept=".json,application/json" data-nimp hidden></label>` : ''}`;
  el.querySelector('[data-back]').onclick = back;
  const ni = el.querySelector('[data-nimp]'); if (ni) ni.onchange = e => importarNomes(e);
  el.querySelector('[data-new]').onclick = () => servForm();
  el.querySelectorAll('[data-id]').forEach(b => (b.onclick = () => servForm(M.service(b.dataset.id))));
  el.querySelectorAll('[data-servs]').forEach(box => sortable(box, '.srow', '[data-sgrip]', async ids => {
    for (let i = 0; i < ids.length; i++) { const s = M.service(ids[i]); if (s && s.ordem !== i) { s.ordem = i; await db.put('services', s); } }
    toast('Ordem guardada');
  }));
  const cb = el.querySelector('[data-cats]');
  if (cb) sortable(cb, '.group', '[data-cgrip]', async names => { await db.saveSettings({ catOrdem: names }); toast('Ordem guardada'); });
}
// Importar o nome que a cliente vê nas mensagens: {app:'salao-servicos-nomes', nomes:{'nome do serviço': 'nome para a cliente'}}
async function importarNomes(e) {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let data; try { data = JSON.parse(await f.text()); } catch (err) { toast('Este ficheiro não é válido'); return; }
  if (!data || data.app !== 'salao-servicos-nomes' || !data.nomes) { toast('Este ficheiro não é de nomes de serviços'); return; }
  const k = x => norm(x).replace(/\s+/g, ' ').trim(), mapa = new Map(Object.entries(data.nomes).map(([a, b]) => [k(a), String(b || '').trim()]));
  const muda = M.services().filter(s => mapa.has(k(s.nome)) && (s.nomeCli || '') !== (mapa.get(k(s.nome)) === s.nome ? '' : mapa.get(k(s.nome))));
  const falta = [...mapa.keys()].filter(x => !M.services().some(s => k(s.nome) === x)).length;
  if (!muda.length) { toast(falta ? 'Nenhum destes serviços foi encontrado' : 'Os nomes já estão todos assim'); return; }
  if (!(await confirmBox(`Mudar o nome que a cliente vê em ${muda.length} serviços?${falta ? ` (${falta} do ficheiro não foram encontrados)` : ''}`, 'Mudar'))) return;
  for (const s of muda) { const v = mapa.get(k(s.nome)); if (v && v !== s.nome) s.nomeCli = v; else delete s.nomeCli; await db.put('services', s); }
  toast(muda.length + ' serviços atualizados');
}
// como o serviço se porta nas sobreposições (valores por defeito pelo nome, até se mudar à mão)
const modo = s => (leveServ(s) ? 'leve' : sozinhoServ(s) ? 'sozinho' : pausaServ(s) ? 'pausa' : 'maos');
function modoTxt(s) { const m = modo(s), p = pausaServ(s); return m === 'leve' ? 'leve' : m === 'sozinho' ? 'só para ele' : m === 'pausa' ? `pausa dos ${p.ini} aos ${Math.max(p.ini, (+s.dur || 0) - p.fim)} min${p.uma ? ' (1 cliente)' : ''}` : ''; }
// PVP é texto livre (ex.: «50€ - 65€»); os que foram guardados como número mostram-se em euros
const pvpTxt = v => (v == null || v === '' ? '' : typeof v === 'number' ? eur(v) : String(v));
function servForm(s0) {
  const s = s0 ? Object.assign({}, s0) : { nome: '', cat: '', dur: 45, preco: 0 };
  const cats = [...new Set(M.services().map(x => x.cat).filter(Boolean))];
  const pz = pausaServ(s), md = modo(s);
  const pn = sheet(sheetHead(s0 ? 'Editar serviço' : 'Novo serviço') + `<div class="form">
    <div class="row2 nome-pvp"><div class="fld"><label for="s-n">Nome</label><input id="s-n" value="${h(s.nome)}" placeholder="Ex.: Coloração raiz" autofocus></div>
      <div class="fld"><label for="s-pvp">PVP</label><input id="s-pvp" type="text" inputmode="text" value="${h(pvpTxt(s.pvp))}" placeholder="Ex.: 50€ - 65€" autocomplete="off"></div></div>
    <div class="fld"><label for="s-nc">Nome na mensagem à cliente <small>(lembretes do WhatsApp)</small></label><input id="s-nc" value="${h(s.nomeCli || '')}" placeholder="${h(s.nome || 'Igual ao nome')}"></div>
    <div class="fld"><label for="s-c">Categoria</label><input id="s-c" list="s-cats" value="${h(s.cat || '')}" placeholder="Ex.: Coloração"><datalist id="s-cats">${cats.map(c => `<option value="${h(c)}">`).join('')}</datalist></div>
    <div class="row2"><div class="fld"><label for="s-d">Duração (min)</label><input id="s-d" inputmode="numeric" value="${s.dur}"></div><div class="fld"><label for="s-p">Valor (€)</label><input id="s-p" inputmode="decimal" value="${money(s.preco)}"></div></div>
    <div class="fld"><label for="s-modo">Sobreposições <small>(para as vagas)</small></label><select id="s-modo">
      <option value="maos"${md === 'maos' ? ' selected' : ''}>Mãos ocupadas o tempo todo</option>
      <option value="pausa"${md === 'pausa' ? ' selected' : ''}>Tem pausa: pode entrar outra cliente</option>
      <option value="leve"${md === 'leve' ? ' selected' : ''}>Leve: entra a meio de outros (ex.: madeixa teste)</option>
      <option value="sozinho"${md === 'sozinho' ? ' selected' : ''}>Precisa de tempo só para ele</option></select></div>
    <div data-pbox${md === 'pausa' ? '' : ' hidden'}><div class="row2"><div class="fld"><label for="s-pi">Aplicação (min)</label><input id="s-pi" inputmode="numeric" value="${pz ? pz.ini : 30}"></div><div class="fld"><label for="s-pf">Só para ela no fim (min)</label><input id="s-pf" inputmode="numeric" value="${pz ? pz.fim : 0}"></div></div>
      <div class="fld"><label for="s-pr">Regras</label><select id="s-pr"><option value="">Pausa simples</option><option value="cor"${pz && pz.cor ? ' selected' : ''}>Como a cor</option><option value="trat"${pz && pz.trat ? ' selected' : ''}>Como a matização / tratamento</option></select></div>
      <label class="check"><input type="checkbox" id="s-pu"${pz && pz.uma ? ' checked' : ''}> Só uma cliente durante a pausa</label></div>
    <p class="hint" data-phint></p>
    <button class="btn primary big" data-save>Guardar serviço</button>${s0 ? '<button class="btn danger-ghost" data-del>Apagar serviço</button>' : ''}</div>`);
  const q = x => pn.querySelector(x);
  q('[data-save]').onclick = async () => {
    s.nome = q('#s-n').value.trim(); if (!s.nome) { toast('Escreve o nome do serviço'); return; }
    s.cat = q('#s-c').value.trim(); s.dur = Math.max(5, parseInt(q('#s-d').value, 10) || 30); s.preco = num(q('#s-p').value);
    s.pvp = q('#s-pvp').value.trim(); // texto livre, escrito à mão
    s.nomeCli = q('#s-nc').value.trim(); if (!s.nomeCli || s.nomeCli === s.nome) delete s.nomeCli; // vazio = usa o nome
    const m = q('#s-modo').value;
    s.leve = m === 'leve'; s.sozinho = m === 'sozinho';
    s.pausa = m === 'pausa' ? { ini: Math.max(0, parseInt(q('#s-pi').value, 10) || 0), fim: Math.max(0, parseInt(q('#s-pf').value, 10) || 0), uma: q('#s-pu').checked, ...(q('#s-pr').value ? { [q('#s-pr').value]: true } : {}) } : false;
    await db.put('services', s); toast('Serviço guardado'); pn.close();
  };
  const ph = () => {
    const m = q('#s-modo').value, dur = parseInt(q('#s-d').value, 10) || 0, i = parseInt(q('#s-pi').value, 10) || 0, f = parseInt(q('#s-pf').value, 10) || 0;
    q('[data-pbox]').hidden = m !== 'pausa';
    q('[data-phint]').textContent = m === 'pausa' ? (dur > i + f ? `Pode entrar outra cliente dos ${i} aos ${dur - f} min (${dur - i - f} min de pausa).` + ({ cor: ` Como a cor: outra cor/tratamento entra aos ${i} min e as duas ficam com mais 15 min no fim; corte até 45 min entra aos 20 min; corte até 60 entra aos 20 min e fecha 20 min a seguir à cor.`, trat: ' Como a matização: a seguinte entra aos 20 min; com outro serviço com pausa fecham 15 min a seguir à que acaba mais tarde; corte express não fecha nada, corte normal fecha 20 min a seguir.' }[q('#s-pr').value] || '') : 'Com estes tempos não sobra pausa.')
      : m === 'leve' ? 'Não ocupa as mãos: nas vagas aparece de preferência a meio de outra marcação.' : m === 'sozinho' ? 'Nas vagas nunca fica por cima de outra cliente.' : 'Pode entrar na pausa de outro serviço, mas não recebe ninguém por cima.';
  };
  ['#s-modo', '#s-pi', '#s-pf', '#s-d', '#s-pu', '#s-pr'].forEach(x => (q(x).oninput = q(x).onchange = ph)); ph();
  const d = q('[data-del]');
  if (d) d.onclick = async () => { if (await confirmBox('Apagar ' + s.nome + '? As marcações já feitas mantêm o nome e o valor.', 'Apagar', true)) { await db.del('services', s.id); toast('Serviço apagado'); pn.close(); } };
}

// ---------- Notas ----------
export function renderNotas(el) {
  const t = todayIso();
  const list = db.all('notes').slice().sort((a, b) => (a.feita - b.feita) || b.data.localeCompare(a.data));
  const abertas = list.filter(n => !n.feita), feitas = list.filter(n => n.feita).slice(0, 30);
  const row = n => `<div class="note-row${n.feita ? ' done' : ''}"><button class="tick" data-tick="${n.id}" aria-label="${n.feita ? 'Voltar a abrir' : 'Dar como feita'}">${n.feita ? icon('check', 16) : ''}</button><span><b>${h(n.txt)}</b><small>${n.data === t ? 'Hoje' : h(dWeek(n.data))}</small></span><button class="icon-btn" data-del="${n.id}" aria-label="Apagar nota">${icon('trash', 18)}</button></div>`;
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button><header class="scr-hd"><div class="ttl"><h1>Notas</h1><p class="sub">Lembretes. Os de hoje aparecem na Agenda.</p></div></header>
    <div class="note-new"><input data-txt placeholder="Escrever nota…" aria-label="Nova nota"><input type="date" data-d value="${t}" aria-label="Dia da nota"><button class="btn primary" data-add>Juntar</button></div>
    <div class="card">${abertas.length ? abertas.map(row).join('') : '<p class="muted">Sem notas por fazer.</p>'}</div>
    ${feitas.length ? `<div class="ghd plain">Feitas</div><div class="card">${feitas.map(row).join('')}</div>` : ''}`;
  el.querySelector('[data-back]').onclick = back;
  const add = async () => { const v = el.querySelector('[data-txt]').value.trim(); if (!v) return; await db.put('notes', { txt: v, data: el.querySelector('[data-d]').value || t, feita: 0 }); toast('Nota juntada'); };
  el.querySelector('[data-add]').onclick = add;
  el.querySelector('[data-txt]').onkeydown = e => { if (e.key === 'Enter') add(); };
  el.querySelectorAll('[data-tick]').forEach(b => (b.onclick = async () => { const n = db.get('notes', b.dataset.tick); n.feita = n.feita ? 0 : 1; await db.put('notes', n); }));
  el.querySelectorAll('[data-del]').forEach(b => (b.onclick = async () => { await db.del('notes', b.dataset.del); toast('Nota apagada'); }));
}

// ---------- Cópia no servidor (só na app do iPhone) ----------
// A app do iPhone guarda o utilizador e a palavra-passe no iPhone (Keychain) e faz a cópia
// sozinha sempre que se sai da app. No browser esta parte não aparece.
const NAS = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nas;
const nas = (cmd, x) => NAS.postMessage(Object.assign({ cmd }, x || {}));
const quando = ms => new Date(ms).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function copiarNas() {
  if (!db.all('clients').length && !db.all('bookings').length) return; // nunca guarda uma cópia vazia
  await nas('copiar', { texto: JSON.stringify(db.exportData()) });
  await db.saveSettings({ ultimaCopia: Date.now() });
}

async function pintaNas(box) {
  if (!box || !box.isConnected) return;
  let e;
  try { e = await nas('estado'); } catch (err) { box.innerHTML = `<h3>Cópia no servidor</h3><p class="muted">${h(err.message)}</p>`; return; }
  if (!e.ligado) {
    box.innerHTML = `<h3>Cópia no servidor</h3>
      <p class="muted">Guarda uma cópia num servidor seguro, sozinha, sempre que sais da app. Só tens de pôr o utilizador e a palavra-passe uma vez: ficam guardados no iPhone.</p>
      <div class="fld"><label for="n-u">Utilizador</label><input id="n-u" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
      <div class="fld"><label for="n-p">Palavra-passe</label><input id="n-p" type="password" autocomplete="current-password"></div>
      <div class="fld"><label for="n-s">Servidor</label><input id="n-s" type="url" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" value="${h(e.servidor || '')}"></div>
      <p class="hint">Só mudas o servidor se te disserem para usar outro.</p>
      <button class="btn primary" data-nl>Ligar</button>`;
    const bt = box.querySelector('[data-nl]');
    box.querySelector('#n-p').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); bt.click(); } };
    bt.onclick = async () => {
      if (bt.disabled) return;
      bt.disabled = true; bt.textContent = 'A ligar…';
      try {
        await nas('ligar', { utilizador: box.querySelector('#n-u').value, palavra: box.querySelector('#n-p').value, servidor: box.querySelector('#n-s').value });
        await copiarNas(); toast(db.all('clients').length ? 'Ligado. A primeira cópia já está no servidor' : 'Ligado');
      } catch (err) { toast(err.message); }
      pintaNas(box);
    };
    return;
  }
  box.innerHTML = `<h3>Cópia no servidor</h3>
    <p class="muted">Ligado como <b>${h(e.utilizador)}</b>${e.servidor && e.servidor !== e.servidorPadrao ? ' em <b>' + h(e.servidor.replace(/^https:\/\//, '')) + '</b>' : ''}. A app guarda uma cópia no servidor sempre que sais dela (uma por dia, as antigas ficam lá). ${e.ultima ? 'Última cópia no servidor: ' + quando(e.ultima) + '.' : 'Ainda sem cópia no servidor.'}</p>
    ${e.erro ? `<p class="hint" style="color:var(--red)">${h(e.erro)}</p>` : ''}
    <div class="row-btns"><button class="btn primary" data-nc>${icon('upload', 18)} Copiar agora</button><button class="btn" data-nr>${icon('download', 18)} Ir buscar cópia</button></div>
    <button class="btn danger-ghost" data-nd>Desligar do servidor</button>`;
  const bc = box.querySelector('[data-nc]');
  bc.onclick = async () => {
    bc.disabled = true;
    try { await copiarNas(); toast('Cópia guardada no servidor'); } catch (err) { toast(err.message); }
    pintaNas(box);
  };
  box.querySelector('[data-nr]').onclick = () => restaurarNas();
  box.querySelector('[data-nd]').onclick = async () => {
    if (!(await confirmBox('Desligar a cópia no servidor? As cópias que já lá estão não são apagadas.', 'Desligar'))) return;
    await nas('desligar'); toast('Desligado do servidor'); pintaNas(box);
  };
}

async function restaurarNas() {
  const pn = sheet(sheetHead('Cópias no servidor') + '<p class="muted">A procurar…</p>');
  let l;
  try { l = await nas('lista'); } catch (err) { pn.close(); toast(err.message); return; }
  if (!l.length) { pn.querySelector('.muted').textContent = 'Ainda não há cópias no servidor.'; return; }
  // mais recentes primeiro, seja do Mac ou do iPhone (o nome do ficheiro punha as do Mac sempre por cima)
  l.sort((x, y) => (Date.parse(y.data) || 0) - (Date.parse(x.data) || 0) || String(y.nome).localeCompare(String(x.nome)));
  pn.innerHTML = sheetHead('Cópias no servidor') + '<p class="muted">Escolhe a cópia que queres trazer para este aparelho.</p>' +
    l.slice(0, 30).map(c => `<button class="li btn" data-nome="${h(c.nome)}"><span>${c.data ? quando(Date.parse(c.data)) : h(c.nome)}${/^salao-mac-/.test(c.nome) ? ' · Mac' : /^salao-\d/.test(c.nome) ? ' · iPhone' : ''}</span><span class="muted">${Math.max(1, Math.round(c.tamanho / 1024))} KB</span></button>`).join('');
  pn.querySelectorAll('[data-nome]').forEach(b => (b.onclick = async () => {
    let data;
    try { data = JSON.parse(await nas('abrir', { nome: b.dataset.nome })); } catch (err) { toast(err.message || 'Esta cópia não é válida'); return; }
    const n = (data.dados && data.dados.clients || []).length, m = (data.dados && data.dados.bookings || []).length;
    pn.close();
    if (!(await confirmBox(`Substituir os dados deste aparelho pela cópia de ${data.criada ? new Date(data.criada).toLocaleString('pt-PT') : '?'} (${n} clientes, ${m} marcações)?`, 'Substituir', true))) return;
    try { await db.importData(data); toast('Cópia importada'); go('agenda/dia', true); } catch (err) { toast(err.message); }
  }));
}

// ---------- Definições ----------
// ---------- Cores da agenda ----------
// Cada estado tem a cor da risca (à esquerda do bloco) e a cor de fundo. Guardadas em settings.cores; vazio = originais.
export const CORES = [
  { k: 'm', nome: 'Marcação', cls: '', risca: '#A596C9', fundo: '#F8EDE7' },
  { k: 'p', nome: 'Paga', cls: 'paga', risca: '#DE8AA5', fundo: '#FCE8EF' },
  { k: 'pre', nome: 'Pré-marcação', cls: 'pre', risca: '#6F86A6', fundo: '#E6ECF3' },
  { k: 'f', nome: 'Falta', cls: 'falta', risca: '#BE3A32', fundo: '#F7E3E1' },
  { k: 'd', nome: 'Desmarcou', cls: 'desm', risca: '#8C78C4', fundo: '#EAE4F7' },
];
export function aplicarCores(cores) {
  const st = document.documentElement.style, cs = cores || db.settings().cores || {};
  CORES.forEach(x => { const v = cs[x.k] || {}; st.setProperty('--ag-' + x.k, v.risca || x.risca); st.setProperty('--ag-' + x.k + '-bg', v.fundo || x.fundo); });
}
function coresCard() {
  const cs = db.settings().cores || {};
  return `<section class="card form" data-cores><h3>Cores da agenda</h3>
    <p class="muted">Toca no quadrado para escolher a cor. A risca é a barra à esquerda de cada marcação.</p>
    ${CORES.map(x => { const v = cs[x.k] || {}; return `<div class="cor-row" data-k="${x.k}">
      <div class="cor-amostra ${x.cls}" style="background:var(--ag-${x.k}-bg);border-left-color:var(--ag-${x.k})"><b>${x.nome}</b><small>10:00 · corte</small></div>
      <label class="cor-pk"><span class="cor-sw" style="background:${v.risca || x.risca}"></span><input type="color" data-t="risca" value="${v.risca || x.risca}" aria-label="Risca de ${x.nome}">Risca</label>
      <label class="cor-pk"><span class="cor-sw" style="background:${v.fundo || x.fundo}"></span><input type="color" data-t="fundo" value="${v.fundo || x.fundo}" aria-label="Fundo de ${x.nome}">Fundo</label></div>`; }).join('')}
    <div class="row-btns"><button class="btn primary" data-csave>Guardar cores</button><button class="btn ghost" data-creset>Repor cores originais</button></div></section>`;
}
function coresLigar(el) {
  const box = el.querySelector('[data-cores]');
  const ler = () => { const o = {}; box.querySelectorAll('[data-k]').forEach(r => { o[r.dataset.k] = { risca: r.querySelector('[data-t=risca]').value.toUpperCase(), fundo: r.querySelector('[data-t=fundo]').value.toUpperCase() }; }); return o; };
  const pintar = () => box.querySelectorAll('input[type=color]').forEach(i => { i.previousElementSibling.style.background = i.value; });
  box.addEventListener('input', () => { pintar(); aplicarCores(ler()); }); // vês logo como fica
  box.querySelector('[data-csave]').onclick = async () => { await db.saveSettings({ cores: ler() }); toast('Cores guardadas'); };
  box.querySelector('[data-creset]').onclick = async () => {
    CORES.forEach(x => { const r = box.querySelector(`[data-k="${x.k}"]`); r.querySelector('[data-t=risca]').value = x.risca; r.querySelector('[data-t=fundo]').value = x.fundo; });
    pintar(); await db.saveSettings({ cores: null }); aplicarCores({}); toast('Cores originais repostas');
  };
}

// Exportar cópia (também usado pelo aviso de sincronização)
export async function exportarCopia() {
  const d = new Date(), nm = `salao-copia-${todayIso()}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.json`;
  await db.saveSettings({ ultimaCopia: Date.now() });
  const text = JSON.stringify(db.exportData());
  const file = new File([text], nm, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Cópia do salão' }); toast('Cópia guardada'); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  download(nm, text); toast('Cópia descarregada: ' + nm);
}

export function renderDefinicoes(el) {
  const s = db.settings();
  // horário por dia, de 30 em 30 min
  const mopts = (sel, a, b) => { let o = ''; for (let m = a; m <= b; m += 30) { const v = toHM(m); o += `<option${v === sel ? ' selected' : ''}>${v}</option>`; } return sel && !o.includes(`>${sel}<`) ? `<option selected>${sel}</option>` + o : o; };
  const sem = M.horarioSemana(), DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const nC = M.clients().length, nB = M.bookings().length;
  el.innerHTML = `<button class="back" data-back>‹ Voltar</button><header class="scr-hd"><div class="ttl"><h1>Definições</h1></div></header>
    <section class="card form"><h3>Salão</h3>
      <div class="fld"><label for="d-nome">Nome</label><input id="d-nome" value="${h(s.nome)}"></div>
      <div class="fld"><label>Horário de trabalho</label><div class="hor">${[1, 2, 3, 4, 5, 6, 0].map(w => { const x = sem[w]; return `<div class="hor-d${x ? '' : ' fechado'}" data-w="${w}">
        <label class="check"><input type="checkbox" data-ab${x ? ' checked' : ''}> ${DIAS[w]}</label>
        <span class="hor-h"><select data-hi aria-label="${DIAS[w]}: começo">${mopts(x ? x.ini : '10:00', 5 * 60, 14 * 60)}</select><span>às</span><select data-hf aria-label="${DIAS[w]}: fim">${mopts(x ? x.fim : '20:00', 11 * 60, 24 * 60)}</select></span><span class="hor-f">Fechado</span></div>`; }).join('')}</div>
        <button class="link" data-horcp>Pôr o horário de segunda em todos os dias abertos</button></div>
      <p class="hint">A agenda mostra sempre as 24 horas. Fora do horário de cada dia as horas ficam sombreadas (o dia todo, se estiver fechado) e as vagas só aparecem dentro do horário.</p>
      <div class="fld"><label for="d-rm">O mês do salão fecha</label><select id="d-rm"><option value="domingo"${(s.regraMes || 'domingo') === 'domingo' ? ' selected' : ''}>No último domingo do mês</option><option value="dia"${s.regraMes === 'dia' ? ' selected' : ''}>Num dia fixo</option></select></div>
      <div class="fld" data-difld><label for="d-di">O mês começa no dia</label><select id="d-di">${Array.from({ length: 28 }, (_, i) => i + 1).map(x => `<option${x === s.diaInicio ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
      <p class="hint" data-mex></p>
      <button class="btn primary" data-save>Guardar</button></section>
    ${coresCard()}
    <section class="card"><h3>Cópia de segurança</h3>
      <p class="muted">Os teus dados (${nC} clientes, ${nB} marcações) só existem neste aparelho. Guarda uma cópia com frequência, por exemplo no Google Drive, iCloud ou email.${s.ultimaCopia ? ' Última cópia: ' + new Date(s.ultimaCopia).toLocaleDateString('pt-PT') + '.' : ''}</p>
      <div class="row-btns"><button class="btn primary" data-exp>${icon('download', 18)} Exportar cópia</button><label class="btn">${icon('upload', 18)} Importar cópia<input type="file" accept=".json,application/json" data-imp hidden></label></div>
      <p class="hint">Importar uma cópia substitui tudo o que está neste aparelho pelo que está na cópia.</p></section>
    <section class="card"><h3>Agenda para análise (sem clientes)</h3>
      <p class="muted">Ficheiro só com dia, hora, serviços, durações e estado de cada marcação, para estudar as sobreposições. Não leva nomes, telefones, notas, preços nem fichas: cada cliente aparece só como um código ao acaso.</p>
      <button class="btn" data-anal>${icon('download', 18)} Exportar agenda para análise</button></section>
    <section class="card"><h3>Importar bloqueios</h3>
      <p class="muted">Junta bloqueios a partir de um ficheiro (por exemplo, os feriados do ano). Não apaga nada; os que já existem não se repetem.</p>
      <label class="btn">${icon('upload', 18)} Importar bloqueios<input type="file" accept=".json,application/json" data-bimp hidden></label></section>
    ${NAS ? '<section class="card" data-nas><h3>Cópia no servidor</h3><p class="muted">A verificar…</p></section>' : ''}
    <section class="card"><h3>Fichas provisórias da Zappy</h3>
      <p class="muted">Junta clientes da Zappy a partir do ficheiro que te preparei. Ficam como fichas provisórias, com os dados e o histórico da Zappy em caixas à parte. Não apaga nada do que já tens: se o nº de cliente já existir, só junta as caixas da Zappy.</p>
      <label class="btn">${icon('upload', 18)} Importar fichas da Zappy<input type="file" accept=".json,application/json" data-zimp hidden></label></section>
    <section class="card"><h3>Apagar tudo</h3><p class="muted">Apaga todos os dados deste aparelho. Não dá para desfazer.</p><button class="btn danger-ghost" data-wipe>Apagar todos os dados</button></section>`;
  const q = x => el.querySelector(x);
  q('[data-back]').onclick = back;
  coresLigar(el);
  const mex = () => {
    const dom = q('#d-rm').value === 'domingo', d = +q('#d-di').value;
    q('[data-difld]').hidden = dom;
    q('[data-mex]').textContent = dom ? 'Cada mês fecha no último domingo e o seguinte abre na segunda. Ex.: Dezembro 2026 vai de 30 nov a 27 dez. Podes acertar um mês em Definir meses.'
      : d === 1 ? 'Cada mês vai do dia 1 ao último dia do mês.' : `Ex.: o mês de Dezembro vai de ${d} de novembro a ${d - 1} de dezembro.`;
  };
  q('#d-di').onchange = mex; q('#d-rm').onchange = mex; mex();
  el.querySelectorAll('.hor-d [data-ab]').forEach(c => (c.onchange = () => c.closest('.hor-d').classList.toggle('fechado', !c.checked)));
  q('[data-horcp]').onclick = () => {
    const seg = el.querySelector('.hor-d[data-w="1"]'), hi = seg.querySelector('[data-hi]').value, hf = seg.querySelector('[data-hf]').value;
    el.querySelectorAll('.hor-d').forEach(r => { if (r.querySelector('[data-ab]').checked) { r.querySelector('[data-hi]').value = hi; r.querySelector('[data-hf]').value = hf; } });
    toast('Falta carregar em Guardar');
  };
  q('[data-save]').onclick = async () => {
    const horario = {};
    for (const r of el.querySelectorAll('.hor-d')) {
      const w = +r.dataset.w, ini = r.querySelector('[data-hi]').value, fim = r.querySelector('[data-hf]').value;
      if (!r.querySelector('[data-ab]').checked) { horario[w] = null; continue; }
      if (fim <= ini) { toast(`${DIAS[w]}: a hora de fim tem de ser depois do começo`); return; }
      horario[w] = { ini, fim };
    }
    const ab = Object.values(horario).filter(Boolean);
    if (!ab.length) { toast('Deixa pelo menos um dia aberto'); return; }
    // horaIni/horaFim: o horário geral (o mais cedo e o mais tarde), para o que ainda não vê o horário por dia
    const hi = Math.floor(Math.min(...ab.map(x => toMin(x.ini))) / 60), hf = Math.ceil(Math.max(...ab.map(x => toMin(x.fim))) / 60);
    await db.saveSettings({ nome: q('#d-nome').value.trim() || 'O meu salão', horario, horaIni: hi, horaFim: hf, regraMes: q('#d-rm').value, diaInicio: +q('#d-di').value });
    toast('Definições guardadas');
  };
  q('[data-exp]').onclick = exportarCopia;
  q('[data-anal]').onclick = exportarAnalise;
  q('[data-imp]').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let data; try { data = JSON.parse(await f.text()); } catch (err) { toast('Este ficheiro não é uma cópia válida'); return; }
    const n = (data.dados && data.dados.clients || []).length, m = (data.dados && data.dados.bookings || []).length;
    if (!(await confirmBox(`Substituir os dados deste aparelho pela cópia de ${data.criada ? new Date(data.criada).toLocaleString('pt-PT') : '?'} (${n} clientes, ${m} marcações)?`, 'Substituir', true))) return;
    try { await db.importData(data); toast('Cópia importada'); go('agenda/dia', true); } catch (err) { toast(err.message); }
  };
  if (NAS) pintaNas(q('[data-nas]'));
  q('[data-bimp]').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let data; try { data = JSON.parse(await f.text()); } catch (err) { toast('Este ficheiro não é válido'); return; }
    if (!data || data.app !== 'salao-bloqueios' || !Array.isArray(data.bloqueios)) { toast('Este ficheiro não é de bloqueios'); return; }
    const hm = /^\d{2}:\d{2}$/, ok = data.bloqueios.filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.data) && hm.test(x.inicio) && hm.test(x.fim) && x.fim > x.inicio);
    const ja = new Set(db.all('blocks').map(k => [k.data, k.inicio, k.fim, k.motivo || ''].join('|')));
    const novos = ok.filter(x => !ja.has([x.data, x.inicio, x.fim, x.motivo || ''].join('|')));
    if (!novos.length) { toast(ok.length ? 'Estes bloqueios já estão todos na agenda' : 'O ficheiro não tem bloqueios'); return; }
    if (!(await confirmBox(`Juntar ${novos.length} bloqueios à agenda${data.nome ? ' (' + data.nome + ')' : ''}?`, 'Juntar'))) return;
    for (const x of novos) await db.put('blocks', { data: x.data, inicio: x.inicio, fim: x.fim, motivo: String(x.motivo || '').trim(), rep: '' });
    toast(novos.length + ' bloqueios juntados' + (ok.length > novos.length ? ` (${ok.length - novos.length} já existiam)` : ''));
  };
  q('[data-zimp]').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let data; try { data = JSON.parse(await f.text()); } catch (err) { toast('Este ficheiro não é válido'); return; }
    if (!data || data.app !== 'salao-zappy' || !Array.isArray(data.clientes)) { toast('Este ficheiro não é das fichas da Zappy'); return; }
    if (!(await confirmBox(`Juntar ${data.clientes.length} fichas provisórias da Zappy?`, 'Juntar'))) return;
    let novas = 0, juntas = 0; const falhas = [];
    for (const z of data.clientes) {
      const n = parseInt(z.num, 10); if (!n || !z.nome) { falhas.push(z.nome || '?'); continue; }
      const zap = { obs: String(z.obs || '').trim(), hist: (z.hist || []).filter(x => x && (x.data || x.servico)) };
      const ja = M.clients().find(c => +c.num === n);
      if (ja) { await juntarZappy(ja, zap); juntas++; continue; }
      if (M.clients().some(c => (c.familia || []).some(x => +x.num === n))) { falhas.push(n + ' ' + z.nome); continue; }
      const datas = zap.hist.map(x => x.data).filter(Boolean).sort();
      await db.put('clients', { num: n, nome: String(z.nome).trim(), tel: String(z.tel || '').trim(), disp: '', obs: '', formula: '', formulas: [], familia: [], precos: {}, criada: datas[0] || todayIso(), provisoria: true, zappy: zap });
      novas++;
    }
    toast(`${novas} fichas novas${juntas ? ', ' + juntas + ' já existiam (juntei as marcações novas)' : ''}${falhas.length ? '. Não entraram: ' + falhas.join(', ') : ''}`);
  };
  q('[data-wipe]').onclick = async () => {
    if (!(await confirmBox('Apagar TODOS os dados deste aparelho? Faz antes uma cópia se tiveres dúvidas.', 'Apagar tudo', true))) return;
    await db.wipe(); toast('Dados apagados'); go('agenda/dia', true);
  };
}

// Junta a Zappy a uma ficha que já existe sem apagar nada: as linhas que já lá estão (e as que já passaste
// para a app) ficam; entram só as que faltam. Uma linha «Serviço por indicar» sai quando chega a visita real desse dia.
// As observações só entram se a ficha não as tem e não as apagaste depois de as passar.
async function juntarZappy(c, zap) {
  const cur = c.zappy || {}, hist = (cur.hist || []).slice(), k = x => [x.data, x.hora, x.servico].join('|'), tem = new Set(hist.map(k));
  const dias = new Set(M.clientBookings(c.id).filter(b => b.estado !== 'cancelada').map(b => b.data));
  // linhas que já desdobraste (x.de = visita original) contam como já cá estando
  const desd = new Set(hist.filter(x => x.de).map(x => x.data + '|' + x.de));
  // as que já estavam ganham o detalhe dos serviços (itens), para as poderes desdobrar
  zap.hist.forEach(x => { if (x.itens) { const o = hist.find(y => k(y) === k(x)); if (o && !o.itens) o.itens = x.itens; } });
  const novas = zap.hist.filter(x => !tem.has(k(x)) && !desd.has(x.data + '|' + x.servico));
  const reais = new Set(novas.filter(x => !/por indicar/.test(x.servico || '')).map(x => x.data));
  const fica = hist.filter(x => x.feito || !/por indicar/.test(x.servico || '') || !reais.has(x.data));
  novas.forEach(x => { if (dias.has(x.data)) x.feito = true; });
  const obs = cur.obs || ((c.zappyApagado || {}).obs ? '' : zap.obs);
  c.zappy = { obs, hist: fica.concat(novas) };
  if (!c.zappy.obs) delete c.zappy.obs;
  if (!c.zappy.hist.length) delete c.zappy.hist;
  if (!c.zappy.obs && !c.zappy.hist) delete c.zappy;
  await db.put('clients', c);
}

// Agenda para análise: sem dados das clientes (nem nome, telefone, notas, preços); a cliente é só um código
// ao acaso, que muda em cada exportação (serve para saber que duas marcações são da mesma pessoa)
function exportarAnalise() {
  const cod = new Map(), k = id => { if (!id) return null; if (!cod.has(id)) cod.set(id, 'c' + (cod.size + 1)); return cod.get(id); };
  const est = b => (b.pago ? 'paga' : M.isDesm(b) ? 'desmarcou' : b.estado);
  const bks = M.bookings().slice().sort((a, b) => (a.data + a.inicio).localeCompare(b.data + b.inicio));
  // ordem dos códigos baralhada: o nº não diz quem veio primeiro
  const ids = [...new Set(bks.map(b => b.clientId).filter(Boolean))].sort(() => Math.random() - .5); ids.forEach(k);
  const s = db.settings();
  const out = {
    app: 'salao-analise', criada: new Date().toISOString(), horario: { abre: s.horaIni, fecha: s.horaFim, semana: M.horarioSemana() },
    servicos: M.services().map(x => ({ id: x.id, nome: x.nome, cat: x.cat || '', dur: x.dur || null })),
    marcacoes: bks.map(b => ({ d: b.data, h: b.inicio, fim: toHM(M.bEnd(b)), est: est(b), cli: k(b.clientId), serv: (b.items || []).map(i => ({ id: i.serviceId || null, nome: i.nome, dur: +i.dur || 0 })), ...(b.zappy || M.bZappy(b) ? { zappy: true } : {}), ...(b.serie ? { serie: true } : {}), ...(b.oculta ? { oculta: true } : {}) })),
    bloqueios: db.all('blocks').map(x => ({ d: x.data, ini: x.inicio, fim: x.fim, rep: x.rep || '', ate: x.ate || '' })),
  };
  download('agenda-analise-' + todayIso() + '.json', JSON.stringify(out));
  toast(out.marcacoes.length + ' marcações exportadas (sem clientes)');
}
