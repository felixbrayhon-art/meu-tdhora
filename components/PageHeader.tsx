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
// `voltar` é opcional de propósito: a barra lateral já leva a qualquer lugar, e
// as telas que ficam a um clique dela não precisam de um botão de voltar.

export interface PageHeaderProps {
  /** O ícone da ferramenta, do mesmo conjunto das outras telas. */
  icon: React.ComponentType<{ className?: string }>;
  /** A linha fina de cima; diz de que tipo de tela se trata. */
  eyebrow: string;
  /** O nome. Use <span style={{ color: accent }}> para a segunda metade. */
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
  <div className={`flex flex-wrap items-center gap-2 sm:gap-4 ${className}`}>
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
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border shadow-sm sm:h-12 sm:w-12"
      style={{ color: accent, backgroundColor: `${accent}1a`, borderColor: `${accent}33` }}
    >
      <Icone className="h-5 w-5" />
    </div>

    {/* `min-w-0` sozinho deixava o título encolher até zero e a ação subir para
        o lado dele: num celular de 375px "FLASHCARDS" ficava por baixo do botão
        "Nova pasta". Com uma largura mínima, o flex-wrap manda a ação para a
        linha de baixo em vez de espremer o nome da tela. 9rem é o que deixa
        voltar + ícone + nome na mesma linha num celular de 375px. */}
    <div className="min-w-[9rem] flex-1">
      <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#a79c8e] dark:text-[#a8a188]">{eyebrow}</p>
      <h1 className="font-logo text-2xl uppercase leading-tight sm:text-3xl">{title}</h1>
      {subtitle && (
        <p className="text-[10px] font-bold text-[#8f8375] dark:text-[#a8a188] sm:text-xs">{subtitle}</p>
      )}
    </div>

    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export default PageHeader;
