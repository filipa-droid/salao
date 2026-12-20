// Lista de espera: quem pediu vaga e para quando.
// Escreve-se como se diz («sábados de manhã ou quartas à hora de almoço, durante o mês») e a app interpreta
// em preferências (dias da semana / dias certos + horário) e num período (de… até…), que se podem corrigir com toques.
// Na agenda, o botão da lista de espera mostra quem está à espera para esse dia, por horário, e se cabe numa hora livre.
import * as db from './db.js';
import * as M from './model.js';
import { primeiraVaga, livres } from './vagas.js';
import { h, icon, sheet, sheetHead, toast, todayIso, addIso, parse, iso, toMin, toHM, dWeek, dShort, norm, confirmBox, WD } from './util.js';

const WDK = { segunda: 1, seg: 1, terca: 2, quarta: 3, qua: 3, quinta: 4, qui: 4, sexta: 5, sex: 5, sabado: 6, sab: 6, domingo: 0, dom: 0 };
const WDRE = '(segunda|terca|quarta|quinta|sexta|sabado|domingo|seg|qua|qui|sex|sab|dom)s?(?:[- ]?feiras?)?';
const MESN = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESRE = '(' + MESN.join('|') + '|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)';
const mesIdx = s => MESN.findIndex(m => m.startsWith(s.slice(0, 3)));
const NUM = { uma: 1, um: 1, duas: 2, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8 };
const ORD = [1, 2, 3, 4, 5, 6, 0]; // ordem dos dias para mostrar: seg … dom

// Horários com nome (em minutos). Manhã/tarde/fim do dia vão até à abertura/fecho do salão.
function horarios() {
  const s = db.settings(), a = s.horaIni * 60, f = s.horaFim * 60;
  return [
    { k: '', nome: 'Qualquer hora', ini: a, fim: f },
    { k: 'manha', nome: 'Manhã', ini: a, fim: 13 * 60 },
    { k: 'almoco', nome: 'Hora de almoço', ini: 12 * 60, fim: 14 * 60 + 30 },
    { k: 'tarde', nome: 'Tarde', ini: 13 * 60, fim: f },
    { k: 'fimdia', nome: 'Fim do dia', ini: 17 * 60, fim: f },
  ];
}
const hor = k => horarios().find(x => x.k === k) || horarios()[0];
// janela de uma preferência (com horário com nome ou horas escritas)
const jan = r => (r.k === 'h' ? { ini: r.ini, fim: r.fim } : hor(r.k));
export function horTxt(r) {
  if (r.k !== 'h') return hor(r.k).nome;
  const s = db.settings();
  if (r.fim >= s.horaFim * 60) return 'Depois das ' + toHM(r.ini);
  if (r.ini <= s.horaIni * 60) return 'Antes das ' + toHM(r.fim);
  return toHM(r.ini) + '–' + toHM(r.fim);
}

// ---------- Interpretar o texto ----------
const lastDay = (y, m) => iso(new Date(y, m + 1, 0));
const hm = (hh, mm) => Math.min(24 * 60, (+hh) * 60 + (+mm || 0));
// dia N (do mês M, se disser): o próximo dia N a partir de hoje
function diaN(n, m, hoje) {
  const t = parse(hoje);
  if (m != null) { let d = new Date(t.getFullYear(), m, n); if (iso(d) < addIso(hoje, -60)) d = new Date(t.getFullYear() + 1, m, n); return iso(d); }
  let d = new Date(t.getFullYear(), t.getMonth(), n); if (iso(d) < hoje) d = new Date(t.getFullYear(), t.getMonth() + 1, n);
  return iso(d);
}
const mesDe = (s, hoje) => { const m = mesIdx(s), t = parse(hoje); return m < 0 ? null : m < t.getMonth() ? [t.getFullYear() + 1, m] : [t.getFullYear(), m]; };

