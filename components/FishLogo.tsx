import React from 'react';
import { BASE, LEMA, MARCA_ALTURA, MARCA_ALTURA_COM_LEMA, MARCA_LARGURA, TOPO } from './logoToDaHora';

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
  /** Fundo escuro: a camada de baixo vira creme, para não sumir. */
  darkBg?: boolean;
  /** Mostra "estude" embaixo. Só vale em tamanho grande — miúdo vira borrão. */
  comLema?: boolean;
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
  // A arte foi desenhada para fundo preto, em laranja e creme. No modo claro o
  // creme sumiria no papel, então a camada de baixo troca para o marrom escuro
  // da paleta. A de cima é o mesmo laranja queimado nos dois modos: ele dá
  // 3,4:1 em cima do papel creme, acima dos 3:1 que texto grande pede.
  //
  // O lema "estude" é amarelo na arte. No claro, amarelo sobre creme não se lê
  // de jeito nenhum; ali ele usa a tinta queimada.
  claro: { topo: '#fb4d00', base: '#42251d', lema: '#a83100' },
  escuro: { topo: '#fb4d00', base: '#fbf8e6', lema: '#f0e89f' },
} as const;

const FishLogo: React.FC<FishLogoProps> = ({
  className = '',
  iconOnly = false,
  darkBg = false,
  comLema = false,
}) => {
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

  const cor = darkBg ? CORES.escuro : CORES.claro;
  const altura = comLema ? MARCA_ALTURA_COM_LEMA : MARCA_ALTURA;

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
        <path d={TOPO} fill={cor.topo} fillRule="evenodd" />
        <path d={BASE} fill={cor.base} fillRule="evenodd" />
        {comLema && <path d={LEMA} fill={cor.lema} fillRule="evenodd" />}
      </svg>
    </div>
  );
};

export default FishLogo;
