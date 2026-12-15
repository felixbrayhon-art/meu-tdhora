import React, { useState, useEffect } from 'react';
import { AppView, TimerMode, UserStats, HubCategory, EditalConfig, SmartRevisionItem, StudyProfile, QuizAttempt, QuizFolder, SmartRevisionSystem } from '../types';
import { getProactiveAdvice } from '../services/geminiService';
import { motion, AnimatePresence } from 'motion/react';
import { ScrollText, BookOpen, BarChart3, Bookmark, ClipboardList, Zap, FileText, Smile, Heart, Cloud, ArrowRight, PenLine, RotateCcw, Copy, Briefcase, Folder, Clock, Calendar, Bell, AlertTriangle, Scale, Search } from './icons';
import MotivationView from './MotivationView';


// Método VR ainda está em desenvolvimento: o cartão fica escondido do aluno até o fluxo estar pronto (mude para true para voltar).
const SHOW_VR_METHOD_CARD = false;
interface HubProps {
  setView: (view: AppView) => void;
  setTimerMode: (mode: TimerMode) => void;
  flashcardCount: number;
  stats: UserStats;
  activeChannel: 'RELAX' | 'MPB' | null;
  setActiveChannel: (ch: 'RELAX' | 'MPB' | null) => void;
  isPlayingRain: boolean;
  setIsPlayingRain: (p: boolean) => void;
  editalConfig: EditalConfig;
  setStrategicMode: (s: boolean) => void;
  setGuidedLessonData: (data: { subject: string; topic: string }) => void;
  setLivingLessonData: (data: { subject: string; topic: string }) => void;
  smartRevisionItems: SmartRevisionItem[];
  isAIEnabled: boolean;
  user: any; // FirebaseUser
  onLogin: () => void;
  isSyncing: boolean;
  attempts: QuizAttempt[];
  folders: QuizFolder[];
  smartSystem: SmartRevisionSystem;
  isAdmin?: boolean;
  onReactivateEdital?: () => void;
  category: HubCategory;
  onCategoryChange: (c: HubCategory) => void;
}

