import React, { useEffect, useRef, useState } from 'react';
import { AppView, HubCategory } from '../types';
import { FileText, Layers, Zap, Brain, Scale, BookOpen, BarChart3, ClipboardList, Clock, Smile, Heart, ScrollText } from './icons';

// Barra de ferramentas que fica sempre visível, logo abaixo do cabeçalho. Antes a tela
// inicial era um cardápio de cards que só levavam para telas que a barra lateral já abria;
// agora cada aba daqui abre a ferramenta ocupando a tela, uma por vez.
//
// A lista é rolável de propósito: são mais de quinze ferramentas no app e só cabem umas
// sete na largura de um celular. Aqui ficam as de uso diário; o resto continua na lateral.
type Aba = { chave: string; label: string; icon: typeof Zap; view: AppView; categoria?: HubCategory };

// Barra unica: as ferramentas e as secoes do painel ficam lado a lado aqui. Antes havia duas
// barras empilhadas — esta e a de categorias dentro do Hub — e uma grade de cards que so
// repetia a barra lateral. A primeira aba e a Aula Direta: e onde o app abre.
// Sete itens, e não catorze. Antes a barra listava cada formato de aula e cada
// seção do painel lado a lado com as ferramentas, e dava uma sensação de
// excesso: catorze ícones em cima, dezessete na lateral, oito deles repetidos
// nas duas.
//
// Agora cada item traz suas opções DENTRO dele, numa linha que só aparece
// quando você está ali. "Aula" guarda os três formatos; "Painel" guarda as
// quatro seções. Nada ficou inalcançável — o Hub não tem seletor próprio de
// categoria, então esta linha é o caminho para elas.
const TABS: Aba[] = [
  { chave: 'AULA', label: 'Aula', icon: Zap, view: 'AI_DIRECT' },
  { chave: 'TDH_QUESTOES', label: 'TDHQuestões', icon: FileText, view: 'TDH_QUESTOES' },
  { chave: 'FLASHCARDS', label: 'Flashcards', icon: Layers, view: 'FLASHCARDS' },
  { chave: 'SMART_REVISION', label: 'Revisão IA', icon: Brain, view: 'SMART_REVISION' },
  { chave: 'VADE_MECUM', label: 'Vade Mecum', icon: Scale, view: 'VADE_MECUM' },
  { chave: 'MATERIAIS', label: 'Materiais', icon: ClipboardList, view: 'MATERIALS' },
  { chave: 'HUB', label: 'Painel', icon: Clock, view: 'HUB' },
];

/** As opções de cada item, mostradas só quando ele está aberto. */
type Opcao = { label: string; view: AppView; categoria?: HubCategory };
const OPCOES: Record<string, Opcao[]> = {
  AULA: [
    { label: 'Direta', view: 'AI_DIRECT' },
    { label: 'Guiada', view: 'GUIDED_LESSON' },
    { label: 'Viva', view: 'LIVING_LESSON' },
  ],
  HUB: [
    { label: 'Edital', view: 'HUB', categoria: 'EDITAL' },
    { label: 'Organização', view: 'HUB', categoria: 'ORGANIZACAO' },
    { label: 'Relaxe', view: 'HUB', categoria: 'RELAXE' },
    { label: 'Motivação', view: 'HUB', categoria: 'MOTIVACAO' },
  ],
  MATERIAIS: [
    { label: 'Meus materiais', view: 'MATERIALS' },
    { label: 'Biblioteca Drive', view: 'DRIVE_READER' },
  ],
  ESCREVER: [
    { label: 'Anotações', view: 'NOTES' },
    { label: 'Caderno digital', view: 'DIGITAL_NOTEBOOK' },
  ],
  FOCO: [
    { label: 'Pomodoro', view: 'TIMER' },
    { label: 'Bloco imutável', view: 'DYNAMIC_TIMER' },
  ],
};

/** Como cada item se chama, para a linha de opções dizer de quem ela é. */
const ROTULO_DO_ITEM: Record<string, string> = {
  AULA: 'Aula', HUB: 'Painel', MATERIAIS: 'Materiais', ESCREVER: 'Escrever', FOCO: 'Foco',
};

