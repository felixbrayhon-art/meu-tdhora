/**
 * A marca sai de uma tinta só, e a troca de cor nunca corta o lápis.
 *
 * A arte do "ToDaHORA" é um desenho de contorno em que as letras e o lápis se
 * tocam: é uma peça única. Quem traçou separou a arte em duas camadas apenas
 * para poder pintar de duas cores, e o corte da arte original passava em
 * y 418 — no meio do lápis, cortando a borracha e o corpo pela metade.
 *
 * Decisão de dezembro de 2026: a marca principal é a de UMA COR, que se lê
 * muito melhor (12,99:1 no papel e 9,95:1 no cabeçalho, contra 3,19 e 3,12 do
 * laranja) e é a única que serve a carimbo, marca d'água e impressão de uma
 * tinta. As versões de duas cores continuam disponíveis, mas só com a troca
 * passando por fora do lápis.
 *
 * Este teste lê os arquivos da marca e confere que nada disso se perdeu.
 */
import { readFileSync } from 'node:fs';

const marca = readFileSync(new URL('../components/FishLogo.tsx', import.meta.url), 'utf8');
const vetor = readFileSync(new URL('../components/logoToDaHora.ts', import.meta.url), 'utf8');
const solto = readFileSync(new URL('../public/logo-todahora.svg', import.meta.url), 'utf8');
const entrada = readFileSync(new URL('../components/LoginModal.tsx', import.meta.url), 'utf8');

let falhas = 0;
const ok = (nome, cond) => { console.log(`${cond ? 'ok  ' : 'FALHA'} ${nome}`); if (!cond) falhas++; };

// --- os cortes ficam por fora do lápis -------------------------------------
// O lápis ocupa a faixa y 300-580 da arte. Qualquer corte dentro dela parte o
// desenho ao meio.
const acima = Number((vetor.match(/CORTE_ACIMA_DO_LAPIS = (\d+)/) || [])[1]);
const abaixo = Number((vetor.match(/CORTE_ABAIXO_DO_LAPIS = (\d+)/) || [])[1]);
ok('o corte de cima existe e está acima do lápis', acima > 0 && acima <= 300);
ok('o corte de baixo existe e está abaixo do lápis', abaixo >= 580 && abaixo < 889);
ok('nenhum corte cai dentro da faixa do lápis (300-580)',
  !(acima > 300 && acima < 580) && !(abaixo > 300 && abaixo < 580));

// --- uma cor é o padrão ----------------------------------------------------
ok('a marca tem uma tinta só, por paleta', /unica:\s*\{\s*claro:\s*'#42251d',\s*escuro:\s*'#fbf8e6'\s*\}/.test(marca));
ok('duas cores é opcional, não o padrão', /duasCores\?:\s*MarcaDuasCores/.test(marca));
ok('sem a propriedade, desenha de uma cor', /if \(!duasCores\) \{[\s\S]{0,400}CORES\.unica\[paleta\]/.test(marca));
ok('o laranja não é mais o padrão da assinatura', !/fill=\{cor\.topo\}/.test(marca));

// --- as duas camadas sempre saem juntas ------------------------------------
// Pintar só uma delas deixaria metade do desenho de fora.
const desenho = (marca.match(/const desenho = \([\s\S]*?\n  \);/) || [''])[0];
ok('o desenho junta as duas camadas', desenho.includes('d={TOPO}') && desenho.includes('d={BASE}'));
ok('o recorte é um id sem dois-pontos', /useId\(\)\.replace\(\/:\/g, ''\)/.test(marca));

// --- a marca sabe em que fundo está ----------------------------------------
// De uma tinta só, errar o fundo não deixa a marca fraca: deixa invisível.
ok('a tela de entrada escolhe o fundo pelo tema',
  /darkBg=\{document\.documentElement\.classList\.contains\('dark'\)\}/.test(entrada));

// --- o arquivo solto -------------------------------------------------------
const tintas = [...new Set(solto.match(/fill="#[0-9a-fA-F]{6}"/g) || [])];
ok('o SVG solto tem uma tinta só', tintas.length === 1);

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
