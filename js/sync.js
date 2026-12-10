// Sincronização entre aparelhos (app do Mac e app do iPhone) através do servidor da «Cópia no servidor».
// Só funciona dentro das apps nativas (que falam com o servidor); no browser não faz nada.
//
// No servidor há um único ficheiro (agenda-sync.json) com todos os dados, no mesmo formato de uma cópia.
// Cada aparelho lê-o, junta-o com o que tem (registo a registo: fica a alteração mais recente, pelo
// updatedAt; o que foi apagado fica em «apagados» e ganha a uma alteração mais antiga) e volta a gravá-lo.
// Se outro aparelho gravou entretanto, o servidor recusa (ETag) e repete-se.
import * as db from './db.js';
import { h, icon } from './util.js';

const NAS = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nas;
const nas = (cmd, x) => NAS.postMessage(Object.assign({ cmd }, x || {}));
export const disponivel = !!NAS;

const DIA = 86400000;
const GUARDA_APAGADOS = 365 * DIA; // o registo do que se apagou fica um ano
const KEY = 'salao.sync';

// ---------- Junção (função pura, testável) ----------
const t = o => (o && o.updatedAt) || 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// local e remoto: { clients: [...], bookings: [...], ..., apagados: [...] }. remoto pode ser null.
// Devolve { dados, puts, dels, remotoMudou }: puts/dels são o que muda neste aparelho.
export function juntar(local, remoto, agora = Date.now()) {
  remoto = remoto || {};
  const puts = {}, dels = {};
  let remotoMudou = false;
  const add = (o, s, x) => (o[s] || (o[s] = [])).push(x);

  // apagados: junta os dois; fica o mais recente de cada; esquece os muito antigos
  const tomb = new Map();
  for (const x of [...(local.apagados || []), ...(remoto.apagados || [])]) {
    if (!x || !x.id || agora - (x.at || 0) > GUARDA_APAGADOS) continue;
    const o = tomb.get(x.id);
    if (!o || (x.at || 0) > (o.at || 0)) tomb.set(x.id, x);
  }
  const lt = new Map((local.apagados || []).map(x => [x.id, x]));
  const rt = new Map((remoto.apagados || []).map(x => [x.id, x]));
  for (const [id, x] of tomb) {
    if (!lt.has(id) || !same(lt.get(id), x)) add(puts, 'apagados', x);
    if (!rt.has(id) || !same(rt.get(id), x)) remotoMudou = true;
  }
  for (const id of lt.keys()) if (!tomb.has(id)) add(dels, 'apagados', id);
  for (const id of rt.keys()) if (!tomb.has(id)) remotoMudou = true;

  const dados = { apagados: [...tomb.values()] };
  const stores = new Set([...Object.keys(local), ...Object.keys(remoto)]);
  stores.delete('apagados');
  for (const s of stores) {
    const L = new Map((local[s] || []).map(x => [x.id, x]));
    const R = new Map((remoto[s] || []).map(x => [x.id, x]));
    const out = [];
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      const l = L.get(id), r = R.get(id);
      let w = !l ? r : !r ? l : t(r) > t(l) ? r : l; // empate: fica o deste aparelho
      const k = tomb.get(s + '/' + id);
      if (k && (k.at || 0) >= t(w)) w = null; // apagado depois da última alteração
      if (w) out.push(w);
      if (!w) { if (l) add(dels, s, id); }
      else if (!l || !same(l, w)) add(puts, s, w);
      if (!w ? !!r : !r || !same(r, w)) remotoMudou = true;
    }
    dados[s] = out;
  }
  return { dados, puts, dels, remotoMudou };
}

// ---------- Estado (guardado só neste aparelho) ----------
function lerEstado() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
function gravarEstado(e) { try { localStorage.setItem(KEY, JSON.stringify(e)); } catch (err) {} }
export const estado = () => lerEstado();

let plataforma = { mac: false, ligado: false };
let aCorrer = null, outraVez = false, versaoEnviada = -1, etagVisto = null;

export async function sincronizar() {
  if (!disponivel) return;
  if (aCorrer) { outraVez = true; return aCorrer; }
  aCorrer = (async () => {
    try { await umaVez(); } finally { aCorrer = null; }
    if (outraVez) { outraVez = false; await sincronizar(); }
  })();
  return aCorrer;
}