export function interpretar(txt, hoje = todayIso()) {
  let t = ' ' + norm(txt).replace(/[.!?]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const T = parse(hoje);
  let de = null, ate = null;
  const tira = re => { let m = null; t = t.replace(re, (...a) => { m = m || a; return ' '.repeat(a[0].length); }); return m; };
  const dom = addIso(hoje, (7 - T.getDay()) % 7); // domingo desta semana
  let m;
  // --- período (de… até…) ---
  if ((m = tira(new RegExp(`\\bate (?:ao |a |o )?(?:dia )?(\\d{1,2})(?![:h]\\d|h\\b)(?:[/-](\\d{1,2})| de ${MESRE})?\\b`)))) ate = diaN(+m[1], m[2] ? +m[2] - 1 : m[3] ? mesIdx(m[3]) : null, hoje);
  if ((m = tira(new RegExp(`\\b(?:a partir d[eoa]|depois d[eoa]|desde) (?:dia )?(\\d{1,2})(?![:h]\\d|h\\b)(?:[/-](\\d{1,2})| de ${MESRE})?\\b`)))) de = diaN(+m[1], m[2] ? +m[2] - 1 : m[3] ? mesIdx(m[3]) : null, hoje);
  if ((m = tira(new RegExp(`\\b(ate|em|durante|todo o|no mes de|para) (?:o mes de )?${MESRE}\\b`)))) {
    const ym = mesDe(m[2], hoje);
    if (ym) { if (m[1] !== 'ate') de = iso(new Date(ym[0], ym[1], 1)); ate = lastDay(ym[0], ym[1]); }
  }
  if (tira(/\b(?:ate (?:ao |o )?)?(?:fim|final) do (?:mes que vem|proximo mes|mes seguinte)\b/)) ate = lastDay(T.getFullYear(), T.getMonth() + 1);
  if (tira(/\b(?:(?:durante|em) )?(?:o |no )?(?:mes que vem|proximo mes)\b/)) { de = iso(new Date(T.getFullYear(), T.getMonth() + 1, 1)); ate = lastDay(T.getFullYear(), T.getMonth() + 1); }
  if (tira(/\b(?:ate (?:ao |o )?(?:fim|final) do mes|(?:durante|em|por) (?:o |este |todo o )?mes(?: todo)?|(?:n)?este mes|todo o mes|o mes todo|no mes)\b/)) ate = lastDay(T.getFullYear(), T.getMonth());
  if (tira(/\bate (?:ao |o )?natal\b/)) ate = diaN(24, 11, hoje);
  if (tira(/\bate (?:ao |o )?(?:fim|final) do ano\b|\bate (?:a )?passagem de ano\b/)) ate = T.getFullYear() + '-12-31';
  if (tira(/\bate (?:a |ao fim da )?(?:proxima semana|semana que vem)\b/)) ate = addIso(dom, 7);
  if (tira(/\b(?:(?:durante )?(?:n)?esta semana)\b/)) ate = dom;
  if (tira(/\b(?:(?:durante |n)?a )?(?:proxima semana|semana que vem)\b/)) { de = addIso(dom, 1); ate = addIso(dom, 7); }
  if ((m = tira(/\b(?:(?:durante |n)?as )?proximas (\d+|uma|duas|tres|quatro|cinco|seis|sete|oito) semanas\b/))) ate = addIso(hoje, 7 * (NUM[m[1]] || +m[1]) - 1);
  if ((m = tira(/\b(?:(?:durante |n)?os )?proximos (\d+) dias\b/))) ate = addIso(hoje, +m[1] - 1);

  // --- pedaços por ordem: dias (da semana ou certos) e horários ---
  const tok = [];
  const acha = (re, f) => { t = t.replace(re, (...a) => { const i = a[a.length - 2]; const o = f(a); if (o) { o.i = i; tok.push(o); } return ' '.repeat(a[0].length); }); };
  const HH = '(\\d{1,2})(?:[:h](\\d{2}))?h?';
  const s = db.settings(), A = s.horaIni * 60, F = s.horaFim * 60;
  acha(new RegExp(`\\b(?:entre (?:as |a )?|das |da )${HH} (?:e |as |a |ate (?:as |a )?)(?:as )?${HH}\\b`, 'g'), a => ({ h: { k: 'h', ini: hm(a[1], a[2]), fim: hm(a[3], a[4]) } }));
  acha(new RegExp(`\\b(?:depois d[ao]s?|a partir d[ao]s?|apos as|apos a) ${HH}\\b`, 'g'), a => ({ h: { k: 'h', ini: hm(a[1], a[2]), fim: F } }));
  acha(new RegExp(`\\b(?:antes d[ao]s?|ate as|ate a) ${HH}\\b`, 'g'), a => ({ h: { k: 'h', ini: A, fim: hm(a[1], a[2]) } }));
  acha(/\b(?:(?:ao |no )?(?:fim|final) (?:do dia|da tarde)|depois do trabalho|pos[- ]?laboral|a noite|(?:a|de) noitinha)\b/g, () => ({ h: { k: 'fimdia' } }));
  acha(/\b(?:inicio da manha|logo de manha|cedo|primeira hora)\b/g, () => ({ h: { k: 'h', ini: A, fim: Math.max(A + 60, 11 * 60) } }));
  acha(/\b(?:(?:a |na |de )?hora d[eo] almoco|ao almoco|almoco|almocar)\b/g, () => ({ h: { k: 'almoco' } }));
  acha(/\b(?:de |da |na |pela |a )?manhas?\b/g, () => ({ h: { k: 'manha' } }));
  acha(/\b(?:de |da |na |pela |a |as )?tardes?\b/g, () => ({ h: { k: 'tarde' } }));
  acha(/\b(?:a qualquer hora|qualquer hora|todo o dia|o dia todo|dia inteiro)\b/g, () => ({ h: { k: '' } }));
  acha(new RegExp(`\\bas ${HH}\\b|\\b(\\d{1,2})(?:[:h](\\d{2}))h?\\b|\\b(\\d{1,2})h\\b`, 'g'), a => { const hh = a[1] || a[3] || a[5], mm = a[2] || a[4]; const x = hm(hh, mm); return x >= 6 * 60 && x <= 23 * 60 ? { h: { k: 'h', ini: x, fim: Math.min(F, x + 60) } } : null; });
  acha(/\b(?:dias? (?:uteis|de semana)|durante a semana|a semana toda)\b/g, () => ({ wd: [1, 2, 3, 4, 5] }));
  acha(/\b(?:fins? de semana|fds)\b/g, () => ({ wd: [6] }));
  acha(/\bdepois de amanha\b/g, () => ({ d: addIso(hoje, 2) }));
  acha(/\bamanha\b/g, () => ({ d: addIso(hoje, 1) }));
  acha(/\bhoje\b/g, () => ({ d: hoje }));
  acha(/\b(\d{1,2})[/-](\d{1,2})\b/g, a => ({ d: diaN(+a[1], +a[2] - 1, hoje) }));
  acha(new RegExp(`\\b(?:dia |dias )?(\\d{1,2})(?: de |/)${MESRE}\\b`, 'g'), a => ({ d: diaN(+a[1], mesIdx(a[2]), hoje) }));
  acha(/\bdias? ((?:\d{1,2}(?:,? | e | ou |,))*\d{1,2})\b/g, a => ({ ds: a[1].match(/\d{1,2}/g).map(n => diaN(+n, null, hoje)) }));
  // «de terça a sexta», «ter a sex», «entre segunda e quinta»
  const WDR2 = WDRE.replace('(segunda', '(ter|segunda');
  acha(new RegExp(`\\b(?:(?:de )?(?:as |os )?${WDR2} (?:a|ate)|entre (?:as |os )?${WDR2} e) (?:as |aos |a |o )?${WDR2}\\b`, 'g'), a => {
    const x = WDK[a[1] || a[2]] ?? 2, y = WDK[a[3]] ?? 2, i = ORD.indexOf(x), j = ORD.indexOf(y);
    return i < j ? { wd: ORD.slice(i, j + 1) } : { wd: [x, y] };
  });
  acha(new RegExp(`\\b${WDRE}\\b`, 'g'), a => ({ wd: [WDK[a[1]]] }));
  tok.sort((a, b) => a.i - b.i);

  // agrupar: os dias juntam-se até aparecer um horário; um dia depois de um grupo já completo começa outra preferência
  // («sábados de manhã ou quartas ao almoço» → 2 preferências; «sábados e quartas de manhã» → 1)
  const regras = []; let g = null;
  const novo = () => (g = { wd: [], datas: [], h: null }, regras.push(g), g);
  for (const x of tok) {
    if (x.h) {
      if (!g) novo();
      else if (g.h && g.h.k === 'h' && x.h.k === 'h' && ((g.h.fim === F && x.h.ini === A) || (g.h.ini === A && x.h.fim === F))
        && Math.max(g.h.ini, x.h.ini) < Math.min(g.h.fim, x.h.fim)) { // «depois das 10 e antes das 16:30» = uma janela só
        g.h = { k: 'h', ini: Math.max(g.h.ini, x.h.ini), fim: Math.min(g.h.fim, x.h.fim) }; continue;
      }
      else if (g.h) { const p = g; novo(); g.wd = p.wd.slice(); g.datas = p.datas.slice(); }
      g.h = x.h;
    } else {
      const temDias = g && (g.wd.length || g.datas.length);
      if (!g || (g.h && temDias)) novo();
      if (x.wd) x.wd.forEach(w => !g.wd.includes(w) && g.wd.push(w));
      for (const d of x.ds || (x.d ? [x.d] : [])) if (!g.datas.includes(d)) g.datas.push(d);
    }
  }
  const out = regras.map(r => Object.assign({ wd: r.wd.sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b)), datas: r.datas.sort() }, r.h || { k: '' }));
  // período: começa hoje (ou na data dita); sem fim dito: 4 semanas (ou até ao último dia certo que se disse)
  de = de && de > hoje ? de : hoje;
  const ult = out.flatMap(r => r.datas).sort().pop();
  const soDatas = out.length && out.every(r => r.datas.length && !r.wd.length);
  if (!ate) ate = soDatas ? ult : addIso(de, 27);
  if (ult && ult > ate) ate = ult;
  if (ate < de) ate = de;
  return { regras: out, de, ate };
}

