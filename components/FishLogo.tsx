import React from 'react';
import {
  BASE,
  CORTE_ABAIXO_DO_LAPIS,
  CORTE_ACIMA_DO_LAPIS,
  LEMA,
  MARCA_ALTURA,
  MARCA_ALTURA_COM_LEMA,
  MARCA_LARGURA,
  TOPO,
} from './logoToDaHora';

/**
 * Onde a tinta troca, quando a marca sai em duas cores.
 *
 * - `lapisEmbaixo` — troca acima do lápis: "TODA" na cor de cima; lápis e
 *   "HORA" na de baixo.
 * - `lapisEmCima`  — troca abaixo do lápis: "TODA" e o lápis inteiro na cor de
 *   cima; só "HORA" na de baixo.
 *
 * Sem esta propriedade a marca sai de uma cor só, que é o padrão.
 */
export type MarcaDuasCores = 'lapisEmCima' | 'lapisEmbaixo';

interface FishLogoProps {
  className?: string;
  /** @deprecated As duas marcas usam a paleta fixa do app. */
  primaryColor?: string;
  /** @deprecated As duas marcas usam a paleta fixa do app. */
  secondaryColor?: string;
  /** Emblema redondo, para os espaços pequenos onde a assinatura não se lê. */
  iconOnly?: boolean;
  /** Mantido por compatibilidade: a assinatura já traz o lápis dentro. */
  hideIcon?: boolean;
  /** Mantido por compatibilidade com as chamadas existentes. */
  days?: number;
  /** Fundo escuro: a tinta vira creme, para não sumir. */
  darkBg?: boolean;
  /** Mostra "estude" embaixo. Só vale em tamanho grande — miúdo vira borrão. */
  comLema?: boolean;
  /** Versão de duas cores. Sem isto, a marca sai de uma tinta só. */
  duasCores?: MarcaDuasCores;
}

// Duas marcas, cada uma no seu tamanho.
//
// A ASSINATURA é a arte do "ToDaHORA" vetorizada (ver components/logoToDaHora.ts):
// "TODA" em cima, "HORA" embaixo e o lápis atravessando. É ela que aparece onde
// há espaço para ler — cabeçalho, tela de entrada.
//
// O EMBLEMA redondo é o que cabe num polegar. A arte nova não tem ícone que se
// possa separar: letras e lápis são uma peça só, grudadas (conferido — o
// desenho inteiro é um único componente conexo de 529.977 pixels). Recortar o
// lápis seria redesenhá-lo, então os espaços de 40px continuam com o emblema
// que já servia a eles.
const CORES = {
  // UMA TINTA SÓ é o padrão da marca. Além de servir a carimbo, marca d'água,
  // bordado e impressão de uma cor — coisas que a versão de duas cores não
  // atende —, é a que se lê melhor: 12,99:1 em cima do papel creme e 9,95:1 em
  // cima do cabeçalho escuro, contra os 3,19 e 3,12 do laranja.
  unica: { claro: '#42251d', escuro: '#fbf8e6' },
  // Nas versões de duas cores, a de cima é o laranja da paleta. Ele dá 3,19:1
  // no papel e 3,12:1 no cabeçalho: passa no piso de 3:1, mas só vale para
  // tamanho grande. Em barra e em miniatura, use a de uma cor.
  duas: {
    claro: { cima: '#fb4d00', baixo: '#42251d', lema: '#a83100' },
    escuro: { cima: '#fb4d00', baixo: '#fbf8e6', lema: '#f0e89f' },
  },
} as const;

const FishLogo: React.FC<FishLogoProps> = ({
  className = '',
  iconOnly = false,
  darkBg = false,
  comLema = false,
  duasCores,
}) => {
  // Precisa vir antes de qualquer return: o emblema sai mais cedo, e um hook
  // abaixo dele mudaria a quantidade de hooks entre um render e outro.
  // useId devolve algo como ":r3:"; os dois-pontos saem fora para o id do
  // recorte ser um nome simples dentro do url(#...).
  const idUnico = React.useId().replace(/:/g, '');

  if (iconOnly) {
    return (
      <div className={`flex shrink-0 select-none items-center justify-center ${className}`}>
        <svg viewBox="21 0 78 78" className="h-12 w-auto" role="img" aria-label="ToDaHORA">
          <circle cx="60" cy="39" r="32" fill="#ed6b2f" />
          <circle cx="60" cy="39" r="26" fill="#628a46" stroke="#eab308" strokeWidth="2.5" />
          <path d="m60 19 31 20-31 20-31-20 31-20Z" fill="#eab308" />
          <circle cx="60" cy="39" r="12" fill="#473c33" />
          <path d="M47 37Q60 31 73 37" fill="none" stroke="#f2efd2" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  const altura = comLema ? MARCA_ALTURA_COM_LEMA : MARCA_ALTURA;
  const paleta = darkBg ? 'escuro' : 'claro';

  // As duas camadas do traçado, juntas, são o desenho inteiro. Pintadas da
  // mesma cor viram a marca de uma tinta; é só repintar a parte de cima para
  // ter a de duas.
  const desenho = (cor: string, recorte?: string) => (
    <g fill={cor} fillRule="evenodd" clipPath={recorte}>
      <path d={TOPO} />
      <path d={BASE} />
    </g>
  );

  const corpo = () => {
    if (!duasCores) {
      const tinta = CORES.unica[paleta];
      return (
        <>
          {desenho(tinta)}
          {comLema && <path d={LEMA} fill={tinta} fillRule="evenodd" />}
        </>
      );
    }

    const cor = CORES.duas[paleta];
    const corte = duasCores === 'lapisEmCima' ? CORTE_ABAIXO_DO_LAPIS : CORTE_ACIMA_DO_LAPIS;
    const idRecorte = `marca-corte-${idUnico}`;

    return (
      <>
        <defs>
          <clipPath id={idRecorte}>
            <rect x={-20} y={-20} width={MARCA_LARGURA + 40} height={corte + 20} />
          </clipPath>
        </defs>
        {/* O desenho inteiro na cor de baixo e, por cima, o mesmo desenho
            recortado na altura do corte, na cor de cima. */}
        {desenho(cor.baixo)}
        {desenho(cor.cima, `url(#${idRecorte})`)}
        {comLema && <path d={LEMA} fill={cor.lema} fillRule="evenodd" />}
      </>
    );
  };

  return (
    <div className={`flex select-none items-center ${className}`}>
      <svg
        viewBox={`0 0 ${MARCA_LARGURA} ${altura}`}
        // A altura manda e a largura acompanha: a assinatura se encaixa na linha
        // do cabeçalho do mesmo jeito que um texto se encaixaria.
        className="h-12 w-auto"
        role="img"
        aria-label="ToDaHORA"
      >
        {corpo()}
      </svg>
    </div>
  );
};

export default FishLogo;
