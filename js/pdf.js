// PDF simples, feito aqui (sem bibliotecas nem internet): A4, Helvetica, títulos, linhas «nome … valor» e quebras de página.
// O ficheiro sai só com caracteres ASCII (acentos em \ooo), para passar intacto pela partilha da app nativa, que leva texto.
const LARG = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ').map(Number);
const CP = { '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '−': 0x96, '—': 0x97, '›': 0x9b, '‹': 0x8b, '\u202f': 0xa0 };
const LX = { '€': 556, '…': 1000, '–': 556, '−': 556, '—': 1000, '«': 556, '»': 556, '·': 278, 'º': 365, 'ª': 370, '\u00a0': 278, '\u202f': 278, '•': 350 };
const limpa = s => String(s == null ? '' : s).normalize('NFC').replace(/\s*[\r\n\t]+\s*/g, ' ');
const largC = c => { if (LX[c]) return LX[c]; const k = c.normalize('NFD').charCodeAt(0); return k >= 32 && k < 127 ? LARG[k - 32] : 556; };
const larg = (s, tam, neg) => [...s].reduce((t, c) => t + largC(c) * (neg && /\p{L}/u.test(c) ? 1.08 : 1), 0) * tam / 1000;
const cod = s => [...s].map(c => { const k = CP[c] || c.codePointAt(0); if (c === '(' || c === ')' || c === '\\') return '\\' + c; return k < 127 ? c : k < 256 ? '\\' + k.toString(8).padStart(3, '0') : '?'; }).join('');
const W = 595, H = 842, MX = 48, FUNDO = 56, n2 = v => (Math.round(v * 100) / 100).toString();
const COR = { t: '0.17 0.15 0.14', m: '0.45 0.40 0.38', r: '0.35 0.29 0.52', l: '0.88 0.84 0.79', f: '0.97 0.93 0.91' };

export function novoPdf(rodape) {
  const pags = []; let p, y;
  const pagina = () => { p = []; pags.push(p); y = H - 52; };
  const txt = (s, x, yy, tam, neg, cor) => p.push(`BT /${neg ? 'B' : 'N'} ${tam} Tf ${COR[cor || 't']} rg ${n2(x)} ${n2(yy)} Td (${cod(s)}) Tj ET`);
  const dir = (s, x, yy, tam, neg, cor) => txt(s, x - larg(s, tam, neg), yy, tam, neg, cor);
  const cabe = a => { if (y - a < FUNDO) pagina(); };
  function partir(s, max, tam, neg) {
    const R = []; let l = '';
    for (let w of limpa(s).split(' ')) {
      while (larg(w, tam, neg) > max) { let k = w.length; while (k > 1 && larg(w.slice(0, k), tam, neg) > max) k--; if (l) { R.push(l); l = ''; } R.push(w.slice(0, k)); w = w.slice(k); }
      const j = l ? l + ' ' + w : w; if (larg(j, tam, neg) > max) { R.push(l); l = w; } else l = j;
    }
    R.push(l); return R;
  }
  pagina();
  return {
    titulo(s, sub) { cabe(50); for (const l of partir(s, W - 2 * MX, 22, true)) { txt(l, MX, y - 16, 22, true); y -= 27; } for (const x of sub || []) { txt(limpa(x), MX, y - 8, 10, false, 'm'); y -= 14; } y -= 8; },
    // título de secção; precisa: espaço mínimo para não ficar sozinho no fundo da página
    seccao(s, v) { cabe(84); y -= 12; p.push(`${COR.f} rg ${MX - 8} ${n2(y - 19)} ${W - 2 * MX + 16} 23 re f`); txt(limpa(s), MX, y - 12, 12, true, 'r'); if (v) dir(limpa(v), W - MX, y - 12, 12, true, 'r'); y -= 27; },
    // linha: nome à esquerda (com texto pequeno por baixo) e valor à direita
    linha(s, v, { sub, neg, tam = 10, rec = 0, traco } = {}) {
      v = limpa(v); const x = MX + rec, L = partir(s, W - MX - x - (v ? larg(v, tam, neg) + 14 : 0), tam, neg), U = sub ? partir(sub, W - MX - x - 90, 8.5) : [];
      const a = L.length * (tam + 3.5) + U.length * 11 + 3; cabe(a);
      if (traco) p.push(`${COR.l} RG 0.6 w ${MX} ${n2(y + 1)} m ${W - MX} ${n2(y + 1)} l S`);
      L.forEach((l, i) => { txt(l, x, y - tam, tam, neg); if (!i && v) dir(v, W - MX, y - tam, tam, neg); y -= tam + 3.5; });
      U.forEach(l => { txt(l, x, y - 8, 8.5, false, 'm'); y -= 11; }); y -= 3;
    },
    texto(s, cor = 't', tam = 10) { for (const par of String(s).split(/\r?\n/)) for (const l of partir(par, W - 2 * MX, tam)) { cabe(tam + 4); txt(l, MX, y - tam, tam, false, cor); y -= tam + 4; } y -= 3; },
    espaco(n = 6) { y -= n; },
    fim(titulo) {
      const N = pags.length, obj = [], add = s => obj.push(s);
      add('<< /Type /Catalog /Pages 2 0 R /Lang (pt-PT) >>'); add(`<< /Type /Pages /Count ${N} /Kids [${pags.map((_, i) => 6 + i * 2 + ' 0 R').join(' ')}] >>`);
      for (const f of ['Helvetica', 'Helvetica-Bold']) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
      add(`<< /Title (${cod(limpa(titulo))}) >>`);
      pags.forEach((q, i) => {
        p = q; txt(limpa(rodape), MX, 30, 8, false, 'm'); dir(`Página ${i + 1} de ${N}`, W - MX, 30, 8, false, 'm');
        const c = q.join('\n');
        add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /N 3 0 R /B 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`); add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
      });
      let o = '%PDF-1.4\n'; const pos = obj.map((s, i) => { const k = o.length; o += `${i + 1} 0 obj\n${s}\nendobj\n`; return k; }), x = o.length;
      return o + `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${pos.map(k => String(k).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    },
  };
}