const Hub: React.FC<HubProps> = ({ setView, setTimerMode, flashcardCount, stats, activeChannel, setActiveChannel, isPlayingRain, setIsPlayingRain, editalConfig, setStrategicMode, setGuidedLessonData, setLivingLessonData, smartRevisionItems, isAIEnabled, isSyncing, attempts, folders, smartSystem, isAdmin, onReactivateEdital, category, onCategoryChange }) => {
  // A barra de secoes subiu para a barra unica do topo (components/ToolTabs.tsx),
  // entao quem manda na categoria agora e o App, nao este componente.
  const activeTab = category;
  const setActiveTab = onCategoryChange;
  const [copyFeedback, setCopyFeedback] = useState(false);

  // Guided Lesson Input States
  const [guidedSubject, setGuidedSubject] = useState('');
  const [guidedTopic, setGuidedTopic] = useState('');
  const [livingSubject, setLivingSubject] = useState('');
  const [livingTopic, setLivingTopic] = useState('');
  const [livingHint, setLivingHint] = useState(false);

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
  };

  const pendingRevisions = smartRevisionItems.filter((i) => i.status === 'PENDING').length;

  /* O Painel abria sem dizer onde o aluno tinha parado: ele via a mesma grade
   * de ferramentas todo dia e precisava lembrar sozinho do que estava no meio.
   * `attempts` e `folders` já chegavam aqui como props e não eram usados —
   * agora viram uma linha só: o último caderno respondido, o placar daquela
   * vez e há quanto tempo foi. Sem histórico, nada aparece (não inventamos um
   * estado vazio para quem nunca começou). */
  const ultimaParada = React.useMemo(() => {
    const ultima = attempts.reduce<QuizAttempt | null>(
      (maior, a) => (!maior || a.date > maior.date ? a : maior),
      null,
    );
    if (!ultima) return null;
    const pasta = folders.find((f) => f.id === ultima.folderId);
    const caderno = pasta?.notebooks.find((n) => n.id === ultima.notebookId);
    if (!caderno) return null;
    const dias = Math.floor((Date.now() - ultima.date) / 86400000);
    const quando = dias <= 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`;
    return { caderno: caderno.name, pasta: pasta?.name ?? '', ultima, quando };
  }, [attempts, folders]);
  const sectionIntro: Record<HubCategory, { eyebrow: string; title: string; description: string }> = {
    ESTUDO: { eyebrow: 'PAINEL DE ESTUDO', title: 'O que você quer estudar hoje?', description: 'Escolha uma ferramenta para começar do seu jeito.' },
    EDITAL: { eyebrow: stats.studyProfile === 'FACULDADE' ? 'GRADE CURRICULAR' : 'SEU EDITAL', title: 'Organize seus próximos passos', description: 'Acesse seu conteúdo e acompanhe o que já avançou.' },
    ORGANIZACAO: { eyebrow: 'ROTINA', title: 'Organize o seu tempo', description: 'Escolha um ritmo de estudo que funcione para você.' },
    RELAXE: { eyebrow: 'PAUSA & BEM-ESTAR', title: 'Faça uma pausa', description: 'Ajuste o ambiente e recupere o foco.' },
    REVISAO: { eyebrow: 'REVISÃO', title: 'Retome os pontos importantes', description: 'Revise o conteúdo no seu ritmo.' },
    MOTIVACAO: { eyebrow: 'MOTIVAÇÃO', title: 'Um passo de cada vez', description: 'Encontre um pequeno impulso para continuar.' },
    PERFORMANCE: { eyebrow: 'SEU PROGRESSO', title: 'Veja o caminho percorrido', description: 'Acompanhe seu ritmo e ajuste sua rotina.' },
  };

  const handleHubTabKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const activeIndex = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (activeIndex < 0 || tabs.length === 0) return;
    event.preventDefault();
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (activeIndex + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    tabs[nextIndex].focus();
    tabs[nextIndex].click();
  };

  return (
    <div className="hub-main-layout space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-700 pb-28">

      <section aria-labelledby="hub-section-title" className="hub-section-heading px-1">
        <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.24em] text-[#b65f2e] dark:text-[#e8894a]">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#e96f34] shadow-[0_0_0_4px_rgba(233,111,52,0.12)]" />
          {sectionIntro[activeTab].eyebrow}
        </p>
        <h1 id="hub-section-title" className="font-logo text-2xl leading-tight text-[#473c33] dark:text-[#f4ebdd] sm:text-3xl">
          {sectionIntro[activeTab].title}
        </h1>
        <p className="mt-1 text-sm font-medium text-[#8f8375] dark:text-[#a89680]">
          {sectionIntro[activeTab].description}
        </p>
      </section>

      <div id="hub-tabpanel" data-section={activeTab} role="tabpanel" aria-label={`Conteúdo: ${activeTab.toLowerCase()}`} tabIndex={0} className="hub-module-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 min-h-[400px] focus-visible:outline-none">
        {(activeTab === 'ESTUDO' || activeTab === 'EDITAL') && (
          <>
            {ultimaParada && (
              <div className="hub-retomar">
                <button
                  onClick={() => setView('TDH_QUESTOES')}
                  className="flex w-full flex-col items-start gap-4 rounded-[32px] border border-[#e4d4bd] bg-[#fffdf2] p-6 text-left transition-transform hover:scale-[1.01] active:scale-95 sm:flex-row sm:items-center sm:justify-between dark:border-white/10 dark:bg-[#5c3428]"
                >
                  <div className="flex items-center gap-5">
                    <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#fec868] text-[#42251d]">
                      <Bookmark className="h-7 w-7" />
                    </span>
                    <span className="block">
                      <span className="block text-xs font-medium text-[#705a4d] dark:text-[#c9ad96]">Você parou aqui, {ultimaParada.quando}</span>
                      <span className="mt-0.5 block font-logo text-xl leading-tight text-[#42251d] dark:text-[#f0e89f]">{ultimaParada.caderno}</span>
                      <span className="mt-1 block text-sm font-medium text-[#705a4d] dark:text-[#c9ad96]">
                        {ultimaParada.pasta ? `${ultimaParada.pasta} · ` : ''}
                        {ultimaParada.ultima.score} de {ultimaParada.ultima.total} certas
                      </span>
                    </span>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-3 rounded-2xl bg-[#a83100] px-6 py-3 text-sm font-bold text-white">
                    Retomar
                    <ArrowRight className="h-5 w-5" />
                  </span>
                </button>
              </div>
            )}

            {pendingRevisions > 0 && (
              <div className="lg:col-span-3">
                <button onClick={() => setView('SMART_REVISION')} className="w-full bg-[#ec9700] p-1 text-white rounded-[45px] group transition-all hover:scale-[1.01] active:scale-95 shadow-2xl relative overflow-hidden">
                  <div className="bg-[#473c33] rounded-[32px] p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-8 relative z-10">
                    <div className="flex items-center gap-6">
                      <div className="w-16 h-16 bg-[#fec868] rounded-3xl flex items-center justify-center shadow-inner group-hover:scale-110 transition-transform">
                        <Zap className="w-10 h-10" />
                      </div>
                      <div className="text-left">
                        <h3 className="font-logo text-2xl uppercase leading-tight">VALIDAÇÃO DE ONTEM</h3>
                        <p className="text-[#fed386] font-bold text-xs uppercase tracking-widest mt-1">Você tem {pendingRevisions} temas para validar hoje</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 bg-[#fec868] text-white px-8 py-4 rounded-3xl font-bold uppercase tracking-widest group-hover:bg-white group-hover:text-[#fec868] transition-all">
                      COMEÇAR AGORA
                      <ArrowRight className="w-6 h-6" />
                    </div>
                  </div>

                  {/* Background glow effects */}
                  <div className="absolute top-0 right-0 w-64 h-64 bg-[#fec868]/20 blur-[100px] -mr-32 -mt-32"></div>
                </button>
              </div>
            )}

            {/* Edital-only Strategic Entry if not active */}
            {activeTab === 'EDITAL' && !editalConfig.isActive && (
              <div className="lg:col-span-3">
                {onReactivateEdital && editalConfig.subjects.length > 0 && (
                  <button onClick={onReactivateEdital} className="mb-4 w-full rounded-2xl border-2 border-[#fec868] bg-white px-6 py-4 text-left text-sm font-bold uppercase tracking-widest text-[#473c33] hover:bg-[#fff6ed]">
                    Reativar {stats.studyProfile === 'FACULDADE' ? 'grade' : 'edital'} anterior ({editalConfig.subjects.length} matérias, dados preservados)
                  </button>
                )}
                <button onClick={() => setView('EDITAL_SETUP')} className="w-full bg-[#473c33] text-white p-8 rounded-[32px] text-left relative overflow-hidden group transition-all hover:scale-[1.01] hover:shadow-2xl animate-in zoom-in-95 duration-300">
                  <div className="absolute top-0 right-0 p-8 text-black/10 scale-150 rotate-12 transition-transform group-hover:scale-[1.8] group-hover:rotate-0">
                    <Zap className="w-48 h-48" fill="currentColor" />
                  </div>
                  <div className="max-w-2xl relative z-10">
                    <div className="mb-10 w-16 h-16 bg-white/10 text-[#fed386] rounded-3xl flex items-center justify-center backdrop-blur-md border border-white/10 shadow-inner group-hover:bg-[#fecc73] group-hover:text-white transition-all">
                      <FileText className="w-10 h-10" />
                    </div>
                    {stats.studyProfile === 'FACULDADE' ? (
                      <>
                        <h2 className="font-logo text-4xl mb-4 uppercase leading-none">
                          ATIVAR GRADE <span className="text-[#fecc73] group-hover:text-white transition-colors">curricular</span>
                        </h2>
                        <p className="text-gray-400 dark:text-[#7d6f5c] font-medium text-lg leading-relaxed mb-10 max-w-lg">Conecte o conteúdo das suas disciplinas e o período acadêmico atual às funções de IA do app.</p>
                        <div className="inline-flex items-center gap-4 bg-[#fec868] text-white px-8 py-4 rounded-3xl font-bold uppercase tracking-widest shadow-2xl group-hover:bg-white group-hover:text-[#fec868] transition-all">
                          CONFIGURAR MINHA GRADE AGORA
                          <ArrowRight className="w-6 h-6" />
                        </div>
                      </>
                    ) : (
                      <>
                        <h2 className="font-logo text-4xl mb-4 uppercase leading-none">
                          ATIVAR MODO <span className="text-[#fecc73] group-hover:text-white transition-colors">edital</span>
                        </h2>
                        <p className="text-gray-400 dark:text-[#7d6f5c] font-medium text-lg leading-relaxed mb-10 max-w-lg">Conecte seu conteúdo programático diretamente às funções de IA do app.</p>
                        <div className="inline-flex items-center gap-4 bg-[#fec868] text-white px-8 py-4 rounded-3xl font-bold uppercase tracking-widest shadow-2xl group-hover:bg-white group-hover:text-[#fec868] transition-all">
                          CONFIGURAR MEU EDITAL AGORA
                          <ArrowRight className="w-6 h-6" />
                        </div>
                      </>
                    )}
                  </div>
                </button>
              </div>
            )}

            {(activeTab === 'ESTUDO' || (activeTab === 'EDITAL' && editalConfig.isActive)) && (
              <>
                {activeTab === 'EDITAL' && editalConfig.isActive && (
                  <div className="lg:col-span-3">
                    <button onClick={() => setView('EDITAL_VIEW')} className="w-full bg-[#473c33] text-white p-6 rounded-[32px] flex items-center justify-between group transition-all hover:scale-[1.01] border-2 border-[#fec868]/30">
                      <div className="flex items-center gap-6">
                        <div className="w-16 h-16 bg-[#fec868] rounded-3xl flex items-center justify-center group-hover:scale-110 transition-transform">
                          <PenLine className="w-8 h-8" />
                        </div>
                        <div className="text-left">
                          <h3 className="font-logo text-2xl uppercase">{stats.studyProfile === 'FACULDADE' ? 'MINHA GRADE CURRICULAR - VISUALIZAR E EDITAR' : 'MEU EDITAL - VISUALIZAR E EDITAR'}</h3>
                          <p className="text-[#fed386] font-medium text-sm mt-1 leading-relaxed">{stats.studyProfile === 'FACULDADE' ? 'Gerencie as disciplinas e o progresso do seu período' : 'Gerencie seu conteúdo programático e progresso verticalizado'}</p>
                        </div>
                      </div>
                      <div className="bg-[#fec868] text-white p-4 rounded-2xl group-hover:bg-white group-hover:text-[#fec868] transition-all">
                        <ArrowRight className="w-6 h-6" />
                      </div>
                    </button>
                  </div>
                )}

                {editalConfig.isActive && (
                  <div className="lg:col-span-3">
                    <button onClick={() => setView('STUDY_CYCLE')} className="w-full bg-[#ffb22a] text-[#42251d] dark:bg-[#8c2c0b] dark:text-[#f4ebdd] p-6 rounded-[32px] flex items-center justify-between group transition-all hover:scale-[1.01] shadow-[#ffe6b9]/60">
                      <div className="flex items-center gap-6">
                        <div className="w-16 h-16 bg-white/20 rounded-3xl flex items-center justify-center group-hover:scale-110 transition-transform backdrop-blur-md">
                          <RotateCcw className="w-8 h-8 font-bold" />
                        </div>
                        <div className="text-left">
                          <div className="flex items-center gap-2">
                            <h3 className="font-logo text-2xl uppercase">MEU CICLO DE ESTUDO</h3>
                            <span className="bg-white/20 px-2 py-0.5 rounded-lg text-xs font-bold uppercase tracking-widest border border-white/10">INTERLIGADO</span>
                          </div>
                          <p className="text-[#42251d] dark:text-[#f4ebdd] font-medium text-sm mt-1 leading-relaxed">{stats.studyProfile === 'FACULDADE' ? 'Intercale matérias automaticamente com base nos pesos da sua grade curricular' : 'Intercale matérias automaticamente com base nos pesos do seu edital'}</p>
                        </div>
                      </div>
                      <div className="bg-white text-[#fec868] dark:text-[#42251d] p-4 rounded-2xl group-hover:bg-[#ec9700] group-hover:text-[#28150d] transition-all shadow-lg">
                        <ArrowRight className="w-6 h-6" />
                      </div>
                    </button>
                  </div>
                )}

              </>
            )}
          </>
        )}

        {activeTab === 'ORGANIZACAO' && (
          <>
                {/* Estes cartões moravam na aba Edital e eram a maior parte do que poluía aquela
                    tela — ela agora tem só o edital. Vieram inteiros para cá, nenhum some do app:
                    vários (Biblioteca Drive, Anotações, Caderno digital, Bloco imutável) só têm
                    esta porta de entrada. */}
                <div className="hub-section-label col-span-full flex flex-wrap items-baseline gap-x-3 gap-y-1 pt-2">
                  <h3 className="font-logo text-sm uppercase tracking-[0.18em] text-[#473c33] dark:text-[#f2efd2]">Estudar</h3>
                  <p className="text-xs font-bold uppercase tracking-widest text-gray-500 dark:text-[#b7aa96]">praticar e consultar</p>
                </div>

<button onClick={() => setView('DRIVE_READER')} className={`p-6 rounded-[32px] text-left border transition-all hover:shadow-xl hover:scale-[1.02] group relative overflow-hidden animate-in zoom-in-95 duration-300 bg-white dark:bg-[#272019] border-gray-100 dark:border-white/[0.06] shadow-sm dark:shadow-none`}>
                  <div className={`mb-8 w-12 h-12 rounded-2xl flex items-center justify-center relative z-10 shadow-sm bg-[#fff6e8] dark:bg-[#3a2f22] text-[#fec868] dark:text-[#d9772b]`}>
                    <Folder className="w-7 h-7" />
                  </div>
                  <h2 className="font-logo text-2xl mb-2 uppercase">
                    BIBLIOTECA <span className="text-[#fed386]">drive</span>
                  </h2>
                  <p className={`text-sm font-bold uppercase tracking-widest text-xs text-gray-400 dark:text-[#7d6f5c]`}>Livros & PDFs do Drive</p>
                </button>


                {isAdmin && (
                  <button onClick={() => setView('ADMIN_QUESTION_REVIEW')} className={`p-6 rounded-[32px] text-left border transition-all hover:shadow-xl hover:scale-[1.02] group relative overflow-hidden animate-in zoom-in-95 duration-300 bg-white dark:bg-[#272019] border-gray-100 dark:border-white/[0.06] shadow-sm dark:shadow-none`}>
                    <div className={`mb-8 w-12 h-12 rounded-2xl flex items-center justify-center relative z-10 shadow-sm bg-[#f4f7ec] text-[#abc270]`}>
                      <ClipboardList className="w-7 h-7" />
                    </div>
                    <h2 className="font-logo text-2xl mb-2 uppercase">
                      REVISÃO <span className="text-[#b1c77b]">import.</span>
                    </h2>
                    <p className={`text-sm font-bold uppercase tracking-widest text-xs text-gray-400 dark:text-[#7d6f5c]`}>Banco de questões (admin)</p>
                  </button>
                )}

                {SHOW_VR_METHOD_CARD && (
                <button type="button" disabled aria-describedby="vr-method-status" className={`p-6 rounded-[32px] text-left border transition-all cursor-not-allowed opacity-75 group relative overflow-hidden animate-in zoom-in-95 duration-300 delay-75 bg-white dark:bg-[#272019] border-gray-100 dark:border-white/[0.06] shadow-sm dark:shadow-none`}>
                  <span id="vr-method-status" className="absolute top-5 right-5 rounded-full bg-[#fff1e8] px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-[#b65f2e] dark:bg-[#3a2f22] dark:text-[#e8a46f]">Em desenvolvimento</span>
                  <div className={`mb-8 w-12 h-12 rounded-2xl flex items-center justify-center relative z-10 shadow-sm bg-[#fff6e8] dark:bg-[#3a2f22] text-[#fec868] dark:text-[#d9772b]`}>
                    <Search className="w-7 h-7" />
                  </div>
                  <h2 className="font-logo text-2xl mb-2 relative z-10 uppercase">
                    Método <span className="text-[#fecc73]">VR</span>
                  </h2>
                  <p className={`text-sm mb-4 relative z-10 font-bold uppercase tracking-widest text-xs text-gray-400 dark:text-[#7d6f5c]`}>Engenharia reversa de questões</p>
                </button>
                )}

                <div className="hub-section-label col-span-full flex flex-wrap items-baseline gap-x-3 gap-y-1 pt-2">
                  <h3 className="font-logo text-sm uppercase tracking-[0.18em] text-[#473c33] dark:text-[#f2efd2]">Escrever</h3>
                  <p className="text-xs font-bold uppercase tracking-widest text-gray-500 dark:text-[#b7aa96]">anotar à mão</p>
                </div>

                <button onClick={() => setView('NOTES')} className={`p-6 rounded-[32px] text-left border transition-all hover:shadow-xl hover:scale-[1.02] group relative overflow-hidden animate-in zoom-in-95 duration-300 bg-white dark:bg-[#272019] border-gray-100 dark:border-white/[0.06] shadow-sm dark:shadow-none`}>
                  <div className={`mb-8 w-12 h-12 rounded-2xl flex items-center justify-center relative z-10 shadow-sm bg-[#fff6e8] dark:bg-[#3a2f22] text-[#fec868] dark:text-[#d9772b]`}>
                    <PenLine className="w-7 h-7" />
                  </div>
                  <h2 className="font-logo text-2xl mb-2 uppercase">
                    ANOTA<span className="text-[#fecc73]">ções</span>
                  </h2>
                  <p className={`text-sm font-bold uppercase tracking-widest text-xs text-gray-400 dark:text-[#7d6f5c]`}>Escreva à mão</p>
                </button>


                <button onClick={() => setView('DIGITAL_NOTEBOOK')} className={`p-6 rounded-[32px] text-left border transition-all hover:shadow-xl hover:scale-[1.02] group relative overflow-hidden animate-in zoom-in-95 duration-300 bg-white dark:bg-[#272019] border-gray-100 dark:border-white/[0.06] shadow-sm dark:shadow-none`}>
                  <div className={`mb-8 w-12 h-12 rounded-2xl flex items-center justify-center relative z-10 shadow-sm bg-[#fff6e8] dark:bg-[#3a2f22] text-[#e96f34] dark:text-[#d9772b]`}>
                    <BookOpen className="w-7 h-7" />
                  </div>
                  <h2 className="font-logo text-2xl mb-2 uppercase">CADERNO <span className="text-[#e96f34] dark:text-[#d9772b]">digital</span></h2>
                  <p className={`text-sm font-bold uppercase tracking-widest text-xs text-gray-400 dark:text-[#7d6f5c]`}>Escrita, PDFs e desenhos</p>
                </button>


                <div className="hub-section-label col-span-full flex flex-wrap items-baseline gap-x-3 gap-y-1 pt-2">
                  <h3 className="font-logo text-sm uppercase tracking-[0.18em] text-[#473c33] dark:text-[#f2efd2]">Aulas com IA</h3>
                  <p className="text-sm font-medium text-gray-500 dark:text-[#b7aa96] leading-relaxed">a IA ensina o conteúdo para você</p>
                </div>

<button onClick={() => setView('SAVED_GUIDED_LESSONS')} className={`p-6 rounded-[32px] text-left border transition-all hover:shadow-xl hover:scale-[1.02] group relative overflow-hidden animate-in zoom-in-95 duration-300 delay-200 bg-white dark:bg-[#272019] border-[#fff0d5] dark:border-white/[0.06] shadow-sm dark:shadow-none`}>
                  <div className={`mb-8 w-12 h-12 rounded-2xl flex items-center justify-center relative z-10 shadow-sm bg-[#fff6e8] dark:bg-[#3a2f22] text-[#fec868] dark:text-[#d9772b]`}>
                    <Bookmark className="w-7 h-7" />
                  </div>
                  <h2 className="font-logo text-2xl mb-2 uppercase">
                    AULAS <span className="text-[#fecc73]">salvas</span>
                  </h2>
                  <p className={`text-sm font-bold uppercase tracking-widest text-xs text-gray-400 dark:text-[#7d6f5c]`}>Biblioteca Offline</p>
                </button>


                <div className={`text-white p-6 rounded-[32px] text-left relative overflow-hidden group transition-all animate-in zoom-in-95 duration-300 delay-200 shadow-2xl dark:shadow-none bg-[#473c33] dark:bg-[#2e2519] dark:border dark:border-white/[0.06]`}>
                  <div className="mb-6 w-12 h-12 bg-white/10 text-[#fed386] rounded-2xl flex items-center justify-center backdrop-blur-md border border-white/10">
                    <BookOpen className="w-7 h-7" />
                  </div>
                  <h2 className="font-logo text-3xl mb-2 uppercase leading-none">
                    AULA <span className="text-[#fecc73]">GUIADA</span>
                  </h2>
                  <p className="text-[#fed386]/80 text-xs font-bold uppercase tracking-widest mb-6">Explicação contínua · revisão ativa</p>

                  <div className="flex flex-col gap-2 relative z-10">
                    <input type="text" placeholder="Disciplina (ex.: Português)" value={guidedSubject} onChange={(e) => setGuidedSubject(e.target.value)} className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#fecc73] transition-all placeholder:text-white/30" />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Assunto (Ex: Crase)"
                        value={guidedTopic}
                        onChange={(e) => setGuidedTopic(e.target.value)}
                        className="flex-1 bg-white/10 border border-white/20 rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#fecc73] transition-all placeholder:text-white/30"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (guidedSubject && guidedTopic) {
                              setGuidedLessonData({
                                subject: guidedSubject,
                                topic: guidedTopic,
                              });
                              setView('GUIDED_LESSON');
                            }
                          }
                        }}
                      />
                      <button
                        onClick={() => {
                          if (guidedSubject && guidedTopic) {
                            setGuidedLessonData({
                              subject: guidedSubject,
                              topic: guidedTopic,
                            });
                            setView('GUIDED_LESSON');
                          }
                        }}
                        aria-label="Criar Aula Guiada" className="bg-[#fecc73] hover:bg-[#fec868] text-white min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-all"
                      >
                        <ArrowRight className="w-5 h-5" />
                      </button>
                    </div>
                    {livingHint && (!livingSubject.trim() || !livingTopic.trim()) && <p role="alert" className="text-xs font-bold text-[#fff6e8]">Preencha a disciplina e o assunto para criar a aula.</p>}
                  </div>

                  <div className="absolute -right-4 -bottom-4 transition-opacity">
                    <BookOpen className="w-32 h-32 text-black/5 group-hover:text-black/10" />
                  </div>
                </div>

                <div className="text-white p-6 rounded-[32px] text-left relative overflow-hidden group transition-all animate-in zoom-in-95 duration-300 delay-200 shadow-2xl dark:shadow-none bg-[#473c33] dark:bg-[#d9772b]">
                  <div className="mb-6 w-12 h-12 bg-white/10 text-[#fed386] rounded-2xl flex items-center justify-center backdrop-blur-md border border-white/10">
                    <ScrollText className="w-7 h-7" />
                  </div>
                  <h2 className="font-logo text-3xl mb-2 uppercase leading-none">
                    AULA <span className="text-[#fff6e8]">VIVA</span>
                  </h2>
                  <p className="text-[#fff6e8]/90 text-sm font-medium mb-6 leading-relaxed">Conteúdo em páginas, quadros e linha do tempo</p>

                  <div className="flex flex-col gap-2 relative z-10">
                    <input type="text" placeholder="Disciplina (ex.: Literatura)" value={livingSubject} onChange={(e) => setLivingSubject(e.target.value)} className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#fecc73] transition-all placeholder:text-white/75 text-white" />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Assunto (Ex: Dom Casmurro)"
                        value={livingTopic}
                        onChange={(e) => setLivingTopic(e.target.value)}
                        className="flex-1 bg-white/10 border border-white/20 rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#fecc73] transition-all placeholder:text-white/75 text-white"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && livingSubject.trim() && livingTopic.trim()) {
                            setLivingLessonData({ subject: livingSubject.trim(), topic: livingTopic.trim() });
                            setView('LIVING_LESSON');
                          }
                        }}
                      />
                      <button
                        aria-label="Criar Aula Viva"
                        onClick={() => {
                          if (livingSubject.trim() && livingTopic.trim()) {
                            setLivingHint(false);
                            setLivingLessonData({ subject: livingSubject.trim(), topic: livingTopic.trim() });
                            setView('LIVING_LESSON');
                          } else {
                            setLivingHint(true);
                          }
                        }}
                        className="bg-[#fecc73] hover:bg-[#fec868] text-white min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-all"
                      >
                        <ArrowRight className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  <div className="absolute -right-4 -bottom-4 transition-opacity">
                    <ScrollText className="w-32 h-32 text-black/5 group-hover:text-black/10" />
                  </div>
                </div>

                <div className="hub-section-label col-span-full flex flex-wrap items-baseline gap-x-3 gap-y-1 pt-2">
                  <h3 className="font-logo text-sm uppercase tracking-[0.18em] text-[#473c33] dark:text-[#f2efd2]">Organizar</h3>
                  <p className="text-xs font-bold uppercase tracking-widest text-gray-500 dark:text-[#b7aa96]">tempo e rotina</p>
                </div>

