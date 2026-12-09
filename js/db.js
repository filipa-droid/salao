// Base de dados local (IndexedDB). Tudo fica guardado neste aparelho.
const DB_NAME = 'salao';
const DB_VERSION = 2;
export const STORES = ['settings', 'clients', 'services', 'bookings', 'blocks', 'notes', 'products', 'purchases', 'consumptions', 'expenses', 'closings', 'caixas'];

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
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
  await tx(s, 'readwrite', st => req(st.put(obj)));
  const a = cache[s] || (cache[s] = []);
  const i = a.findIndex(x => x.id === obj.id);
  if (i >= 0) a[i] = obj; else a.push(obj);
  changed();
  return obj;
}
export async function del(s, id) {
  await tx(s, 'readwrite', st => req(st.delete(id)));
  cache[s] = all(s).filter(x => x.id !== id);
  changed();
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
export function saveSettings(patch) { return put('settings', Object.assign(settings(), patch, { id: 'main' })); }

// Cópia de segurança
export function exportData() {
  const data = { app: 'salao', versao: 1, criada: new Date().toISOString(), dados: {} };
  for (const s of STORES) data.dados[s] = all(s);
  return data;
}
export async function importData(data) {
  if (!data || data.app !== 'salao' || !data.dados) throw new Error('Este ficheiro não é uma cópia da app.');
  const db = await open();
  await new Promise((resolve, reject) => {
    const t = db.transaction(STORES, 'readwrite');
    for (const s of STORES) { const st = t.objectStore(s); st.clear(); for (const o of data.dados[s] || []) st.put(o); }
    t.oncomplete = resolve; t.onerror = () => reject(t.error);
  });
  await load();
  changed();
}
export async function wipe() { await importData({ app: 'salao', dados: {} }); }

// Aviso de mudanças para os ecrãs se redesenharem
const subs = new Set();
export function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
let pending = false;
export let ver = 0; // muda a cada alteração (para cálculos em cache)
function changed() { ver++; if (pending) return; pending = true; queueMicrotask(() => { pending = false; subs.forEach(f => f()); }); }