// ---------- Quem está à espera num dia ----------
export const lista = () => db.all('espera');
const fimDe = e => e.ate || e.de || '';
// janelas de horário que esta pessoa aceita neste dia (vazio = não serve este dia)
export function janelasDia(e, d) {
  if (d < (e.de || '') || d > fimDe(e)) return [];
  const w = parse(d).getDay(), out = [];
  for (const r of e.regras || []) {
    const ok = (!r.wd.length && !r.datas.length) || r.wd.includes(w) || r.datas.includes(d);
    if (ok) out.push(jan(r));
  }
  return out;
}
// quem já tem marcação e quer antecipar só serve em dias ANTES dessa marcação (no próprio dia ou depois não faz sentido)
const antesDaMarcacao = (e, d) => { const b = ligada(e); return !b || d < b.data; };
// quem pode neste dia (dias e horas que disse), haja vaga ou não
export const doDia = d => lista().filter(e => M.client(e.clientId) && janelasDia(e, d).length && antesDaMarcacao(e, d));
// a primeira hora em que cabe neste dia, dentro das horas que disse (regras das sobreposições em vagas.js), ou null
export function vagaPara(e, d) {
  if (!janelasDia(e, d).length || !antesDaMarcacao(e, d)) return null;
  const b = ligada(e);
  return janelasDia(e, d).map(w => primeiraVaga(d, itensDe(e), w.ini, w.fim, b && b.data === d ? b.id : null)).filter(Boolean).sort((x, y) => x.s - y.s)[0] || null;
}
// sugestões do dia: só quem cabe mesmo (é isto que conta no botão da agenda)
export const cabemNoDia = d => doDia(d).filter(e => vagaPara(e, d));
// próximo dia (a partir de hoje) em que a pessoa cabe
function proxDia(e) { let d = todayIso() > (e.de || '') ? todayIso() : e.de; for (let i = 0; i < 400 && d <= fimDe(e); i++, d = addIso(d, 1)) if (vagaPara(e, d)) return d; return null; }

