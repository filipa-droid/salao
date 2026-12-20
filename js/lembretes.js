// Lembretes por WhatsApp: na véspera (a partir das 08:00) a agenda mostra quantas clientes de amanhã ainda não foram lembradas.
// A app não envia sozinha: cada botão abre o WhatsApp com a mensagem já escrita; ao tocar fica marcado (booking.lembrete = data/hora).
import * as db from './db.js';
import * as M from './model.js';
import { h, icon, sheet, sheetHead, toast, todayIso, addIso, parse, dWeek } from './util.js';
import { waNum } from './espera.js';

export const HORA = 8; // a partir de que hora da véspera aparece o aviso
export const TXT0 = 'Olá {nome}! Lembramos a sua marcação amanhã, {dia}, às {hora} ({servicos}). Até amanhã! 💜';
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const texto = () => db.settings().lembreteTxt || TXT0;

// marcações a lembrar num dia: marcadas/pré-marcadas, sem faltas nem desmarcadas
// juntam-se as da mesma pessoa (cliente + familiar) nesse dia numa só mensagem
export function doDia(d) {
  const L = M.agendaDay(d).filter(b => M.active(b) && !M.isDesm(b) && b.estado !== 'falta' && b.clientId); // também as que vieram da Zappy (as futuras são marcações reais)
  const g = new Map();
  for (const b of L) { const k = b.clientId + '|' + (b.famId || ''); g.has(k) ? g.get(k).push(b) : g.set(k, [b]); }
  return [...g.values()];
}
// por enviar: ainda sem lembrete e com telemóvel na ficha
const temTel = bs => { const c = M.client(bs[0].clientId); return !!(c && c.tel); };
export const porEnviar = d => doDia(d).filter(bs => temTel(bs) && !bs.every(b => b.lembrete)).length;
// número do aviso na agenda: só a partir das 08:00 da véspera
// Abrir sempre na app escolhida (por defeito o WhatsApp Business): os links wa.me podem cair no WhatsApp normal
// ou numa página web; por isso abre-se pelo esquema da app. «link» = wa.me normal.
// Sem recurso automático: o iPhone pode mostrar «Abrir na app?» e um temporizador cortava esse aviso.
const ESQ = { business: 'whatsapp-business', normal: 'whatsapp' };
export const waApp = () => db.settings().waApp || 'business';
// copiar texto (nome da cliente) para colar ao guardar o contacto no WhatsApp; na app nativa o navigator.clipboard pode não existir
export function copiar(t) {
  try { if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(t).catch(() => copiaVelha(t)); return; } } catch (e) { /* segue */ }
  copiaVelha(t);
}
function copiaVelha(t) {
  const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length);
  try { document.execCommand('copy'); } catch (e) { /* sem cópia */ }
  ta.remove();
}
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[href^="https://wa.me/"]'); if (!a || e.defaultPrevented) return;
  if (a.dataset.nome) { copiar(a.dataset.nome); toast('Nome copiado: ' + a.dataset.nome); } // para colar ao guardar o contacto
  if (!ESQ[waApp()]) return;
  const u = new URL(a.href), tel = u.pathname.replace(/\D/g, ''), txt = u.searchParams.get('text');
  e.preventDefault();
  location.href = `${ESQ[waApp()]}://send?phone=${tel}${txt ? '&text=' + encodeURIComponent(txt) : ''}`;
});

export function avisoN() { return new Date().getHours() >= HORA ? porEnviar(addIso(todayIso(), 1)) : 0; }

// nome de serviço da Zappy sem «NEW» nem preços («NEW Coloração Raiz 50€ -65€» → «Coloração Raiz»)
const limpaZ = n => String(n || '').replace(/^\s*NEW\s+/i, '').replace(/[-–+]?\s*\d+(?:[.,]\d+)?\s*€/g, '').replace(/[\s·\-–]+$/, '').replace(/\s{2,}/g, ' ').trim();
// nome dos serviços como a cliente os vê: o «Nome na mensagem à cliente» do serviço, se tiver; sem repetidos
export function servCli(bs) {
  const n = bs.flatMap(b => (b.items || []).map(i => { const sv = i.serviceId && M.service(i.serviceId); return (sv && sv.nomeCli) || (sv && sv.zappy ? limpaZ(i.nome) : i.nome); })).filter(Boolean);
  return M.juntaServ([...new Set(n)]);
}

export function mensagem(bs, d, txt = texto()) {
  const x = parse(d), nome = M.whoUm(bs[0]).trim().split(/\s+/)[0] || '';
  const serv = servCli(bs);
  const fill = { nome, dia: DIAS[x.getDay()] + ' ' + String(x.getDate()).padStart(2, '0') + '/' + String(x.getMonth() + 1).padStart(2, '0'), hora: bs[0].inicio, servicos: serv };
  let t = txt.replace(/\{(nome|dia|hora|servicos)\}/g, (_, k) => fill[k]);
  if (!serv) t = t.replace(/\s*\(\s*\)/, ''); // sem serviços: tira os parênteses vazios
  return t;
}

