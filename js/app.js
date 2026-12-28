// Arranque e navegação
import * as db from './db.js';
import * as sync from './sync.js';
import { $, h, icon, toast, enhanceDates, autoGrow, NAO_GUARDOU } from './util.js';
import * as agenda from './agenda.js';
import * as clientes from './clientes.js';
import * as menu from './menu.js';
import * as rel from './relatorios.js';
import * as stock from './stock.js';
import { renderEncomendas } from './encomendas.js';
import * as contab from './contab.js';
import * as fecho from './fecho.js';
import { renderDepositos } from './depositos.js';
import * as series from './series.js';
import * as precos from './precos.js';

const ROUTES = {
  agenda: (el, p) => agenda.render(el, p),
  clientes: el => clientes.renderList(el),
  cliente: (el, p) => clientes.renderFicha(el, p),
  menu: () => { go('agenda/dia', true); menu.openDrawer(); },
  servicos: el => menu.renderServicos(el),
  precos: (el, p) => precos.renderPrecos(el, p[0] === 'definicoes' ? ['defs'] : ['serv', ...p]),
  todos: (el, p) => go('precos' + (p[0] ? '/sv-' + p[0] : ''), true), // ligação antiga
  etapas: el => precos.renderPrecos(el, ['etapas']),
  calc: (el, p) => precos.renderPrecos(el, ['calc', ...(p || [])]),
  notas: el => menu.renderNotas(el),
  definicoes: el => menu.renderDefinicoes(el),
  relatorios: (el, p) => rel.render(el, p),
  stock: el => stock.renderStock(el),
  encomendas: (el, p) => renderEncomendas(el, p),
  produto: (el, p) => stock.renderProduto(el, p),
  compras: (el, p) => (p[0] === 'mes' ? stock.renderCompraMes(el, p.slice(1)) : stock.renderCompras(el)),
  consumos: (el, p) => (p[0] === 'mes' ? stock.renderConsumoMes(el, p.slice(1)) : stock.renderConsumos(el)),
  grafico: (el, p) => stock.renderGrafico(el, p),
  contabilidade: el => contab.renderContab(el),
  fecho: (el, p) => fecho.renderFecho(el, p),
  depositos: (el, p) => renderDepositos(el, p),
  despesas: (el, p) => contab.renderDespesas(el, p),
  meses: (el, p) => contab.renderMeses(el, p),
};
const TAB = { agenda: 'agenda', clientes: 'clientes', cliente: 'clientes' };

export function go(path, replace) {
  const h = '#/' + path;
  if (replace) { history.replaceState(null, '', h); route(); } else location.hash = h;
}
export function back() { if (history.length > 1 && sessionStorage.getItem('nav')) history.back(); else go('agenda/dia', true); }

let cur = '';
function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'agenda/dia').split('/');
  const name = ROUTES[parts[0]] ? parts[0] : 'agenda';
  const el = $('#screen');
  const keep = cur === location.hash ? el.scrollTop : 0;
  // a posição da grelha só se guarda depois de ela ter ido para o horário de trabalho (senão ficava nas 00:00)
  const sc = el.querySelector('[data-scroll]'), keepIn = cur === location.hash && sc && sc.dataset.pronta ? sc.scrollTop : null;
  cur = location.hash;
  menu.aplicarCores();
  ROUTES[name](el, parts.slice(1));
  enhanceDates(el); autoGrow(el);
  el.scrollTop = keep;
  if (keepIn != null) { const s2 = el.querySelector('[data-scroll]'); if (s2) requestAnimationFrame(() => (s2.scrollTop = keepIn)); }
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === (TAB[name] || '')));
  pintaLado();
}

// Ecrã grande (Mac): menu sempre aberto à esquerda
export const largo = () => matchMedia('(min-width: 1000px)').matches;
function pintaLado() {
  const sd = $('#side');
  if (!largo()) { sd.innerHTML = ''; return; }
  sd.innerHTML = `<div class="sd-hd"><b>${h(db.settings().nome)}</b></div>` + menu.menuHtml();
  sd.querySelectorAll('[data-to]').forEach(b => (b.onclick = () => go(b.dataset.to)));
}