// marcação já feita que a cliente quer antecipar (se ainda estiver por fazer)
const ligada = e => { const b = e.bk && db.get('bookings', e.bk); return b && !b.pago && M.active(b) && b.data >= todayIso() ? b : null; };
// o que vai fazer: o da marcação que quer antecipar; senão, 30 min de mãos ocupadas (não sabemos o serviço)
const itensDe = e => { const b = ligada(e); return b ? b.items : e.items && e.items.length ? e.items : [{ nome: '', dur: 30 }]; };
const itensTxt = L => M.juntaServ(L.map(i => i.nome)) + ' (' + M.bDur({ items: L }) + ' min)';
// serviço que costuma fazer: o da última marcação dela (sem os serviços escondidos da Zappy)
function ultimoServico(clientId, famId) {
  for (const b of M.clientBookings(clientId)) {
    if (!M.ePessoa(b, clientId, famId) || b.estado === 'cancelada') continue;
    const it = (b.items || []).filter(i => { const p = M.pesItem(b, i); if (p.clientId !== clientId || p.famId !== (famId || null)) return false; const s = i.serviceId && M.service(i.serviceId); return s && !s.zappy; });
    if (it.length) return it.map(i => { const s = M.service(i.serviceId); return { serviceId: s.id, nome: s.nome, dur: +s.dur || +i.dur || 30 }; });
  }
  return [];
}