<button
                  onClick={() => {
                    setView('DYNAMIC_TIMER');
                  }}
                  className={`p-6 rounded-[32px] text-left border transition-all hover:shadow-xl hover:scale-[1.02] group relative overflow-hidden animate-in zoom-in-95 duration-300 delay-150 bg-white dark:bg-[#272019] border-[#fee6d5] dark:border-white/[0.06]`}
                >
                  <div className={`mb-6 w-12 h-12 rounded-2xl flex items-center justify-center relative z-10 shadow-sm bg-[#fff1e8] text-[#fdad74]`}>
                    <Clock className="w-7 h-7" />
                  </div>
                  <h2 className="font-logo text-3xl mb-2 uppercase">
                    BLOCO <span className="text-[#fdad74]">IMUTÁVEL</span>
                  </h2>
                  <p className={`text-xs font-bold uppercase tracking-widest leading-tight text-gray-400 dark:text-[#7d6f5c]`}>{'Timer Dinâmico 40min'}</p>
                  <div className="mt-4 flex gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#fdb887]"></span>
                    <span className="w-2 h-2 rounded-full bg-[#fed386]"></span>
                    <span className="w-2 h-2 rounded-full bg-[#bcce8d]"></span>
                  </div>
                </button>

<button
              onClick={() => {
                setTimerMode(TimerMode.POMODORO);
                setView('TIMER');
              }}
              className="bg-white dark:bg-[#272019] p-6 rounded-[32px] text-left border border-gray-100 dark:border-white/[0.06] transition-all hover:shadow-xl hover:scale-[1.02] group relative overflow-hidden animate-in zoom-in-95 duration-300"
            >
              <div className="mb-8 w-12 h-12 bg-[#fff6e8] text-[#fec868] rounded-2xl flex items-center justify-center">
                <Clock className="w-7 h-7" />
              </div>
              <h2 className="font-logo text-2xl mb-2">POMODORO</h2>
              <p className="text-gray-400 dark:text-[#7d6f5c] text-xs font-bold uppercase tracking-widest">Gestão de Tempo</p>
            </button>
            <button onClick={() => setView('STUDY_PLAN')} className="bg-white dark:bg-[#272019] p-6 rounded-[32px] text-left border border-gray-100 dark:border-white/[0.06] transition-all hover:shadow-xl hover:scale-[1.02] group relative overflow-hidden animate-in zoom-in-95 duration-300 delay-75">
              <div className="mb-8 w-12 h-12 bg-[#fff6e8] text-[#fec868] rounded-2xl flex items-center justify-center">
                <Calendar className="w-7 h-7" />
              </div>
              <h2 className="font-logo text-2xl mb-2 uppercase">CRONOGRAMA</h2>
              <p className="text-gray-400 dark:text-[#7d6f5c] text-xs font-bold uppercase tracking-widest text-xs">Ciclo de Estudo</p>
            </button>
            <button onClick={() => setView('FOCUS_MODE')} className="hub-focus-card p-6 rounded-[32px] text-left relative overflow-hidden group transition-all hover:scale-[1.02] hover:shadow-xl animate-in zoom-in-95 duration-300 delay-150 shadow-[#ffe6b9]/60 dark:shadow-black/30">
              <div className="mb-8 w-12 h-12 bg-[#42251d]/10 text-[#8c2c0b] dark:bg-white/10 dark:text-[#f0e89f] rounded-2xl flex items-center justify-center backdrop-blur-sm">
                <Bell className="w-7 h-7" />
              </div>
              <h2 className="font-logo text-2xl mb-2 uppercase">PAUSAS & LEMBRETES</h2>
              <p className="text-[#705a4d] dark:text-[#f4ebdd] text-xs font-bold uppercase tracking-widest">Água, medicação e transição</p>
            </button>
          </>
        )}

        {activeTab === 'RELAXE' && (
          <>
            <div className="bg-white dark:bg-[#272019] rounded-[32px] p-8 border border-gray-100 dark:border-white/[0.06] flex flex-col justify-between shadow-sm dark:shadow-none relative overflow-hidden h-full animate-in zoom-in-95 duration-300 lg:col-span-2">
              <div>
                <h2 className="font-logo text-3xl uppercase mb-2 leading-none">
                  AMBIENTE <span className="text-[#fed386]">SONORO</span>
                </h2>
                <p className="text-gray-400 dark:text-[#7d6f5c] font-medium text-sm mb-10 leading-relaxed">Controle o Lofi e os ruídos brancos</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <button onClick={() => setActiveChannel(activeChannel === 'RELAX' ? null : 'RELAX')} className={`p-6 rounded-[32px] flex flex-col items-center gap-2 transition-all border-4 ${activeChannel === 'RELAX' ? 'bg-[#fed386] border-[#fed386] text-white shadow-xl shadow-[#fff0d5]/60 dark:shadow-black/30' : 'bg-gray-50 dark:bg-[#272019] border-transparent text-gray-400 dark:text-[#7d6f5c] hover:border-gray-200 dark:hover:border-white/[0.1]'}`}>
                  <span className="text-xs font-bold uppercase tracking-widest ">LOFI RELAX</span>
                </button>
                <button onClick={() => setIsPlayingRain(!isPlayingRain)} className={`p-6 rounded-[32px] flex items-center justify-center gap-4 transition-all border-4 ${isPlayingRain ? 'bg-[#fecc73] border-[#fecc73] text-white shadow-xl shadow-[#fff0d5]/60 dark:shadow-black/30' : 'bg-gray-50 dark:bg-[#272019] border-transparent text-gray-400 dark:text-[#7d6f5c] hover:border-gray-200 dark:hover:border-white/[0.1]'}`}>
                  <Cloud className="w-6 h-6" />
                </button>
              </div>
            </div>

            <button
              onClick={() => {
                setTimerMode(TimerMode.EMERGENCY);
                setView('TIMER');
              }}
              className="gradient-orange text-white p-6 rounded-[32px] text-left relative overflow-hidden group transition-all hover:scale-[1.02] hover:shadow-xl animate-in zoom-in-95 duration-300 delay-150 h-full"
            >
              <div className="mb-8">
                <AlertTriangle className="w-12 h-12" />
              </div>
              <h2 className="font-logo text-2xl leading-none uppercase">EMERGÊNCIA</h2>
              <p className="text-white/80 text-xs font-bold uppercase tracking-widest mt-2">Dê o primeiro passo agora</p>
            </button>
          </>
        )}

        {activeTab === 'MOTIVACAO' && <MotivationView />}
      </div>

      <footer className="pt-12 mt-12 border-t border-gray-100 dark:border-white/[0.06] text-center animate-in fade-in duration-700">
        <div className="max-w-2xl mx-auto space-y-4">
          <p className="text-gray-500 dark:text-[#a89680] font-medium text-sm leading-relaxed px-6">
            Olá, sou o <span className="text-[#473c33] dark:text-[#f4ebdd] font-bold ">Brayhon</span>. Criei este app para ser um espaço de estudo seguro para pessoas neurodivergentes. Também tenho <span className="text-[#fdad74] dark:text-[#d9772b] font-bold">TDAH</span> e sei que cada pessoa encontra o foco do seu jeito.
          </p>
          <p className="text-gray-300 dark:text-[#7d6f5c] font-medium text-sm leading-relaxed">Criado com propósito • TDAH ORA</p>
        </div>
      </footer>
    </div>
  );
};

export default Hub;
