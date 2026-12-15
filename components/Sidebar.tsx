import React, { useEffect, useState } from 'react';
import { AppView, QuizFolder, FlashcardFolder, UserStats, getFishRank } from '../types';
import { Home, Timer, Layers, BookOpen, Brain, ChevronDown, ChevronRight, ChevronLeft, Folder, FileText, Users, Plus, PanelLeftOpen, PanelLeftClose, BarChart3, Bookmark, Scale, PenLine, Zap, Clock, Trophy, Moon, Sun, Settings, Smile } from './icons';
import { motion, AnimatePresence } from 'motion/react';
import FishLogo from './FishLogo';

interface SidebarProps {
  currentView: AppView;
  setView: (view: AppView) => void;
  quizFolders: QuizFolder[];
  flashcardFolders: FlashcardFolder[];
  stats: UserStats;
  onSelectNotebook: (folderId: string, notebookId: string) => void;
  onSelectFlashcardFolder: (folderId: string) => void;
  questionSession?: boolean;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  /** Modo gaveta (celular/tablet): sempre expandida e com botão de fechar no lugar de recolher. */
  drawer?: boolean;
  /** Pendências mostradas ao lado do item. A fileira de ferramentas some a
   *  partir de `lg`, e era só lá que esses números apareciam. */
  pendingRevisions?: number;
  pendingFlashcards?: number;
  onClose?: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({ currentView, setView, quizFolders, flashcardFolders, stats, onSelectNotebook, onSelectFlashcardFolder, questionSession = false, isDarkMode = false, onToggleDarkMode, drawer = false, onClose, pendingRevisions = 0, pendingFlashcards = 0 }) => {
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('focus_sidebar_groups') || '{}'); } catch { return {}; } });
  const [questionNavigationOpen, setQuestionNavigationOpen] = useState(false);
  const [navTip, setNavTip] = useState<{ label: string; top: number; left: number } | null>(null);

  useEffect(() => {
    setQuestionNavigationOpen(false);
  }, [questionSession]);

  if (questionSession && !questionNavigationOpen && !drawer) {
    return (
      <aside aria-label="Navegação durante questões" className="w-16 h-full bg-[#FDFBF7] dark:bg-[#1c1712] text-[#725442] dark:text-[#a89680] border-r border-[#eee6d6] dark:border-white/[0.06] flex flex-col items-center py-4 gap-6">
        <button
          onClick={() => setQuestionNavigationOpen(true)}
          aria-label="Abrir navegação"
          aria-expanded={false}
          title="Abrir navegação"
          className="w-11 h-11 flex items-center justify-center rounded-xl hover:bg-[#f4ebdd] dark:hover:bg-[#272019] hover:text-[#473c33] dark:hover:text-[#f4ebdd] focus-visible:outline-2 focus-visible:outline-[#ec6300] transition-colors"
        >
          <PanelLeftOpen className="w-5 h-5" />
        </button>
        <div aria-label="Respondendo questões" title="Respondendo questões" className="w-10 h-10 rounded-xl bg-[#f4ebdd] dark:bg-[#272019] text-[#473c33] dark:text-[#d9772b] flex items-center justify-center">
          <FileText className="w-5 h-5" />
        </div>
        {onToggleDarkMode && (
          <button
            onClick={onToggleDarkMode}
            aria-label={isDarkMode ? 'Ativar modo claro' : 'Ativar modo escuro'}
            aria-pressed={isDarkMode}
            title={isDarkMode ? 'Ativar modo claro' : 'Ativar modo escuro'}
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#f4ebdd] dark:bg-[#d9772b] text-[#473c33] dark:text-[#fdfbf7] hover:bg-[#eee6d6] dark:hover:bg-[#c96a25] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ec6300] transition-colors"
          >
            {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
        )}
        <span className="text-[11px] font-bold uppercase tracking-widest [writing-mode:vertical-rl]">Foco nas questões</span>
      </aside>
    );
  }

  const collapsed = questionSession || drawer ? false : isCollapsed;

  // Barra recolhida só tem ícones: mostra o nome na hora (mouse ou teclado), em vez da dica lenta do navegador.
  const showTip = (e: React.SyntheticEvent<HTMLElement>, label: string) => {
    if (!collapsed) return;
    const r = e.currentTarget.getBoundingClientRect();
    setNavTip({ label, top: r.top + r.height / 2, left: r.right + 12 });
  };
  const hideTip = () => setNavTip(null);

  const toggleFolder = (id: string) => {
    setExpandedFolders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Funções agrupadas por uso: o menu mostra poucos blocos em vez de uma lista de 16 itens.
  const navGroups: { id: string; label: string; items: { id: AppView; label: string; icon: typeof Home }[] }[] = [
    // Quatro grupos, por intenção, e cada par que fazia a mesma coisa virou um
    // item só: Materiais guarda a Biblioteca Drive, Escrever guarda Anotações e
    // Caderno Digital, Foco guarda Pomodoro e Bloco Imutável. As duas opções de
    // cada um aparecem na linha que a barra de cima abre quando você está ali —
    // o mesmo lugar onde moram os formatos de aula e as seções do Painel.
    { id: 'estudar', label: 'Estudar', items: [
      { id: 'AI_DIRECT', label: 'Aula', icon: Zap },
      { id: 'TDH_QUESTOES', label: 'TDHQuestões', icon: FileText },
      { id: 'FLASHCARDS', label: 'Flashcards', icon: Layers },
      { id: 'SMART_REVISION', label: 'Revisão IA', icon: Brain },
    ] },
    { id: 'material', label: 'Meu material', items: [
      { id: 'VADE_MECUM', label: 'Vade Mecum', icon: Scale },
      { id: 'MATERIALS', label: 'Materiais', icon: BookOpen },
      { id: 'SAVED_GUIDED_LESSONS', label: 'Aulas Salvas', icon: Bookmark },
      { id: 'NOTES', label: 'Escrever', icon: PenLine },
    ] },
    { id: 'rotina', label: 'Rotina', items: [
      { id: 'TIMER', label: 'Foco', icon: Timer },
      { id: 'PERFORMANCE', label: 'Desempenho', icon: BarChart3 },
      { id: 'SOCIAL_MODULE', label: 'Social', icon: Users },
    ] },
    { id: 'app', label: 'O app', items: [
      { id: 'MASCOTE', label: 'Meu Mascote', icon: Smile },
      { id: 'AJUSTES', label: 'Ajustes', icon: Settings },
    ] },
  ];
  const isGroupOpen = (id: string) => openGroups[id] ?? (id === 'estudar' || navGroups.find((g) => g.id === id)?.items.some((i) => i.id === currentView) === true);
  const toggleGroup = (id: string) => setOpenGroups((prev) => {
    const next = { ...prev, [id]: !isGroupOpen(id) };
    try { localStorage.setItem('focus_sidebar_groups', JSON.stringify(next)); } catch { /* sem armazenamento */ }
    return next;
  });
  const pendenciasDe = (id: AppView) =>
    id === 'SMART_REVISION' ? pendingRevisions : id === 'FLASHCARDS' ? pendingFlashcards : 0;

  const navButton = (item: { id: AppView; label: string; icon: typeof Home }) => {
    const pendentes = pendenciasDe(item.id);
    return (
    <button key={item.id} aria-label={pendentes > 0 ? `${item.label} (${pendentes} pendentes)` : item.label} aria-current={currentView === item.id ? 'page' : undefined} onMouseEnter={(e) => showTip(e, item.label)} onFocus={(e) => showTip(e, item.label)} onMouseLeave={hideTip} onBlur={hideTip} onClick={() => { hideTip(); setView(item.id); }} className={`sidebar-nav-item w-full flex items-center gap-3 px-4 py-2.5 rounded-xl font-bold text-xs transition-all ${collapsed ? 'justify-center' : ''} ${currentView === item.id ? 'sidebar-nav-item-active' : 'text-[#725442] dark:text-[#a89680] hover:bg-[#f4ebdd] dark:hover:bg-[#272019]'}`}>
      <span className="relative shrink-0">
        <item.icon className={`w-5 h-5 shrink-0 ${currentView === item.id ? '' : 'text-[#a79c8e] dark:text-[#7d6f5c]'}`} />
        {/* Recolhida não há texto, então o número vira um ponto em cima do ícone. */}
        {pendentes > 0 && collapsed && (
          <span aria-hidden="true" className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-[#c93533] ring-2 ring-[#FDFBF7] dark:ring-[#1c1712]" />
        )}
      </span>
      {!collapsed && <span>{item.label}</span>}
      {pendentes > 0 && !collapsed && (
        <span aria-hidden="true" className="ml-auto rounded-full bg-[#c93533] px-1.5 py-0.5 text-[11px] font-black leading-none text-white">
          {pendentes > 99 ? '99+' : pendentes}
        </span>
      )}
    </button>
    );
  };

  const rank = getFishRank(stats.totalDaysStudied);

  return (
    <div data-sidebar={collapsed ? 'mini' : 'wide'} className={`${collapsed ? 'w-20' : drawer ? 'w-72 max-w-[85vw]' : 'w-72'} h-full bg-[#FDFBF7] dark:bg-[#1c1712] text-[#473c33] dark:text-[#f4ebdd] flex flex-col border-r border-[#eee6d6] dark:border-white/[0.06] relative ${questionSession ? 'z-50' : 'z-[1000]'} overflow-hidden transition-all duration-300 ease-in-out`}>
      {collapsed && navTip && (
        <div role="tooltip" className="pointer-events-none fixed z-[2000] -translate-y-1/2 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold shadow-lg" style={{ top: navTip.top, left: navTip.left, background: '#2b1d16', color: '#fdf5e6', border: '1px solid rgba(253,245,230,0.28)' }}>
          {navTip.label}
        </div>
      )}
      {/* Header / Logo */}
      <div className={`p-8 pb-4 ${collapsed ? 'px-4' : 'px-8'}`}>
        <div className={`flex items-center gap-2 ${collapsed ? 'flex-col' : 'justify-between'}`}>
          {drawer ? (
            <button
              onClick={onClose}
              autoFocus
              aria-label="Fechar menu"
              title="Fechar menu"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#473c33] dark:bg-[#272019] text-[#fdfbf7] dark:text-[#d9772b] transition-all active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fec868]"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          ) : (
          <button
            onClick={() => setIsCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#473c33] dark:bg-[#272019] text-[#fdfbf7] dark:text-[#d9772b] shadow-[0_4px_12px_rgba(71,60,51,0.28)] dark:shadow-none transition-all hover:bg-[#5a4b3f] dark:hover:bg-[#322922] hover:shadow-[0_6px_16px_rgba(71,60,51,0.36)] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fec868]"
          >
            {collapsed ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
          </button>
          )}
          {onToggleDarkMode && (
            <button
              onClick={onToggleDarkMode}
              aria-label={isDarkMode ? 'Ativar modo claro' : 'Ativar modo escuro'}
              aria-pressed={isDarkMode}
              title={isDarkMode ? 'Ativar modo claro' : 'Ativar modo escuro'}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#f4ebdd] dark:bg-[#d9772b] text-[#473c33] dark:text-[#fdfbf7] transition-all hover:bg-[#eee6d6] dark:hover:bg-[#c96a25] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fec868]"
            >
              {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          )}
        </div>

        {(!questionSession || drawer) && (
          <button
            onClick={() => setView('PROFILE')}
            aria-label="Acessar perfil"
            title={collapsed ? undefined : 'Acessar perfil'}
            onMouseEnter={(e) => showTip(e, 'Acessar perfil')} onFocus={(e) => showTip(e, 'Acessar perfil')} onMouseLeave={hideTip} onBlur={hideTip}
            className={`mt-8 flex items-center gap-3 w-full bg-[#f4ebdd] dark:bg-[#272019] p-3 rounded-2xl border border-[#eee6d6] dark:border-white/[0.06] overflow-hidden transition-all hover:bg-[#eee6d6] dark:hover:bg-[#322922] hover:border-[#e3d9ca] dark:hover:border-white/[0.1] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fec868] ${collapsed ? 'justify-center' : ''}`}
          >
            {/* Aqui era o rosto do mascote em cubos (AvatarDisplay). Num círculo
                de 40px ele era uma árvore 3D de centenas de divs, cada uma um
                contexto de composição próprio, montada em toda tela do app —
                caro para um retrato que cabe num polegar. Fica o mesmo
                círculo que já servia a quem não escolheu personagem. O
                mascote inteiro continua no canto, e o estúdio continua
                mostrando o boneco em tamanho de ver. */}
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: stats.avatarColor }}>
              <FishLogo iconOnly primaryColor="white" className="scale-[0.4]" days={stats.totalDaysStudied} />
            </div>
            {!collapsed && (
              <div className="overflow-hidden text-left">
                <p className="text-[11px] font-black uppercase tracking-widest text-[#473c33] dark:text-[#f4ebdd] leading-none truncate">{stats.name}</p>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#a79c8e] dark:text-[#7d6f5c] mt-1 truncate">{rank.label}</p>
              </div>
            )}
          </button>
        )}
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-8 custom-scrollbar">
        {/* Main Nav */}
        <div className="space-y-1">
          {/* Desde que a navegacao virou uma barra unica, a tela inicial e a Aula Direta e
              o Hub virou so as secoes (Edital, Organizacao, Relaxe, Motivacao). Chamar de
              "Painel Principal" prometia uma tela inicial que nao existe mais. */}
          {navButton({ id: 'HUB', label: 'Painel', icon: Home })}
          {navGroups.map((group) => collapsed ? (
            <div key={group.id} className="space-y-1 border-t border-[#eee6d6] pt-1 dark:border-white/[0.06]">{group.items.map(navButton)}</div>
          ) : (
            <div key={group.id}>
              <button type="button" onClick={() => toggleGroup(group.id)} aria-expanded={isGroupOpen(group.id)} className="mt-2 flex min-h-9 w-full items-center justify-between rounded-lg px-4 text-[11px] font-black uppercase tracking-[0.3em] text-[#a79c8e] transition-colors hover:text-[#473c33] focus-visible:outline-2 focus-visible:outline-[#ec6300] dark:text-[#7d6f5c] dark:hover:text-[#f4ebdd]">
                <span>{group.label}</span>
                <span className="flex items-center gap-2">
                  {!isGroupOpen(group.id) && <span className="tracking-normal text-[11px] font-bold normal-case">{group.items.length}</span>}
                  {isGroupOpen(group.id) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                </span>
              </button>
              {isGroupOpen(group.id) && <div className="space-y-0.5">{group.items.map(navButton)}</div>}
            </div>
          ))}
        </div>

        {/* Quiz Folders System */}
        {!collapsed && (
          <div className="space-y-1">
            <div className="px-4 flex items-center justify-between mb-2">
              <p className="text-[11px] font-black text-[#a79c8e] dark:text-[#7d6f5c] uppercase tracking-[0.3em]">Meus Materiais</p>
              <button onClick={() => setView('MATERIALS')} className="text-[#a79c8e] dark:text-[#7d6f5c] hover:text-[#473c33] dark:hover:text-[#f4ebdd]">
                <Plus className="w-3 h-3" />
              </button>
            </div>

            <div className="space-y-0.5">
              {quizFolders.map((folder) => (
                <div key={folder.id} className="space-y-0.5">
                  <button onClick={() => toggleFolder(folder.id)} className="w-full flex items-center justify-between px-4 py-2 bg-transparent hover:bg-[#f4ebdd] dark:hover:bg-[#272019] rounded-lg transition-colors group">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <Folder className={`w-3.5 h-3.5 shrink-0 ${expandedFolders[folder.id] ? 'text-[#c9773e] dark:text-[#d9772b]' : 'text-[#a79c8e] dark:text-[#7d6f5c]'}`} />
                      <span className="text-[11px] font-bold text-[#725442] dark:text-[#a89680] truncate group-hover:text-[#473c33] dark:group-hover:text-[#f4ebdd]">{folder.name}</span>
                    </div>
                    {expandedFolders[folder.id] ? <ChevronDown className="w-3 h-3 text-[#a79c8e] dark:text-[#7d6f5c]" /> : <ChevronRight className="w-3 h-3 text-[#a79c8e] dark:text-[#7d6f5c]" />}
                  </button>

                  <AnimatePresence>
                    {expandedFolders[folder.id] && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden pl-4 ml-3 border-l border-[#eee6d6] dark:border-white/[0.08] space-y-0.5">
                        {folder.notebooks.map((nb) => (
                          <button key={nb.id} onClick={() => onSelectNotebook(folder.id, nb.id)} className="w-full text-left px-4 py-2 text-[11px] font-medium text-[#a79c8e] dark:text-[#7d6f5c] hover:text-[#c9773e] dark:hover:text-[#d9772b] truncate flex items-center gap-2 transition-colors">
                            <FileText className="w-3 h-3 shrink-0" />
                            {nb.name}
                          </button>
                        ))}
                        {folder.notebooks.length === 0 && <p className="px-4 py-2 text-[11px] text-[#a79c8e] dark:text-[#7d6f5c]">Vazio</p>}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ))}
              {quizFolders.length === 0 && <p className="px-4 py-2 text-[11px] text-[#a79c8e] dark:text-[#7d6f5c]">Nenhuma pasta criada</p>}
            </div>
          </div>
        )}

        {/* Flashcard Folders System */}
        {!collapsed && (
          <div className="space-y-1">
            <div className="px-4 flex items-center justify-between mb-2">
              <p className="text-[11px] font-black text-[#a79c8e] dark:text-[#7d6f5c] uppercase tracking-[0.3em]">Flashcards</p>
              <button onClick={() => setView('FLASHCARDS')} className="text-[#a79c8e] dark:text-[#7d6f5c] hover:text-[#473c33] dark:hover:text-[#f4ebdd]">
                <Plus className="w-3 h-3" />
              </button>
            </div>

            <div className="space-y-0.5">
              {flashcardFolders.map((folder) => (
                <button key={folder.id} onClick={() => onSelectFlashcardFolder(folder.id)} className="w-full flex items-center gap-2 px-4 py-2 rounded-lg text-[#725442] dark:text-[#a89680] hover:bg-[#f4ebdd] dark:hover:bg-[#272019] transition-colors group">
                  <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: folder.color }}></div>
                  <span className="text-[11px] font-bold truncate">{folder.name}</span>
                </button>
              ))}
              {flashcardFolders.length === 0 && <p className="px-4 py-2 text-[11px] text-[#a79c8e] dark:text-[#7d6f5c]">Nenhum módulo criado</p>}
            </div>
          </div>
        )}
      </div>

      {/* Footer Stats */}
      {!questionSession && <div className={`p-6 bg-[#f4ebdd] dark:bg-[#272019] border-t border-[#eee6d6] dark:border-white/[0.06] ${collapsed ? 'px-4' : 'p-6'}`}>
        {!collapsed ? (
          <div className="space-y-3">
            <div className="flex justify-between text-[11px] font-black text-[#a79c8e] dark:text-[#7d6f5c] uppercase tracking-widest">
              <span>Progressão Nível {stats.level}</span>
              <span>{stats.xp % 1000}/1000</span>
            </div>
            <div className="w-full h-1 bg-[#eee6d6] dark:bg-[#3a2f22] rounded-full overflow-hidden">
              <div className="h-full bg-[#c9773e] dark:bg-[#d9772b] transition-all duration-500" style={{ width: `${(stats.xp % 1000) / 10}%` }} />
            </div>
            <div className="flex justify-between items-center bg-[#fdfbf7] dark:bg-[#1c1712] p-3 rounded-xl border border-[#eee6d6] dark:border-white/[0.06]">
              <div className="flex flex-col">
                <span className="text-[11px] font-black text-[#c9773e] dark:text-[#d9772b] uppercase tracking-widest">Moedas</span>
                <span className="text-sm font-black text-[#473c33] dark:text-[#f4ebdd]">{stats.coins}</span>
              </div>
              <Trophy className="w-4 h-4 text-[#c9773e] dark:text-[#d9772b]" />
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <div className="relative">
              <Trophy className="w-6 h-6 text-[#c9773e] dark:text-[#d9772b]" />
              <div className="absolute -top-2 -right-2 bg-[#c9773e] dark:bg-[#d9772b] text-white text-[11px] font-black w-4 h-4 rounded-full flex items-center justify-center">{stats.level}</div>
            </div>
          </div>
        )}
      </div>}
    </div>
  );
};

export default Sidebar;
