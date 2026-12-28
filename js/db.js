// Base de dados local (IndexedDB). Tudo fica guardado neste aparelho.
const DB_NAME = 'salao';
const DB_VERSION = 4;
// 'apagados': registo do que se apagou (para a sincronização apagar também nos outros aparelhos)
export const STORES = ['settings', 'clients', 'services', 'bookings', 'blocks', 'notes', 'products', 'purchases', 'consumptions', 'expenses', 'closings', 'caixas', 'espera', 'apagados'];

let dbp = null;
function open() {
  if (dbp) return dbp;
  const p = dbp = comPrazo(abrir(DB_VERSION).catch(e => {
    // Base já aberta antes por uma versão mais recente da app: abre-a tal como está (sem perder dados)
    if (e && e.name === 'VersionError') return abrir();
    throw e;
  }).then(db => {
    // Se faltar alguma store, sobe a versão só o necessário para a criar
    if (STORES.every(s => db.objectStoreNames.contains(s))) return db;
    const v = db.version + 1; db.close(); return abrir(v);
  }).then(db => {
    // o sistema pode fechar a ligação com a app aberta (Mac em suspensão, pouca memória): a seguinte abre outra
    const solta = () => { if (dbp === p) dbp = null; };
    db.onclose = solta; db.onversionchange = () => { db.close(); solta(); };
    return db;
  }), 20000);
  p.catch(() => { if (dbp === p) dbp = null; }); // não fica presa a uma abertura que falhou
  return p;
}
const comPrazo = (p, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('A base de dados não responde.')), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });
// Corre fn(base). Se a ligação tiver caído, abre outra e repete (gravar duas vezes o mesmo registo não faz mal).
const SEM_REPETIR = ['DataCloneError', 'DataError', 'QuotaExceededError', 'ConstraintError'];
async function comBase(fn, ms = 15000) {
  for (let n = 0; ; n++) {
    let p = null;
    try { p = open(); const r = await comPrazo(p.then(fn), ms + 20000 * !n); await repoe(); return r; }
    catch (e) {
      if (n >= 3 || (e && SEM_REPETIR.includes(e.name))) throw e || new Error('A gravação foi interrompida.');
      if (dbp === p) dbp = null;
      p.then(d => { try { d.close(); } catch (x) {} }, () => {});
      await new Promise(r => setTimeout(r, [0, 300, 1200][n]));
    }
  }
}
// Registos que não se conseguiram gravar: o objeto em memória pode já ter a alteração; quando a base voltar, fica o que está gravado
const porRepor = new Map();
async function repoe() {
  if (!porRepor.size) return;
  const L = [...porRepor.values()]; porRepor.clear();
  for (const { s, o } of L) try {
    const v = await tx1(await open(), s, 'readonly', st => req(st.get(o.id)));
    if (get(s, o.id) === o && v) { for (const k of Object.keys(o)) delete o[k]; Object.assign(o, v); }
  } catch (e) { porRepor.set(s + '/' + o.id, { s, o }); }
}
function abrir(v) {
  return new Promise((resolve, reject) => {
    const r = v ? indexedDB.open(DB_NAME, v) : indexedDB.open(DB_NAME);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => { const db = r.result; resolve(db); };
    r.onerror = () => reject(r.error);
    r.onblocked = () => {};
  });
}

const tx = (store, mode, fn) => comBase(db => tx1(db, store, mode, fn));
function tx1(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; }, () => {}); // o erro chega por onerror/onabort
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

// Cache em memória: a app lê tudo no arranque e escreve em ambos.
const cache = {};
export async function load() {
  for (const s of STORES) cache[s] = await tx(s, 'readonly', st => req(st.getAll()));
  await ensureNums();
  if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch (e) {} }
}
export const all = s => cache[s] || [];
export const get = (s, id) => all(s).find(x => x.id === id) || null;
export async function put(s, obj) {
  if (!obj.id) obj.id = uid();
  obj.updatedAt = Date.now();
  porRepor.delete(s + '/' + obj.id);
  try { await tx(s, 'readwrite', st => req(st.put(obj))); }
  catch (e) { if (get(s, obj.id) === obj) porRepor.set(s + '/' + obj.id, { s, o: obj }); throw e; }
  const a = cache[s] || (cache[s] = []);
  const i = a.findIndex(x => x.id === obj.id);
  if (i >= 0) a[i] = obj; else a.push(obj);
  changed();
  return obj;
}
export async function del(s, id) {
  await tx(s, 'readwrite', st => req(st.delete(id)));
  cache[s] = all(s).filter(x => x.id !== id);
  if (s !== 'apagados') {
    const t = { id: s + '/' + id, s, rid: id, at: Date.now() };
    await tx('apagados', 'readwrite', st => req(st.put(t)));
    const a = cache.apagados || (cache.apagados = []);
    const i = a.findIndex(x => x.id === t.id);
    if (i >= 0) a[i] = t; else a.push(t);
  }
  changed();
}