// uma gravação que falhe nunca passa em silêncio
window.addEventListener('unhandledrejection', e => { console.error(e.reason); const r = e.reason; if (!r || r instanceof DOMException || /base de dados|interrompida/.test(r.message || '')) toast(NAO_GUARDOU); });
async function start() {
  $('#tabs').innerHTML = [['menu', 'Menu', 'menu'], ['agenda', 'Agenda', 'agenda/dia'], ['clientes', 'Clientes', 'clientes']]
    .map(([k, l, to]) => `<button data-tab="${k}" data-to="${to}">${icon(k)}<span>${l}</span></button>`).join('');
  $('#tabs').onclick = e => { const b = e.target.closest('[data-to]'); if (!b) return; if (b.dataset.tab === 'menu') menu.openDrawer(); else go(b.dataset.to); };
  try { await db.load(); } catch (e) { $('#screen').innerHTML = '<div class="empty"><p>Não foi possível abrir os dados deste aparelho.</p><p>' + e.message + '</p></div>'; return; }
  try { await (await import('./espera.js')).limpar(); } catch (e) { console.error(e); } // pedidos da lista de espera já fora de prazo
  window.addEventListener('hashchange', () => { sessionStorage.setItem('nav', '1'); route(); });
  // Dados que chegam do outro aparelho não redesenham o ecrã enquanto se escreve (perdia-se o texto): espera-se que acabe.
  // As alterações feitas aqui redesenham sempre.
  const mexidos = new WeakSet(); let verLocal = db.localVer, adiado = false;
  $('#screen').addEventListener('input', e => mexidos.add(e.target));
  const aMeio = () => [...$('#screen').querySelectorAll('input, textarea')].some(e => {
    if (e.matches('[type=date], [type=file], [type=checkbox], [type=radio]') || e.closest('.prod-ed') || e.offsetParent === null) return false; // a página do produto guarda o seu rascunho
    return e === document.activeElement || (mexidos.has(e) && !e.matches('[type=search], [data-q], [data-fl]') && e.value !== e.defaultValue);
  });
  db.onChange(() => {
    const daqui = db.localVer !== verLocal; verLocal = db.localVer;
    if (!daqui && aMeio()) { adiado = true; return; }
    adiado = false; route();
  });
  document.addEventListener('focusout', () => setTimeout(() => { if (adiado && !aMeio()) { adiado = false; route(); } }, 400));
  // iPhone: ao abrir o teclado o iOS rola a página para mostrar o campo e, ao fechá-lo, às vezes não a devolve ao topo;
  // a agenda não deixa rolar à mão, por isso o cabeçalho ficava escondido debaixo da barra de estado.
  // A página em si nunca rola (só as listas e a grelha lá dentro): fora de um campo a escrever, volta sempre ao topo.
  const aEscrever = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !a.matches('[type=date],[type=file],[type=checkbox]'); };
  const topo = () => {
    if (aEscrever()) return;
    if (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) { window.scrollTo(0, 0); document.documentElement.scrollTop = document.body.scrollTop = 0; }
    const sc = $('#screen'); if (sc.scrollTop && sc.querySelector(':scope>.grid-wrap')) sc.scrollTop = 0; // na agenda o ecrã também não rola
  };
  let tTopo; const depois = ms => { clearTimeout(tTopo); tTopo = setTimeout(topo, ms); };
  window.addEventListener('scroll', () => depois(80), { passive: true });
  $('#screen').addEventListener('scroll', () => depois(80), { passive: true });
  document.addEventListener('focusout', () => depois(350));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', () => depois(150));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) depois(100); });
  // à meia-noite (ou ao voltar à app noutro dia) a agenda passa para o dia novo
  let day = new Date().toDateString();
  const tick = () => { const d = new Date().toDateString(); if (d !== day) { day = d; route(); } };
  // ao rodar o ecrã ou mudar o tamanho da janela, a agenda volta a ajustar-se
  let rz, lastW = innerWidth; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (innerWidth === lastW) return; lastW = innerWidth; pintaLado(); if (/^#\/?agenda|^$/.test(location.hash) && !document.querySelector('.sheet')) { cur = ''; route(); } }, 250); });
  setInterval(tick, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  route();
  // Só nas apps do Mac e do iPhone. As séries «para sempre» prolongam-se (12 meses à frente) depois da primeira
  // sincronização, para não criar no Mac e no iPhone as mesmas marcações.
  const prolongar = () => series.prolongar().catch(e => console.error(e));
  Promise.race([sync.iniciar(), new Promise(r => setTimeout(r, 20000))]).catch(() => {}).then(prolongar);
  // Atualizações: ao voltar à app procura versão nova; quando chega, recarrega sozinha (se não estiveres a meio de um formulário)
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(reg => {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {});
    let pend = false;
    const reload = () => { if (document.querySelector('.sheet')) { pend = true; return; } location.reload(); };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) reload(); });
    setInterval(() => { if (pend && !document.querySelector('.sheet')) location.reload(); }, 3000);
  }
}
start();
window.__app = { db, go };