/** Em que item da barra uma tela mora. */
const ITEM_DA_TELA: Partial<Record<AppView, string>> = {
  AI_DIRECT: 'AULA', GUIDED_LESSON: 'AULA', LIVING_LESSON: 'AULA', HUB: 'HUB',
  MATERIALS: 'MATERIAIS', DRIVE_READER: 'MATERIAIS',
  NOTES: 'ESCREVER', DIGITAL_NOTEBOOK: 'ESCREVER',
  TIMER: 'FOCO', DYNAMIC_TIMER: 'FOCO',
};

interface ToolTabsProps {
  currentView: AppView;
  setView: (view: AppView) => void;
  hubCategory: HubCategory;
  setHubCategory: (c: HubCategory) => void;
  pendingRevisions?: number;
  pendingFlashcards?: number;
}

const ToolTabs: React.FC<ToolTabsProps> = ({ currentView, setView, hubCategory, setHubCategory, pendingRevisions = 0, pendingFlashcards = 0 }) => {
  const barra = useRef<HTMLDivElement>(null);
  // São catorze abas e numa largura de celular cabem umas sete. A barra de
  // rolagem do sistema fica escondida de propósito (ela atravessaria os botões
  // numa faixa de 44px de altura), e sem ela não havia nenhuma pista de que
  // existe mais coisa para o lado: metade das ferramentas ficava invisível.
  // Estas duas setas aparecem só quando há para onde ir.
  const [temAntes, setTemAntes] = useState(false);
  const [temDepois, setTemDepois] = useState(false);

  useEffect(() => {
    const el = barra.current;
    if (!el) return;
    const medir = () => {
      // A folga de 2px evita que o arredondamento de sub-pixel deixe uma seta
      // acesa sem nada para rolar.
      setTemAntes(el.scrollLeft > 2);
      setTemDepois(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    };
    medir();
    el.addEventListener('scroll', medir, { passive: true });
    const observador = typeof ResizeObserver === 'function' ? new ResizeObserver(medir) : null;
    observador?.observe(el);
    return () => { el.removeEventListener('scroll', medir); observador?.disconnect(); };
  }, []);

  // Numa tela estreita a aba ativa pode estar fora de vista depois de uma troca pela
  // lateral ou por um link. Traz ela para dentro sem arrastar a página junto.
  useEffect(() => {
    const ativo = barra.current?.querySelector('[data-ativo="sim"]') as HTMLElement | null;
    ativo?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [currentView, hubCategory]);

  // Rola pouco menos que uma tela cheia, para sobrar uma aba em comum entre
  // antes e depois e o aluno não perder a referência de onde estava.
  const deslizar = (sentido: -1 | 1) => {
    const el = barra.current;
    if (!el) return;
    el.scrollBy({ left: sentido * Math.max(160, el.clientWidth * 0.8), behavior: 'smooth' });
  };

  // Cada seta mora numa coluna própria, ao lado da faixa — nunca por cima
  // dela. Na primeira tentativa elas eram absolutas e flutuavam sobre as
  // abas: comiam o nome da primeira ("Aula Viva" virava "a Viva"), e dar
  // margem interna à faixa não resolvia, porque ao rolar as abas passam por
  // baixo da margem do mesmo jeito. A coluna existe sempre, com ou sem seta,
  // para a faixa não mudar de largura ao chegar na ponta.
  const seta = (sentido: -1 | 1, visivel: boolean) => (
    <div className="hidden w-9 shrink-0 items-center justify-center sm:flex">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => deslizar(sentido)}
        className={`flex h-7 w-7 items-center justify-center rounded-full text-[#8f8375] transition-all hover:bg-[#f0e8dc] hover:text-[#473c33] dark:text-[#a89680] dark:hover:bg-[#3a2f22] dark:hover:text-[#f4ebdd] ${
          visivel ? '' : 'pointer-events-none opacity-0'
        }`}
      >
        <span className="text-base font-black leading-none">{sentido < 0 ? '‹' : '›'}</span>
      </button>
    </div>
  );

  const itemAberto = ITEM_DA_TELA[currentView];

  const contagem = (aba: Aba) =>
    aba.view === 'SMART_REVISION' ? pendingRevisions : aba.view === 'FLASHCARDS' ? pendingFlashcards : 0;

  // A partir de `lg` a barra lateral fica aberta na tela e lista exatamente
  // estes mesmos sete itens. Eram, então, quatro camadas de navegação antes de
  // qualquer conteúdo: lateral, cabeçalho, esta fileira e a linha de opções.
  // No desktop esta fileira sai — a lateral já faz o trabalho dela — e sobra a
  // linha de opções, que a lateral NÃO tem (os formatos de aula e as seções do
  // Painel só existem aqui). No celular a lateral é uma gaveta fechada, então
  // a fileira continua sendo a navegação principal e fica.
  const temOpcoes = Boolean(itemAberto && OPCOES[itemAberto]);

  return (
    <nav
      aria-label="Ferramentas"
      className={`border-b border-[#e9e0d4] bg-[#fdfbf7] dark:border-white/10 dark:bg-[#1c1712] ${temOpcoes ? '' : 'lg:hidden'}`}
    >
      <div className="mx-auto flex max-w-[1760px] items-center lg:hidden">
        {seta(-1, temAntes)}
        <div
          ref={barra}
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
        {TABS.map((aba) => {
          const { chave, label, icon: Icone, view, categoria } = aba;
          const ativo = ITEM_DA_TELA[currentView] ? ITEM_DA_TELA[currentView] === chave : currentView === view;
          const pendentes = contagem(aba);
          return (
            <button
              key={chave}
              type="button"
              data-ativo={ativo ? 'sim' : 'nao'}
              aria-current={ativo ? 'page' : undefined}
              onClick={() => { if (categoria) setHubCategory(categoria); setView(view); }}
              className={`relative flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e96f34] ${
                ativo
                  ? 'bg-[#473c33] text-white shadow-md dark:bg-[#d9772b] dark:shadow-none'
                  : 'text-[#8f8375] hover:bg-[#f7f3ed] hover:text-[#473c33] dark:text-[#a89680] dark:hover:bg-[#3a2f22] dark:hover:text-[#f4ebdd]'
              }`}
            >
              <Icone className="h-4 w-4 shrink-0" aria-hidden="true" />
              {label}
              {pendentes > 0 && (
                <span className="ml-0.5 rounded-full bg-[#c93533] px-1.5 py-0.5 text-[10px] font-black leading-none text-white">
                  {pendentes > 99 ? '99+' : pendentes}
                  <span className="sr-only"> pendentes</span>
                </span>
              )}
            </button>
          );
        })}
        </div>
        {seta(1, temDepois)}
      </div>
      {/* As opções do item aberto. Só existem quando você está nele, que é o
          que tira treze ícones da tela sem tirar nada do app.

          Elas começam na mesma coluna das abas de cima — a coluna vazia de 36px
          repete a da seta, senão "Direta" nasce desalinhada de "Aula", que era
          o que fazia as duas linhas parecerem duas barras diferentes. E vêm
          dentro de um seletor único, com moldura própria: assim leem como
          "escolha uma destas" em vez de uma segunda fileira de navegação. */}
      {itemAberto && OPCOES[itemAberto] && (
        <div className="mx-auto flex max-w-[1760px] items-center pb-2 lg:pt-2">
          <div className="hidden w-9 shrink-0 sm:block" aria-hidden="true" />
          <div className="flex min-w-0 flex-1 px-3">
            <div
              role="group"
              aria-label={`Opções de ${ROTULO_DO_ITEM[itemAberto] ?? 'ferramenta'}`}
              className="-ml-1 inline-flex gap-0.5 rounded-xl p-1"
              style={{ backgroundColor: 'var(--opcoes-fundo)' }}
            >
              {OPCOES[itemAberto].map((o) => {
                const escolhido = currentView === o.view && (!o.categoria || hubCategory === o.categoria);
                return (
                  <button
                    key={o.label}
                    type="button"
                    aria-current={escolhido ? 'page' : undefined}
                    onClick={() => { if (o.categoria) setHubCategory(o.categoria); setView(o.view); }}
                    className={`min-h-[32px] whitespace-nowrap rounded-lg px-3 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e96f34] ${escolhido ? 'shadow-sm' : ''}`}
                    style={{
                      backgroundColor: escolhido ? 'var(--opcoes-ativo)' : 'transparent',
                      color: escolhido ? 'var(--opcoes-texto)' : 'var(--opcoes-apagado)',
                    }}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </nav>
  );
};

export default ToolTabs;