async function umaVez() {
  const est = lerEstado();
  let e;
  try { e = await nas('estado'); } catch (err) { return; }
  plataforma = { mac: !!e.mac, ligado: !!e.ligado };
  if (!e.ligado) { pintar(); return; }
  try {
    for (let tent = 0; tent < 4; tent++) {
      const lv = db.localVer;
      // nada mudou aqui desde a última sincronização: pergunta só se o servidor mudou
      const r = await nas('syncLer', { etag: lv === versaoEnviada ? etagVisto : null });
      if (r.igual) break;
      let remoto = null;
      if (r.texto) {
        const d = JSON.parse(r.texto);
        if (!d || d.app !== 'salao' || !d.dados) throw new Error('O ficheiro de sincronização no servidor está estragado.');
        remoto = d.dados;
      }
      const local = db.exportData().dados;
      const m = juntar(local, remoto);
      if (Object.keys(m.puts).length || Object.keys(m.dels).length) await db.applyRemote(m.puts, m.dels);
      if (!m.remotoMudou) { etagVisto = r.etag; versaoEnviada = lv; break; }
      const texto = JSON.stringify({ app: 'salao', versao: 1, sync: 1, criada: new Date().toISOString(), dados: m.dados });
      try {
        const w = await nas('syncGravar', { texto, etag: r.etag || null });
        etagVisto = w.etag; versaoEnviada = lv; break;
      } catch (err) {
        if (err && /CONFLITO/.test(err.message || err)) continue; // outro aparelho gravou entretanto: repete
        throw err;
      }
    }
    gravarEstado({ ok: Date.now() });
  } catch (err) {
    const msg = (err && err.message) || String(err);
    gravarEstado({ ok: est.ok || 0, erro: msg, desde: est.erro ? est.desde : Date.now() });
  }
  pintar();
}

// ---------- Aviso ----------
const hora = ms => {
  const d = new Date(ms), hoje = new Date().toDateString() === d.toDateString();
  return hoje ? 'as ' + d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export function pintar() {
  const bar = document.getElementById('syncbar');
  if (!bar) return;
  const e = lerEstado();
  let html = '';
  if (plataforma.mac && !plataforma.ligado) {
    html = `<span>${icon('bell', 18)} <b>A sincronização com o iPhone está desligada.</b> Liga-a em <a href="#/definicoes">Definições › Cópia no servidor</a>.</span>`;
  } else if (plataforma.ligado && e.erro) {
    const desde = e.ok ? 'desde ' + hora(e.ok) : 'ainda';
    html = plataforma.mac
      ? `<span>${icon('bell', 18)} <b>Não foi possível sincronizar ${desde}.</b> ${h(e.erro)} Para o iPhone ficar igual, exporta uma cópia aqui e importa-a no iPhone (Menu › Definições e cópias › Importar cópia).</span>
         <span class="sb-bt"><button class="btn sm" data-sx>Exportar cópia</button><button class="btn sm" data-sr>Tentar outra vez</button></span>`
      : `<span>Sem sincronizar com o Mac ${desde}.</span><button class="btn sm" data-sr>Tentar</button>`;
  }
  bar.hidden = !html;
  bar.className = plataforma.mac ? 'sb-mac' : 'sb-ios';
  bar.innerHTML = html;
  const sx = bar.querySelector('[data-sx]'), sr = bar.querySelector('[data-sr]');
  if (sx) sx.onclick = async () => (await import('./menu.js')).exportarCopia();
  if (sr) sr.onclick = () => { sr.disabled = true; sr.textContent = 'A tentar…'; sincronizar(); };
}

// ---------- Quando sincronizar ----------
export function iniciar() {
  if (!disponivel) return;
  let timer = null, ultimaVer = db.localVer;
  // alguns segundos depois de cada alteração feita aqui
  db.onChange(() => {
    if (db.localVer === ultimaVer) return;
    ultimaVer = db.localVer;
    clearTimeout(timer); timer = setTimeout(sincronizar, 3000);
  });
  setInterval(sincronizar, 60000); // de minuto a minuto (só descarrega se o servidor mudou)
  document.addEventListener('visibilitychange', () => sincronizar()); // ao voltar à app e ao sair dela
  sincronizar();
}
