// Gera as escalas quentes do bloco @theme de index.css.
//
// A ideia: não repintar 1.287 classes espalhadas por 50 arquivos, e sim
// redefinir as escalas do Tailwind mantendo o L* (CIELAB) de cada degrau.
// Só matiz e croma mudam, então nenhuma razão de contraste que já existia
// piora — a troca é de temperatura, não de luminosidade.
//
// Uso:  node scripts/gerar-paleta.mjs            imprime o bloco
//       node scripts/gerar-paleta.mjs --conferir compara com index.css
//
// Para mudar a paleta, mexa em ANCORA (matiz/croma máximo) e rode de novo.

import { readFileSync } from 'node:fs';

const TAILWIND = {
  gray:   ['f9fafb','f3f4f6','e5e7eb','d1d5db','9ca3af','6b7280','4b5563','374151','1f2937','111827','030712'],
  slate:  ['f8fafc','f1f5f9','e2e8f0','cbd5e1','94a3b8','64748b','475569','334155','1e293b','0f172a','020617'],
  zinc:   ['fafafa','f4f4f5','e4e4e7','d4d4d8','a1a1aa','71717a','52525b','3f3f46','27272a','18181b','09090b'],
  stone:  ['fafaf9','f5f5f4','e7e5e4','d6d3d1','a8a29e','78716c','57534e','44403c','292524','1c1917','0c0a09'],
  red:    ['fef2f2','fee2e2','fecaca','fca5a5','f87171','ef4444','dc2626','b91c1c','991b1b','7f1d1d','450a0a'],
  rose:   ['fff1f2','ffe4e6','fecdd3','fda4af','fb7185','f43f5e','e11d48','be123c','9f1239','881337','4c0519'],
  pink:   ['fdf2f8','fce7f3','fbcfe8','f9a8d4','f472b6','ec4899','db2777','be185d','9d174d','831843','500724'],
  amber:  ['fffbeb','fef3c7','fde68a','fcd34d','fbbf24','f59e0b','d97706','b45309','92400e','78350f','451a03'],
  orange: ['fff7ed','ffedd5','fed7aa','fdba74','fb923c','f97316','ea580c','c2410c','9a3412','7c2d12','431407'],
  green:  ['f0fdf4','dcfce7','bbf7d0','86efac','4ade80','22c55e','16a34a','15803d','166534','14532d','052e16'],
  purple: ['faf5ff','f3e8ff','e9d5ff','d8b4fe','c084fc','a855f7','9333ea','7e22ce','6b21a8','581c87','3b0764'],
};

const DEGRAUS = [50,100,200,300,400,500,600,700,800,900,950];

// matiz (graus) e croma máximo, medidos em LCH nas cores que o app já usa
export const ANCORA = {
  gray:   { nome: 'barro',   h: 75,  cmax: 10 },
  slate:  { nome: 'barro',   h: 75,  cmax: 10 },
  zinc:   { nome: 'barro',   h: 75,  cmax: 10 },
  stone:  { nome: 'barro',   h: 75,  cmax: 10 },
  red:    { nome: 'tijolo',  h: 38,  cmax: 52 },
  rose:   { nome: 'tijolo',  h: 38,  cmax: 52 },
  pink:   { nome: 'tijolo',  h: 38,  cmax: 52 },
  amber:  { nome: 'mel',     h: 81,  cmax: 58 },
  orange: { nome: 'laranja', h: 50,  cmax: 70 },
  green:  { nome: 'oliva',   h: 118, cmax: 42 },
  purple: { nome: 'ameixa',  h: 355, cmax: 28 },
};

const BRANCO = [0.95047, 1.0, 1.08883];

const paraLinear = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const paraSrgb = (c) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
};
const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const fInv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);

export function hexParaLch(hex) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => paraLinear(parseInt(h.slice(i, i + 2), 16)));
  const x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
  const z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041;
  const [fx, fy, fz] = [f(x / BRANCO[0]), f(y / BRANCO[1]), f(z / BRANCO[2])];
  const L = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const bb = 200 * (fy - fz);
  return { L, C: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}

export function lchParaHex(L, C, hGraus) {
  const rad = (hGraus * Math.PI) / 180;
  const a = C * Math.cos(rad);
  const b = C * Math.sin(rad);
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = fInv(fx) * BRANCO[0];
  const y = fInv(fy) * BRANCO[1];
  const z = fInv(fz) * BRANCO[2];
  const r = x *  3.2404542 + y * -1.5371385 + z * -0.4985314;
  const g = x * -0.9692660 + y *  1.8760108 + z *  0.0415560;
  const bl = x * 0.0556434 + y * -0.2040259 + z *  1.0572252;
  return '#' + [r, g, bl].map((c) => paraSrgb(c).toString(16).padStart(2, '0')).join('');
}

export function gerarEscalas() {
  const linhas = [];
  for (const [familia, hexes] of Object.entries(TAILWIND)) {
    const { nome, h, cmax } = ANCORA[familia];
    linhas.push(`    /* ${familia} -> ${nome} */`);
    hexes.forEach((hex, i) => {
      const { L, C } = hexParaLch(hex);
      linhas.push(`    --color-${familia}-${DEGRAUS[i]}: ${lchParaHex(L, Math.min(C, cmax), h)};`);
    });
    linhas.push('');
  }
  return linhas.join('\n').trimEnd();
}

const esteArquivo = new URL('', import.meta.url).pathname;
if (process.argv[1] && esteArquivo.endsWith(process.argv[1].split('/').pop())) {
  const escalas = gerarEscalas();
  if (process.argv.includes('--conferir')) {
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    const faltando = escalas
      .split('\n')
      .filter((l) => l.includes('--color-') && !css.includes(l.trim()));
    if (faltando.length) {
      console.error('✗ index.css esta fora de sincronia com gerar-paleta.mjs:');
      faltando.forEach((l) => console.error('   ' + l.trim()));
      process.exit(1);
    }
    console.log('✓ paleta em sincronia');
  } else {
    console.log(escalas);
  }
}