// Sincronização: grava o que veio do outro aparelho tal como está (sem mudar updatedAt nem registar apagados)
export async function applyRemote(puts, dels) {
  // se entretanto se mexeu nalguma coisa aqui, a alteração mais recente fica (vai na próxima sincronização)
  puts = Object.assign({}, puts); dels = Object.assign({}, dels);
  for (const o of [puts, dels]) for (const s in o) if (!STORES.includes(s)) delete o[s]; // de uma versão mais nova da app
  const tombs = new Map([...all('apagados'), ...(puts.apagados || [])].map(x => [x.id, x]));
  for (const s in puts) if (s !== 'apagados') puts[s] = puts[s].filter(o => { const c = get(s, o.id); return !c || (c.updatedAt || 0) <= (o.updatedAt || 0); });
  for (const s in dels) if (s !== 'apagados') dels[s] = dels[s].filter(id => { const c = get(s, id), k = tombs.get(s + '/' + id); return !c || !k || (c.updatedAt || 0) <= k.at; });
  await comBase(db => new Promise((resolve, reject) => {
    const t = db.transaction(STORES, 'readwrite');
    for (const s in puts) { const st = t.objectStore(s); for (const o of puts[s]) st.put(o); }
    for (const s in dels) { const st = t.objectStore(s); for (const id of dels[s]) st.delete(id); }
    t.oncomplete = resolve; t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
  }), 60000);
  for (const s in puts) {
    const a = cache[s] || (cache[s] = []);
    for (const o of puts[s]) { const i = a.findIndex(x => x.id === o.id);
      // muda o próprio objeto: um ecrã aberto que o tenha na mão fica logo com os dados novos e não os tapa ao gravar
      if (i < 0) a.push(o); else if (a[i] !== o) { for (const k of Object.keys(a[i])) delete a[i][k]; Object.assign(a[i], o); } }
  }
  for (const s in dels) { const ids = new Set(dels[s]); cache[s] = all(s).filter(x => !ids.has(x.id)); }
  ver++; subs.forEach(f => f());
}
// Nº de cliente: cada cliente e cada familiar tem um número único (para sincronizar bases de dados).
// Quem ainda não tem recebe o seguinte livre, pela ordem em que foi criada.
export function usedNums(skip) {
  const u = new Set();
  for (const c of all('clients')) { if (c.num && c.id !== skip) u.add(+c.num); for (const f of c.familia || []) if (f.num && f.id !== skip) u.add(+f.num); }
  return u;
}
export function nextNum(extra) { const u = usedNums(); for (const n of extra || []) u.add(+n); let m = 0; u.forEach(n => { if (n > m) m = n; }); return m + 1; }
async function ensureNums() {
  const cl = all('clients').slice().sort((a, b) => String(a.criada || '').localeCompare(String(b.criada || '')) || (a.updatedAt || 0) - (b.updatedAt || 0));
  const fix = [];
  for (const c of cl) {
    let ch = false;
    if (!c.num) { c.num = nextNum(); ch = true; }
    for (const f of c.familia || []) if (!f.num) { f.num = nextNum(); ch = true; }
    if (ch) fix.push(c);
  }
  if (fix.length) await tx('clients', 'readwrite', st => Promise.all(fix.map(c => req(st.put(c)))));
}
export function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

// Definições (um único registo)
const DEFAULTS = { id: 'main', nome: 'O meu salão', regraMes: 'domingo', diaInicio: 26, horaIni: 9, horaFim: 20, ultimaCopia: 0 };
export function settings() {
  const s = Object.assign({}, DEFAULTS, get('settings', 'main') || {});
  return s;
}
// Cada campo guarda a hora em que mudou (_t), para a sincronização juntar as definições campo a campo
// (um aparelho que muda o horário não apaga a mensagem do WhatsApp que o outro acabou de mudar).
export function saveSettings(patch) {
  const cur = settings(), now = Date.now(), tt = Object.assign({}, cur._t);
  for (const k of Object.keys(patch)) if (k !== 'id' && k !== '_t' && JSON.stringify(cur[k]) !== JSON.stringify(patch[k])) tt[k] = now;
  return put('settings', Object.assign(cur, patch, { id: 'main', _t: tt }));
}

// Cópia de segurança
export function exportData() {
  const data = { app: 'salao', versao: 1, criada: new Date().toISOString(), dados: {} };
  for (const s of STORES) data.dados[s] = all(s);
  return data;
}
export async function importData(data) {
  if (!data || data.app !== 'salao' || !data.dados) throw new Error('Este ficheiro não é uma cópia da app.');
  await comBase(db => new Promise((resolve, reject) => {
    const t = db.transaction(STORES, 'readwrite');
    for (const s of STORES) { const st = t.objectStore(s); st.clear(); for (const o of data.dados[s] || []) st.put(o); }
    t.oncomplete = resolve; t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
  }), 60000);
  await load();
  changed();
}
export async function wipe() { await importData({ app: 'salao', dados: {} }); }

// Aviso de mudanças para os ecrãs se redesenharem
const subs = new Set();
export function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
let pending = false;
export let ver = 0; // muda a cada alteração (para cálculos em cache)
export let localVer = 0; // muda só com alterações feitas neste aparelho (put/del/importar)
function changed() { ver++; localVer++; if (pending) return; pending = true; queueMicrotask(() => { pending = false; subs.forEach(f => f()); }); }
