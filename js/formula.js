// Lê a fórmula escrita na ficha («35gr 5 Farma + 45gr oxy 20v», «K7.44(5gr) + S7.4 (10gr)», «5+6 diacolor 1/1») e propõe produtos do stock e gramas.
// Marcas: S = Subrina permanente, F = Farmavita permanente, K = Koleston; por extenso também Dia/Diacolor, Dialight, Igora, Majirel.
// leFormula(txt) só interpreta; sugereFormula(txt, produtos, usual) liga ao stock. usual = { cor, ox: gramas do costume nesse serviço, ids: produtos do costume }.
const limpa = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const nm = s => parseFloat(String(s).replace(',', '.'));
const MARCAS = {
  S: ['Subrina', p => /subrina/.test(p.n) && !/demi/.test(p.n) && p.perm], F: ['Farmavita', p => /farmavita/.test(p.n) && p.perm], K: ['Koleston', p => /koleston/.test(p.n)],
  dc: ['Diacolor', p => /dia ?color/.test(p.n)], dl: ['Dialight', p => /dia ?light/.test(p.n) && !/boost/.test(p.n)],
  sd: ['Subrina Demi', p => /subrina/.test(p.n) && /demi/.test(p.n)], ig: ['Igora', p => /igora/.test(p.n)], mj: ['Majirel', p => /majirel/.test(p.n) && !/booster/.test(p.n)],
};
const RE = new RegExp([
  '(\\bt\\s*)?(\\d+(?:[.,]\\d+)?)\\s*(?:gramas?|grs?|g)\\b', // 1,2 gramas (t = total)
  'ox(?:y|i)?(?:dante|genada)?s?\\s*(\\d+(?:[.,]\\d+)?)?\\s*(?:v(?:ol\\w*)?\\b)?(?![a-z])', // 3 oxidante
  '(\\d+(?:[.,]\\d+)?)\\s*v(?:ol\\w*)?\\b', // 4 volumes
  '(\\d)\\s*/\\s*(\\d(?:[.,]\\d)?)(?!\\d)', // 5,6 fração ou proporção
  '\\b(copper|cooper|matte|red)\\s+dia\\s*light|dia\\s*light\\s+(?:boost\\s+)?(copper|cooper|matte|red)\\b', // 7,8 Dialight Boost
  '(dia\\s*light)|(dia\\s*colou?r|\\bdia\\b)|(subrina\\s+demi)|(subrina)|(farma\\w*)|(koleston)|(igora)|(majirel)', // 9–16 marcas
  '(?:\\b([skf])\\s*)?(\\d{1,2})(?:([.,/-])(\\d{1,3}))?(?!\\d)(?:\\s*([skf])\\b)?', // 17–21 cor
  '([+\\n,;])',
].join('|'), 'g');
const BR = [, , , , , , , , , 'dl', 'dc', 'sd', 'S', 'F', 'K', 'ig', 'mj'];
function tokens(txt) {
  let t = limpa(txt).replace(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/g, ' ').replace(/(\d+\s*(?:-|a|\/)\s*)?\d+\s*(?:min\w*|h\b|horas?|€|euros?)/g, ' ').replace(/\d+\s*-\s*\d+\s+total/g, ' ')
    .replace(/\d+\s*(?:[ºª%x]|pumps?\b|colher\w*|vezes|semanas?|mes(?:es)?\b|dias\b|anos?\b)/g, ' ');
  const px = t.search(/proxima/); if (px > 0 && /\d/.test(t.slice(0, px))) t = t.slice(0, px); // «próxima fazer…» não é o que se fez
  t = t.replace(/(\d+)\s+(?=ox[yi])/g, (m, n) => (+n >= 15 ? n + 'g ' : m)); // «50 oxy» = 50 g
  const R = []; let m; RE.lastIndex = 0;
  while ((m = RE.exec(t))) {
    if (!m[0]) { RE.lastIndex++; continue; }
    const b = m.findIndex((x, i) => i >= 9 && i <= 16 && x);
    if (m[2]) R.push({ k: 'g', v: nm(m[2]) });
    else if (m[4]) R.push({ k: 'ox', v: nm(m[4]) });
    else if (/^ox/.test(m[0])) { const a = R[R.length - 1]; if (!m[3] && a && a.k === 'ox') continue; R.push({ k: 'ox', v: m[3] ? nm(m[3]) : null }); }
    else if (m[5]) { const a = nm(m[5]), d = nm(m[6]), seg = t.slice(RE.lastIndex); R.push(a < d && /^\s*(?:de\s+)?(?:[skf]\s*)?\d/.test(seg) ? { k: 'fr', v: a / d } : { k: 'pr', v: d / a }); }
    else if (m[7] || m[8]) R.push({ k: 'cor', boost: { copper: 'copper', cooper: 'copper', matte: 'matte', red: 'red' }[m[7] || m[8]] });
    else if (b > 0) R.push({ k: 'mk', v: BR[b] });
    else if (m[18]) {
      const nv = +m[18], rf = m[20] || '', dup = nv > 12 && nv % 11 === 0; let s = m[19];
      if (s && ((s === '/' || s === '-') && rf.length < 2)) continue;
      if (!(nv >= 1 && nv <= 12) && !(dup && rf)) continue;
      const l = m[17] || m[21]; R.push({ k: 'cor', n: nv + (s ? '.' + rf : ''), b: l ? l.toUpperCase() : null });
    } else R.push({ k: m[0] === '\n' ? 'nl' : '+' });
  }
  return R;
}
export function leFormula(txt) {
  const linhas = [[]]; for (const x of tokens(txt)) if (x.k === 'nl') linhas.push([]); else linhas[linhas.length - 1].push(x);
  // uma linha sem cores (ex.: só o oxidante), ou a seguir a outra ainda sem oxidante, é a mesma mistura
  const S = []; for (const L of linhas) { if (!L.length) continue; const a = S[S.length - 1], cor = L.some(x => x.k === 'cor'); if (a && (!cor || !a.some(x => x.k === 'cor') || !a.some(x => x.k === 'ox'))) a.push({ k: '+' }, ...L); else S.push(L); }
  return S.map(T => {
    const cores = [], ox = []; let pend = null, fr = null, pr = null, tot = null;
    T.forEach((x, i) => {
      const nx = T[i + 1] || {}, sem = cores.filter(c => c.g == null && !c.lead);
      if (x.k === 'g') {
        const frente = ['cor', 'mk', 'ox', 'fr'].includes(nx.k) && !(nx.k === 'ox' && (T[i + 2] || {}).k === 'g' && sem.length); // «40g 20v» ou «8.3 40g 20v 60g»
        if (frente) pend = x.v;
        else { const a = T[i - 1] || {}; if (a.k === 'ox' && ox.length && ox[ox.length - 1].g == null) ox[ox.length - 1].g = x.v;
          else { let j = cores.length; while (j && cores[j - 1].g == null) j--; const G = cores.slice(j); if (G.length) { const f = G.some(c => c.f); G.forEach(c => { c.g = f ? x.v * (c.f || 0) : x.v / G.length; }); } else if (!cores.length) tot = x.v; } }
      } else if (x.k === 'fr') fr = x.v; else if (x.k === 'pr') pr = x.v;
      else if (x.k === 'ox') { ox.push({ v: x.v, g: pend }); pend = null; }
      else if (x.k === 'cor') { const c = { n: x.n, b: x.b, boost: x.boost, i, f: fr, g: null }; if (pend != null) { c.g = pend; c.lead = true; pend = null; } cores.push(c); fr = null; }
    });
    // «35g 4+5»: as gramas à frente valem para as cores seguintes que não têm as suas
    cores.forEach((c, k) => { if (!c.lead) return; let j = k + 1; while (cores[j] && cores[j].g == null) j++; if (j > k + 1) { const g = c.g / (j - k); for (let z = k; z < j; z++) cores[z].g = g; } });
    if (tot && cores.length && cores.every(c => c.g == null)) { const f = cores.some(c => c.f); cores.forEach(c => { c.g = f ? tot * (c.f || 0) : tot / cores.length; }); }
    // marca: a letra da própria cor; senão a escrita à frente («diacolor: 5+6») ou a seguir («5+6 diacolor»)
    const mk = T.map((x, i) => (x.k === 'mk' ? { i, b: x.v } : x.k === 'cor' && x.b ? { i, b: x.b } : null)).filter(Boolean), p1 = T.findIndex(x => x.k === 'cor'), cab = T.slice(0, Math.max(p1, 0)).some(x => x.k === 'mk');
    for (const c of cores) if (!c.b && !c.boost) { const antes = mk.filter(m => m.i < c.i).pop(), depois = mk.find(m => m.i > c.i); c.b = ((cab ? antes : depois || antes) || {}).b || null; }
    return { cores: cores.map(({ n, b, boost, f, g }) => ({ n, b, boost, f, g })), ox, pr };
  }).filter(s => s.cores.length);
}
export function sugereFormula(txt, produtos, usual = {}) {
  const P = produtos.map(p => { const n = limpa(p.nome), c = limpa(p.cat), num = n.match(/(\d+(?:[.,]\d+)?)/), v = n.match(/(\d+(?:[.,]\d+)?)\s*v/); return { p, id: p.id, n, perm: /permanente/.test(n + ' ' + c) && !/semi/.test(n + ' ' + c), cor: num ? num[1].replace(',', '.') : '', ox: /oxidante/.test(c) && v ? nm(v[1]) : 0 }; });
  const eq = s => (/\./.test(s) ? s.replace(/\.0$/, '') : s), ids = usual.ids || [], doCostume = L => L.find(x => ids.includes(x.id)) || L[0];
  const acha = (b, n) => { const M = P.filter(x => !x.ox && MARCAS[b][1](x)); return M.find(x => x.cor === n) || M.find(x => x.cor && eq(x.cor) === eq(n)); };
  const R = [];
  leFormula(txt).forEach((s, k) => {
    const vs = s.ox.map(o => o.v).filter(Boolean), dia = s.cores.every(c => ['dc', 'dl', 'sd'].includes(c.b) || c.boost) || (!s.cores.some(c => c.b) && vs.length > 0 && vs.every(v => v < 10));
    let est = false;
    if (s.cores.every(c => c.g == null) && usual.cor && !k) { est = true; const f = s.cores.some(c => c.f); s.cores.forEach(c => { c.g = f ? usual.cor * (c.f || 0) : usual.cor / s.cores.length; }); }
    for (const c of s.cores) {
      const l = { q: c.g ? Math.round(c.g * 2) / 2 : '', un: 'g', est };
      if (c.boost) { const x = P.find(y => /dia ?light boost/.test(y.n) && y.n.includes(c.boost)); R.push(x ? { ...l, productId: x.id } : { ...l, txt: 'Dialight Boost ' + c.boost }); continue; }
      if (c.b) { const x = acha(c.b, c.n); R.push(x ? { ...l, productId: x.id } : { ...l, txt: MARCAS[c.b][0] + ' ' + c.n }); continue; }
      const L = (dia ? ['dc', 'dl'] : vs.length ? ['F', 'S', 'K'] : ['F', 'S', 'K', 'dc', 'dl']).map(b => acha(b, c.n)).filter(Boolean); // a fórmula não diz a marca
      R.push(L.length ? { ...l, productId: doCostume(L).id, cands: L.map(x => x.id) } : { ...l, txt: 'Cor ' + c.n });
    }
    const cor = s.cores.reduce((t, c) => t + (c.g || 0), 0), O = P.filter(x => x.ox);
    const marcaOx = L => L.find(x => ids.includes(x.id)) || L.find(x => (dia ? /wella|loreal|dia/ : /farmavita/).test(x.n)) || L[0];
    const ox = s.ox.length ? s.ox : [{ v: dia ? 6 : null, g: null, nao: true }], semG = ox.filter(o => o.g == null).length;
    for (const o of ox) {
      const razao = s.pr || (usual.cor && usual.ox ? usual.ox / usual.cor : 0), v = o.v || (dia ? 6 : 0), g = o.g != null ? o.g : cor && razao ? cor * razao / semG : 0, l = { un: 'g', est: o.g == null, semOx: !!o.nao };
      const poe = (x, q) => R.push({ ...l, productId: x.id, q: q ? Math.round(q * 2) / 2 : '' });
      if (!v) { const x = O.find(y => ids.includes(y.id)); if (x) { l.semOx = true; poe(x, g); } else R.push({ ...l, txt: 'Oxidante (a fórmula não diz os volumes)', q: g ? Math.round(g) : '' }); continue; }
      const ig = O.filter(x => x.ox === v), quase = O.filter(x => Math.abs(x.ox - v) <= 0.5);
      if (ig.length || quase.length) { poe(marcaOx(ig.length ? ig : quase), g); continue; }
      const a = Math.max(...O.filter(x => x.ox < v && x.ox >= 10).map(x => x.ox)), b = Math.min(...O.filter(x => x.ox > v).map(x => x.ox)); // 15v = metade de 10v + metade de 20v
      if (isFinite(a) && isFinite(b)) { const f = (v - a) / (b - a); l.mist = v; poe(marcaOx(O.filter(x => x.ox === a)), g * (1 - f)); poe(marcaOx(O.filter(x => x.ox === b)), g * f); } else R.push({ ...l, txt: 'Oxidante ' + v + 'v', q: g ? Math.round(g) : '' });
    }
  });
  return R;
}