// resumo de uma preferência / do pedido todo
const wdTxt = wd => { const n = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']; return wd.map(w => n[w]).join(', '); };
function regraTxt(r) {
  const dias = [r.wd.length ? wdTxt(r.wd) : '', r.datas.length ? r.datas.map(dShort).join(', ') : ''].filter(Boolean).join(' · ') || 'Qualquer dia';
  return dias + (r.k === '' ? '' : ' · ' + horTxt(r).toLowerCase());
}
export const resumo = e => (e.regras || []).map(regraTxt).join(' ou ') + ' · até ' + dShort(fimDe(e));

// ---------- Ecrã da lista de espera (a partir da agenda) ----------
export function esperaSheet(d0) {
  let d = d0, tudo = false;
  const pn = sheet(sheetHead('Lista de espera') + '<div class="form esp" data-box></div>', { wide: true });
  const box = pn.querySelector('[data-box]');
  const draw = () => {
    const gaps = livres(d), P = doDia(d), L = P.filter(e => vagaPara(e, d)), semVaga = P.filter(e => !L.includes(e)), T = lista().filter(e => M.client(e.clientId));
    const card = (e, dia) => {
      const c = M.client(e.clientId), nome = M.whoName(e), bk = ligada(e);
      const ws = dia ? janelasDia(e, dia) : [];
      const v = dia ? vagaPara(e, dia) : null, at = v ? v.s : null;
      const hrs = dia ? (e.regras || []).filter(r => janelasDia({ de: e.de, ate: e.ate, regras: [r] }, dia).length).map(horTxt).join(' ou ') : '';
      const prox = !dia && proxDia(e);
      const tel = c && c.tel ? waNum(c.tel) : '';
      const msg = dia && at != null ? `Olá ${nome.split(' ')[0]}! Vagou uma hora ${dTxt(dia)} às ${toHM(at)}. Quer ficar com ela?` : '';
      return `<div class="card esp-c${dia && at == null ? ' nofit' : ''}">
        <div class="esp-top"><b>${M.blDot(c)}${h(nome)}</b>${dia ? `<span class="pill">${h(hrs)}</span>` : ''}</div>
        ${dia ? (at != null ? `<small class="esp-fit">✓ Cabe às ${toHM(at)}${bk ? ` (${M.bDur(bk)} min)` : ''}${v.pausa ? ' · a meio de outra marcação' : ''}${v.interrompe ? ' (apertado, até 10 min)' : ''}</small>` : '<small class="muted">Sem hora livre no horário dela</small>') : ''}
        <small class="muted">Pode: ${h(resumo(e))}${!dia ? (prox ? ' · próximo: ' + h(dWeek(prox)) : ' · já não há dias') : ''}</small>
        ${!bk && e.items && e.items.length ? `<small class="esp-bk">Quer: ${h(itensTxt(e.items))}</small>` : ''}
        ${bk ? `<small class="esp-bk">Já marcada: ${h(dWeek(bk.data))} · ${bk.inicio} · ${h(M.bServ(bk))}</small>` : ''}
        ${e.notas ? `<small class="obs">${h(e.notas)}</small>` : ''}
        <div class="esp-acts">${dia ? `<button class="btn sm primary" data-marcar="${e.id}" data-at="${at != null ? toHM(at) : ''}">${bk ? 'Passar para este dia' : 'Marcar'}</button>` : `<button class="btn sm" data-ir="${prox || ''}"${prox ? '' : ' disabled'}>Ver dia</button>`}
          ${tel ? `<a class="btn sm" data-nome="${h(nome.trim())}" href="https://wa.me/${tel}${msg ? '?text=' + encodeURIComponent(msg) : ''}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
          <button class="btn sm" data-edit="${e.id}">Editar</button><button class="icon-btn sm" data-tirar="${e.id}" aria-label="Tirar da lista">${icon('trash', 16)}</button></div></div>`;
    };
    // por horário: manhã, almoço, tarde… (pela hora em que começa a janela de cada pessoa)
    const ord = L.map(e => ({ e, ini: Math.min(...janelasDia(e, d).map(w => w.ini)) })).sort((a, b) => a.ini - b.ini || M.whoName(a.e).localeCompare(M.whoName(b.e), 'pt'));
    box.innerHTML = `<div class="seg"><button class="${tudo ? '' : 'on'}" data-tab="dia">Este dia (${L.length})</button><button class="${tudo ? 'on' : ''}" data-tab="tudo">Toda a lista (${T.length})</button></div>
      ${tudo ? '' : `<div class="esp-nav"><button class="icon-btn bd sm" data-prev aria-label="Dia anterior">${icon('left', 18)}</button><b>${h(dWeek(d))}</b><button class="icon-btn bd sm" data-next aria-label="Dia seguinte">${icon('right', 18)}</button></div>
      <p class="esp-livre">${gaps.length ? 'Livre: ' + gaps.map(g => toHM(g.a) + '–' + toHM(g.b) + (g.pausa ? ' (pausa)' : '')).join(' · ') : 'Sem horas livres neste dia'}</p>`}
      <button class="btn" data-add>${icon('plus', 18)} Pôr cliente em lista de espera</button>
      <div class="cards">${tudo ? (T.length ? T.map(e => ({ e, p: proxDia(e) || '9999' })).sort((a, b) => a.p.localeCompare(b.p)).map(x => card(x.e)).join('') : '<p class="empty">Ninguém em lista de espera.</p>')
        : (ord.length ? ord.map(x => card(x.e, d)).join('') : `<p class="empty">${semVaga.length ? 'Ninguém da lista de espera cabe neste dia.' : 'Ninguém à espera para este dia.'}</p>`)
          + (semVaga.length ? `<details class="esp-sv"><summary>${semVaga.length} ${semVaga.length === 1 ? 'pode' : 'podem'} neste dia mas não ${semVaga.length === 1 ? 'cabe' : 'cabem'} (sem hora livre no horário ${semVaga.length === 1 ? 'dela' : 'delas'})</summary>${semVaga.map(e => card(e, d)).join('')}</details>` : '')}</div>`;
  };
  box.addEventListener('click', async e => {
    const x = e.target.closest('button'); if (!x) return;
    if (x.dataset.tab) { tudo = x.dataset.tab === 'tudo'; draw(); }
    else if (x.hasAttribute('data-prev')) { d = addIso(d, -1); draw(); }
    else if (x.hasAttribute('data-next')) { d = addIso(d, 1); draw(); }
    else if (x.hasAttribute('data-add')) esperaForm({ dia: d });
    else if (x.dataset.edit) esperaForm({ edit: db.get('espera', x.dataset.edit) });
    else if (x.dataset.ir) { d = x.dataset.ir; tudo = false; draw(); }
    else if (x.dataset.tirar) { const en = db.get('espera', x.dataset.tirar); if (en && await confirmBox(`Tirar ${M.whoName(en)} da lista de espera?`, 'Tirar', true)) { await db.del('espera', en.id); toast('Tirada da lista de espera'); } }
    else if (x.dataset.marcar) {
      const en = db.get('espera', x.dataset.marcar); if (!en) return;
      const { bookingForm } = await import('./marcacao.js');
      const bk = ligada(en), ini = x.dataset.at || toHM(Math.min(...janelasDia(en, d).map(w => w.ini)));
      // já marcada noutro dia: abre essa marcação já com o dia e a hora novos (é só guardar)
      if (bk) bookingForm({ edit: Object.assign(JSON.parse(JSON.stringify(bk)), { data: d, inicio: ini }) });
      else bookingForm({ data: d, inicio: ini, clientId: en.clientId, famId: en.famId || null, itens: en.items });
    }
  });
  const un = db.onChange(() => { if (box.isConnected) draw(); else un(); });
  draw();
  return pn;
}
const dTxt = d => { const x = parse(d); return d === todayIso() ? 'hoje' : d === addIso(todayIso(), 1) ? 'amanhã' : ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][x.getDay()] + ', dia ' + x.getDate(); };
// número para o WhatsApp: só algarismos, com o indicativo de Portugal se não tiver
export function waNum(tel) { let n = String(tel).replace(/[^\d+]/g, ''); if (n.startsWith('+')) return n.slice(1); if (n.startsWith('00')) return n.slice(2); return n.length === 9 ? '351' + n : n; }

// ---------- Pôr / editar na lista de espera ----------
export function esperaForm({ edit, dia, clientId, famId } = {}) {
  const e = edit ? JSON.parse(JSON.stringify(edit)) : { clientId: clientId || null, famId: famId || null, txt: '', regras: [], de: todayIso(), ate: addIso(todayIso(), 27), notas: '', bk: null };
  let mexeu = !!edit; // regras mudadas à mão: o texto já não as reescreve sem perguntar
  const pn = sheet(sheetHead(edit ? 'Lista de espera' : 'Pôr em lista de espera') + `<div class="form">
    <div class="fld"><label for="e-cli">Cliente</label><div data-clibox></div></div>
    <div data-bkbox></div>
    <div data-svbox></div>
    <div class="fld"><label for="e-txt">Quando pode?</label><textarea id="e-txt" rows="2" placeholder="Ex.: sábados de manhã ou quartas à hora de almoço, durante o mês">${h(e.txt || '')}</textarea>
      <p class="hint">Escreve como ela te disse. Em baixo vês o que a app percebeu e podes corrigir com toques.</p></div>
    <div data-regras></div>
    <div class="row2"><div class="fld"><label for="e-de">De</label><input type="date" id="e-de" value="${e.de}"></div><div class="fld"><label for="e-ate">Até</label><input type="date" id="e-ate" value="${e.ate}"></div></div>
    <div class="fld"><label for="e-notas">Notas</label><input id="e-notas" placeholder="Ex.: madeixas, quer antes do jantar de Natal" value="${h(e.notas || '')}"></div>
    <button class="btn primary big" data-save>${edit ? 'Guardar' : 'Pôr em lista de espera'}</button>${edit ? '<button class="btn danger-ghost" data-del>Tirar da lista de espera</button>' : ''}</div>`);
  const q = s => pn.querySelector(s);
  // --- cliente (procura como na marcação) ---
  function cliBox() {
    const c = M.client(e.clientId);
    if (c) {
      q('[data-clibox]').innerHTML = `<div class="chosen"><span><b>${M.blDot(c)}${h(M.whoName(e))}</b>${c.tel ? `<small>${h(c.tel)}</small>` : ''}</span><button class="link" data-chg>Trocar</button></div>`;
      q('[data-chg]').onclick = () => { e.clientId = null; e.famId = null; e.bk = null; e.items = undefined; cliBox(); };
    } else {
      q('[data-clibox]').innerHTML = '<input id="e-cli" autocomplete="off" placeholder="Nome, telemóvel ou nº" autofocus><div class="sugs" data-sugs></div>';
      const inp = q('#e-cli');
      inp.oninput = () => {
        const v = inp.value.trim(), L = v ? M.searchClients(v).slice(0, 30) : [], hit = v ? M.byNum(v) : null;
        q('[data-sugs]').innerHTML = (hit && hit.f ? `<button data-cid="${hit.c.id}" data-fid="${hit.f.id}"><b>${h(hit.f.nome)}</b><small>família de ${h(hit.c.nome)}</small></button>` : '')
          + L.map(c => `<button data-cid="${c.id}"><b>${M.blDot(c)}${h(c.nome)}</b><small>${h(c.tel || '')}</small></button>`).join('') + (v && !L.length ? '<p class="muted" style="padding:8px 12px">Nenhuma cliente com esse nome</p>' : '');
      };
      q('[data-sugs]').onclick = ev => { const b = ev.target.closest('[data-cid]'); if (!b) return; e.clientId = b.dataset.cid; e.famId = b.dataset.fid || null; cliBox(); setTimeout(() => q('#e-txt').focus(), 0); };
      setTimeout(() => inp.focus(), 280);
    }
    bkBox();
  }
  // marcação já feita: a lista de espera serve para a antecipar (ao passar para outro dia, é essa que muda)
  function bkBox() {
    const L = e.clientId ? M.bookings().filter(b => M.ePessoa(b, e.clientId, e.famId) && M.active(b) && !b.pago && b.data >= todayIso()).sort((a, b) => (a.data + a.inicio).localeCompare(b.data + b.inicio)) : [];
    if (!edit && e.bk === null && L.length) e.bk = L[0].id;
    q('[data-bkbox]').innerHTML = L.length ? `<div class="fld"><label>Já tem marcação</label><div class="chips">${L.slice(0, 4).map(b => `<button class="chip${e.bk === b.id ? ' on' : ''}" data-bk="${b.id}">${h(dShort(b.data))} · ${b.inicio}</button>`).join('')}<button class="chip${!e.bk ? ' on' : ''}" data-bk="">É outra marcação</button></div>
      <p class="hint">${e.bk ? 'Quer antecipar esta marcação: ao escolher uma vaga, é ela que muda de dia.' : 'Fica como pedido à parte (marcação nova).'}</p></div>` : '';
    q('[data-bkbox]').onclick = ev => { const b = ev.target.closest('[data-bk]'); if (!b) return; e.bk = b.dataset.bk || ''; bkBox(); };
    svBox();
  }
  // o que quer fazer (para a vaga ter o tempo certo): com marcação ligada é o dessa; senão escolhe-se (vem o último que fez)
  function svBox() {
    const bk = e.bk && db.get('bookings', e.bk);
    if (!e.clientId) { q('[data-svbox]').innerHTML = ''; return; }
    if (bk) { q('[data-svbox]').innerHTML = `<p class="hint">Serviço: ${h(itensTxt(bk.items))}, o da marcação.</p>`; return; }
    if (!e.items) e.items = ultimoServico(e.clientId, e.famId);
    const sel = e.items[0] ? e.items[0].serviceId : '', byCat = {};
    M.services().forEach(s => (byCat[s.cat || 'Outros'] = byCat[s.cat || 'Outros'] || []).push(s));
    q('[data-svbox]').innerHTML = `<div class="fld"><label for="e-sv">Serviço que quer</label><select id="e-sv"><option value="">Não sei (conta 30 min)</option>${Object.keys(byCat).map(k => `<optgroup label="${h(k)}">${byCat[k].map(s => `<option value="${s.id}"${s.id === sel ? ' selected' : ''}>${h(s.nome)} · ${s.dur} min</option>`).join('')}</optgroup>`).join('')}</select>
      ${e.items.length > 1 ? `<p class="hint">Da última vez: ${h(itensTxt(e.items))}. Escolher outro substitui.</p>` : ''}</div>`;
    q('#e-sv').onchange = ev => { const s = M.service(ev.target.value); e.items = s ? [{ serviceId: s.id, nome: s.nome, dur: +s.dur || 30 }] : []; svBox(); };
  }
  // --- preferências interpretadas, corrigíveis ---
  const HS = () => horarios().map(x => x.k);
  function regrasBox() {
    const R = e.regras;
    q('[data-regras]').innerHTML = `<div class="esp-regras">${R.length ? R.map((r, i) => `<div class="esp-r" data-i="${i}">
        <div class="chips wd">${ORD.map(w => `<button class="chip${r.wd.includes(w) ? ' on' : ''}" data-wd="${w}">${WD[w]}</button>`).join('')}</div>
        ${r.datas.length ? `<div class="chips">${r.datas.map(d => `<button class="chip on" data-dx="${d}">${h(dWeek(d))} ✕</button>`).join('')}</div>` : ''}
        <div class="esp-rh"><select data-h aria-label="Horário">${horarios().map(x => `<option value="${x.k}"${r.k === x.k ? ' selected' : ''}>${h(x.nome)}</option>`).join('')}${r.k === 'h' ? `<option value="h" selected>${h(horTxt(r))}</option>` : ''}</select>
        ${!r.wd.length && !r.datas.length ? '<small class="muted">todos os dias</small>' : ''}<button class="icon-btn sm" data-rx aria-label="Tirar esta preferência">${icon('x', 16)}</button></div></div>`).join('<p class="esp-ou">ou</p>')
      : '<p class="muted">Escreve em cima quando ela pode, ou toca em «+ Preferência».</p>'}</div>
      <button class="link" data-radd>+ Preferência (outro dia / horário)</button>`;
  }
  q('[data-regras]').addEventListener('click', ev => {
    const x = ev.target.closest('button'); if (!x) return;
    if (x.hasAttribute('data-radd')) { e.regras.push({ wd: [], datas: [], k: '' }); mexeu = true; return regrasBox(); }
    const r = e.regras[+x.closest('[data-i]').dataset.i];
    if (x.dataset.wd) { const w = +x.dataset.wd; r.wd = r.wd.includes(w) ? r.wd.filter(y => y !== w) : [...r.wd, w].sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b)); }
    else if (x.dataset.dx) r.datas = r.datas.filter(d => d !== x.dataset.dx);
    else if (x.hasAttribute('data-rx')) e.regras.splice(e.regras.indexOf(r), 1);
    mexeu = true; regrasBox();
  });
  q('[data-regras]').addEventListener('change', ev => {
    const s = ev.target.closest('[data-h]'); if (!s) return;
    const r = e.regras[+s.closest('[data-i]').dataset.i];
    if (s.value !== 'h') { r.k = s.value; delete r.ini; delete r.fim; }
    mexeu = true; regrasBox();
  });
  let tm;
  q('#e-txt').oninput = () => { clearTimeout(tm); tm = setTimeout(ler, 250); };
  function ler() {
    const v = q('#e-txt').value.trim(); if (!v) return;
    const r = interpretar(v);
    e.regras = r.regras; mexeu = false;
    q('#e-de').value = r.de; q('#e-ate').value = r.ate;
    q('#e-de').dispatchEvent(new Event('change')); q('#e-ate').dispatchEvent(new Event('change'));
    regrasBox();
  }
  q('[data-save]').onclick = async () => {
    clearTimeout(tm);
    if (!e.clientId) { toast('Escolhe a cliente'); return; }
    const v = q('#e-txt').value.trim();
    if (v && v !== (edit && edit.txt) && !mexeu) ler(); // escreveu e carregou logo em guardar
    if (!e.regras.length) { if (dia) e.regras = [{ wd: [], datas: [dia], k: '' }]; else { toast('Diz quando ela pode'); q('#e-txt').focus(); return; } }
    Object.assign(e, { txt: v, de: q('#e-de').value || todayIso(), ate: q('#e-ate').value || addIso(todayIso(), 27), notas: q('#e-notas').value.trim() });
    if (e.ate < e.de) { toast('O «Até» tem de ser depois do «De»'); return; }
    if (!e.bk) delete e.bk;
    if (!e.items || !e.items.length) delete e.items;
    if (!e.em) e.em = todayIso();
    await db.put('espera', e); toast(edit ? 'Lista de espera alterada' : M.whoName(e).split(' ')[0] + ' ficou em lista de espera'); pn.close();
  };
  const dl = q('[data-del]'); if (dl) dl.onclick = async () => { await db.del('espera', e.id); toast('Tirada da lista de espera'); pn.close(); };
  cliBox(); regrasBox();
  return pn;
}

// Depois de marcar (ou mudar o dia de) uma cliente que está em lista de espera: perguntar se sai da lista
export async function depoisDeMarcar(b) {
  const L = lista().filter(e => M.ePessoa(b, e.clientId, e.famId));
  for (const e of L) {
    const ok = await confirmBox(`${M.whoName(e)} está em lista de espera (${resumo(e)}). Tirar da lista?`, 'Tirar da lista', false, 'Manter na lista');
    if (ok) { await db.del('espera', e.id); toast('Tirada da lista de espera'); }
  }
}
// Pedidos cujo prazo já passou saem sozinhos
export async function limpar() {
  const t = todayIso();
  for (const e of lista()) if (fimDe(e) && fimDe(e) < t) await db.del('espera', e.id);
}
