import React from 'react';

// O cabeçalho de página, um só.
//
// Cada ferramenta tinha inventado o seu. O TDHQuestões abria com uma caixinha
// de ícone, uma linha fina em caixa alta, o nome em duas cores e um apoio de
// uma linha. Os Flashcards abriam com uma caixa de 40px de raio, fundo
// translúcido e sombra, que no celular comia 250px antes do primeiro cartão. O
// Vade Mecum abria com um título ao lado de um ícone solto e um <select> fazendo
// as vezes de subtítulo. Três formas para a mesma coisa, e nenhuma delas dizia
// nada que as outras não dissessem.
//
// Esta é a forma do TDHQuestões, que era a mais compacta e a que mais
// informava: o acento colorido entra por `accent`, e não por classe, porque o
// Tailwind não gera classe a partir de valor calculado em tempo de execução.
//
// ATENÇÃO ao acento, que já custou uma regressão. Antes deste componente cada
// tela escrevia o acento como classe (`text-[#fec868]`) e a camada de tema do
// index.css repintava essa classe: no modo claro ela virava `--palette-burnt-ink`,
// porque amarelo e salmão em cima de papel creme dão 1,5 de contraste. Ao passar
// o acento como `style` inline eu pulei essa camada e os três títulos saíram
// lavados no modo claro (1,51 em "QUESTÕES", 1,72 em "Cards", 1,80 em "Mecum").
//
// Então o `accent` vale para o que é só tinta de fundo — o quadrado do ícone é
// uma lavagem de 10% dele, e lavagem não precisa de contraste. O que é LETRA (o
// glifo do ícone e a metade colorida do título) usa a classe `ph-acento`, que o
// index.css resolve por tema: tinta queimada no claro, o próprio acento no
// escuro. Quem chama escreve `<span className="ph-acento">` no título, não
// `style={{ color: accent }}`.
//
// `voltar` é opcional de propósito: a barra lateral já leva a qualquer lugar, e
// as telas que ficam a um clique dela não precisam de um botão de voltar.

export interface PageHeaderProps {
  /** O ícone da ferramenta, do mesmo conjunto das outras telas. */
  icon: React.ComponentType<{ className?: string }>;
  /** A linha fina de cima; diz de que tipo de tela se trata. */
  eyebrow: string;
  /** O nome. Use <span className="ph-acento"> para a segunda metade. */
  title: React.ReactNode;
  /** Uma linha de apoio. Duas linhas já é um parágrafo e não cabe aqui. */
  subtitle?: React.ReactNode;
  /** A cor de acento da tela. */
  accent?: string;
  /** Quando existe, desenha o botão de voltar à esquerda. */
  onBack?: () => void;
  /** A ação principal da tela, à direita (um botão, normalmente). */
  action?: React.ReactNode;
  className?: string;
}

const PageHeader: React.FC<PageHeaderProps> = ({
  icon: Icone,
  eyebrow,
  title,
  subtitle,
  accent = '#fec868',
  onBack,
  action,
  className = '',
}) => (
  <div
    className={`flex flex-wrap items-center gap-2 sm:gap-4 ${className}`}
    style={{ '--ph-acento': accent } as React.CSSProperties}
  >
    {onBack && (
      <button
        type="button"
        onClick={onBack}
        aria-label="Voltar"
        title="Voltar"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-[#8f8375] sm:h-11 sm:w-11 transition-all hover:bg-black/5 active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e96f34] dark:text-[#a89680] dark:hover:bg-white/5"
      >
        <span className="text-xl font-black leading-none">‹</span>
      </button>
    )}

    <div
      aria-hidden="true"
      className="ph-acento flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border shadow-sm sm:h-12 sm:w-12"
      style={{ backgroundColor: `${accent}1a`, borderColor: `${accent}33` }}
    >
      <Icone className="h-5 w-5" />
    </div>

    {/* `min-w-0` sozinho deixava o título encolher até zero e a ação subir para
        o lado dele: num celular de 375px "FLASHCARDS" ficava por baixo do botão
        "Nova pasta". Com uma largura mínima, o flex-wrap manda a ação para a
        linha de baixo em vez de espremer o nome da tela. 9rem é o que deixa
        voltar + ícone + nome na mesma linha num celular de 375px. */}
    <div className="min-w-[9rem] flex-1">
      <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#a79c8e] dark:text-[#a8a188]">{eyebrow}</p>
      <h1 className="font-logo text-2xl uppercase leading-tight sm:text-3xl">{title}</h1>
      {subtitle && (
        <p className="text-[11px] font-bold text-[#8f8375] dark:text-[#a8a188] sm:text-xs">{subtitle}</p>
      )}
    </div>

    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export default PageHeader;