export function lembretesSheet(d0 = addIso(todayIso(), 1)) {
  let d = d0, editar = false;
  const pn = sheet(sheetHead('Lembretes por WhatsApp') + '<div class="form lemb" data-box></div>', { wide: true });
  const box = pn.querySelector('[data-box]');
  const draw = () => {
    const G = doDia(d), falta = porEnviar(d);
    const card = bs => {
      const c = M.client(bs[0].clientId), tel = c && c.tel ? waNum(c.tel) : '', env = bs.every(b => b.lembrete);
      const quando = env ? new Date(Math.max(...bs.map(b => b.lembrete))) : null;
      return `<div class="card lemb-c${env ? ' feito' : ''}">
        <div class="esp-top"><b>${M.blDot(c)}${h(M.whoName(bs[0]))}</b><span class="pill">${bs.map(b => b.inicio).join(' · ')}</span></div>
        <small class="muted">${h(M.juntaServ(bs.map(M.bServ)))}</small>
        ${env ? `<small class="lemb-ok">${icon('check', 14)} Lembrete enviado ${quando.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' })} às ${quando.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</small>` : ''}
        <div class="esp-acts">${tel ? `<a class="btn sm${env ? '' : ' primary'}" data-wa="${bs.map(b => b.id).join(',')}" data-nome="${h(M.whoUm(bs[0]).trim())}" href="https://wa.me/${tel}?text=${encodeURIComponent(mensagem(bs, d))}" target="_blank" rel="noopener">${env ? 'Enviar outra vez' : 'Enviar no WhatsApp'}</a>` : '<small class="muted">Sem telemóvel na ficha</small>'}
          ${env ? `<button class="btn sm" data-desf="${bs.map(b => b.id).join(',')}">Ainda não enviei</button>` : tel ? `<button class="btn sm" data-marca="${bs.map(b => b.id).join(',')}">Já lembrei</button>` : ''}</div></div>`;
    };
    box.innerHTML = `<div class="esp-nav"><button class="icon-btn bd sm" data-prev aria-label="Dia anterior">${icon('left', 18)}</button><b>${h(dWeek(d))}${d === addIso(todayIso(), 1) ? ' (amanhã)' : ''}</b><button class="icon-btn bd sm" data-next aria-label="Dia seguinte">${icon('right', 18)}</button></div>
      <p class="esp-livre">${G.length ? (falta ? `Faltam ${falta} de ${G.filter(temTel).length}` : 'Todas lembradas ✓') : 'Sem marcações neste dia'}</p>
      ${editar ? `<label class="lemb-ed">Mensagem<textarea data-txt rows="4">${h(texto())}</textarea><small class="muted">Escreve {nome}, {dia}, {hora} e {servicos} onde queres que entrem. O nome com que cada serviço aparece muda-se em Serviços › (serviço) › «Nome na mensagem à cliente».</small></label>
        <div class="row-btns"><button class="btn sm" data-repor>Repor a original</button><button class="btn sm primary" data-guardar>Guardar mensagem</button></div>`
        : `<button class="btn sm" data-editar>${icon('note', 16)} Mudar a mensagem</button>`}
      <label class="lemb-app">Abrir em <select data-waapp><option value="business"${waApp() === 'business' ? ' selected' : ''}>WhatsApp Business</option><option value="normal"${waApp() === 'normal' ? ' selected' : ''}>WhatsApp</option><option value="link"${waApp() === 'link' ? ' selected' : ''}>Link wa.me (o iPhone escolhe)</option></select></label>
      <div class="cards">${G.map(card).join('')}</div>`;
  };
  const marca = async (ids, v) => { for (const id of ids.split(',')) { const b = db.get('bookings', id); if (!b) continue; if (v) b.lembrete = v; else delete b.lembrete; await db.put('bookings', b); } draw(); };
  box.addEventListener('change', async e => { if (e.target.matches('[data-waapp]')) { await db.saveSettings({ waApp: e.target.value }); toast('Passa a abrir no ' + e.target.selectedOptions[0].text); } });
  box.addEventListener('click', async e => {
    const a = e.target.closest('a[data-wa]');
    if (a) { setTimeout(() => marca(a.dataset.wa, Date.now()), 300); return; } // deixa o link abrir primeiro
    const x = e.target.closest('button'); if (!x) return;
    if (x.hasAttribute('data-prev')) { d = addIso(d, -1); draw(); }
    else if (x.hasAttribute('data-next')) { d = addIso(d, 1); draw(); }
    else if (x.hasAttribute('data-editar')) { editar = true; draw(); box.querySelector('[data-txt]').focus(); }
    else if (x.hasAttribute('data-repor')) box.querySelector('[data-txt]').value = TXT0;
    else if (x.hasAttribute('data-guardar')) { const v = box.querySelector('[data-txt]').value.trim(); await db.saveSettings({ lembreteTxt: v && v !== TXT0 ? v : '' }); editar = false; toast('Mensagem guardada'); draw(); }
    else if (x.dataset.marca) marca(x.dataset.marca, Date.now());
    else if (x.dataset.desf) marca(x.dataset.desf, null);
  });
  draw();
  return pn;
}
