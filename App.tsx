import React, { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { AppView, HubCategory, TimerMode, Flashcard, FlashcardFolder, UserStats, QuizFolder, Notebook, QuizAttempt, StudyPlan, DailyHistory, StudySubject, StudySession, Activity, QuizQuestion, StudyProfile, FocusSettings, EditalConfig, SmartRevisionSystem, SmartRevisionItem, ErrorVaultItem, SocialState, StudyCycle, StudyCycleStep, HandwrittenNote, NoteFolder } from './types';
import Header from './components/Header';
import Hub from './components/Hub';
import LoginModal from './components/LoginModal';
import SplashScreen from './components/SplashScreen';
import FishCompanion from './components/FishCompanion';
import BuildTag from './components/BuildTag';
import OnboardingFlow from './components/OnboardingFlow';
import { Ajustes, aplicarNaPagina, sanear } from './utils/ajustes';
import { criarMemoriaDeRolagem } from './utils/rolagem';
import ProfileSelection from './components/ProfileSelection';

import Sidebar from './components/Sidebar';
import ToolTabs from './components/ToolTabs';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { aplicar, assinar, chaveDe, criarSincronizador, planejar, type DocDesejado } from './utils/cloudSync';
import { minutosEstudados, restamSegundos } from './utils/relogio';
import { avisoDoQueFicouDeFora, motivoDeRecusaDoCaderno, motivoDeRecusaDoCartao } from './utils/limitesNuvem';
import { gravarTexto, lerJson, usePersistencia } from './utils/persistencia';

const TimerView = lazyWithRetry(() => import('./components/TimerView'));
const AjustesView = lazyWithRetry(() => import('./components/AjustesView'));
const FlashcardView = lazyWithRetry(() => import('./components/FlashcardView'));
const AIView = lazyWithRetry(() => import('./components/AIView'));
const MaterialsManager = lazyWithRetry(() => import('./components/MaterialsManager'));
const QuizPlayer = lazyWithRetry(() => import('./components/QuizPlayer'));
const TDHQuestoes = lazyWithRetry(() => import('./components/TDHQuestoes'));
const StudyPlanView = lazyWithRetry(() => import('./components/StudyPlanView'));
const ProfileView = lazyWithRetry(() => import('./components/ProfileView'));
const CommunityView = lazyWithRetry(() => import('./components/CommunityView'));
const FocusModeView = lazyWithRetry(() => import('./components/FocusModeView'));
const FishCatalog = lazyWithRetry(() => import('./components/FishCatalog'));
const VadeMecumView = lazyWithRetry(() => import('./components/VadeMecumView'));
const NotesView = lazyWithRetry(() => import('./components/NotesView'));
const AdminQuestionReview = lazyWithRetry(() => import('./components/AdminQuestionReview'));
const VRMethodView = lazyWithRetry(() => import('./components/VRMethodView'));
const DynamicTimer = lazyWithRetry(() => import('./components/DynamicTimer'));
const EditalSetup = lazyWithRetry(() => import('./components/EditalSetup'));
const EditalView = lazyWithRetry(() => import('./components/EditalView'));
const SmartRevisionView = lazyWithRetry(() => import('./components/SmartRevisionView'));
const SocialModule = lazyWithRetry(() => import('./components/SocialModule'));
const StudyCycleView = lazyWithRetry(() => import('./components/StudyCycleView'));
const GuidedLessonView = lazyWithRetry(() => import('./components/GuidedLessonView'));
const LivingLessonView = lazyWithRetry(() => import('./components/LivingLessonView'));
const PerformanceView = lazyWithRetry(() => import('./components/PerformanceView'));
const SavedGuidedLessonsView = lazyWithRetry(() => import('./components/SavedGuidedLessonsView'));
const DriveReader = lazyWithRetry(() => import('./components/DriveReader').then(({ DriveReader: Component }) => ({ default: Component })));
const DigitalNotebookView = lazyWithRetry(() => import('./components/DigitalNotebookView'));
const MascoteStudio = lazyWithRetry(() => import('./components/MascoteStudio'));

const LOFI_RELAX_URL = 'https://stream.zeno.fm/0r0xa792kwzuv';
const MPB_LOFI_URL = 'https://stream.zeno.fm/f978v6v6h0huv';
const RAIN_SOUND_URL = 'https://www.soundjay.com/nature/rain-01.mp3';

const APP_VIEW_IDS: AppView[] = [
  'HUB', 'TIMER', 'FLASHCARDS', 'AI_DIRECT', 'MATERIALS', 'QUIZ_PLAYER', 'TDH_QUESTOES',
  'STUDY_PLAN', 'PROFILE', 'COMMUNITY', 'FOCUS_MODE', 'DYNAMIC_TIMER', 'EDITAL_SETUP',
  'EDITAL_VIEW', 'SMART_REVISION', 'SOCIAL_MODULE', 'STUDY_CYCLE',
  'FISH_CATALOG', 'GUIDED_LESSON', 'PERFORMANCE', 'SAVED_GUIDED_LESSONS', 'DRIVE_READER',
  'VADE_MECUM', 'NOTES', 'ADMIN_QUESTION_REVIEW', 'VR_METHOD', 'DIGITAL_NOTEBOOK', 'LIVING_LESSON',
  'MASCOTE',
];
const STUDY_VIEWS: AppView[] = [
  'STUDY_CYCLE', 'FLASHCARDS', 'DYNAMIC_TIMER', 'TDH_QUESTOES', 'DRIVE_READER',
  'MATERIALS', 'QUIZ_PLAYER', 'GUIDED_LESSON', 'TIMER', 'FOCUS_MODE', 'VR_METHOD', 'DIGITAL_NOTEBOOK',
];

// Edital cadastrado antes de os assuntos passarem a sair do próprio conteúdo: a matéria tem o texto colado
// mas `topics` vazio, e aí o seletor de assunto das ferramentas não tem o que oferecer. Preenche na leitura,
// para quem já cadastrou não precisar refazer nada. A extração de IA em "Meu Edital" continua substituindo.
const comAssuntosDoConteudo = (config: EditalConfig): EditalConfig => ({
  ...config,
  subjects: (config.subjects || []).map((s) => (s.topics?.length ? s : { ...s, topics: topicosDoConteudo(s.content) })),
});

const readViewFromUrl = (): AppView => {
  const value = new URLSearchParams(window.location.search).get('view');
  // O app abre na Aula Direta: a antiga tela inicial era so um cardapio de atalhos.
  return APP_VIEW_IDS.includes(value as AppView) ? (value as AppView) : 'AI_DIRECT';
};

// O SDK do Firebase NÃO entra aqui: ele é carregado sob demanda (src/lib/firebaseLazy.ts).
// Antes, este import estático colocava app + auth + firestore no pacote inicial, e todo aluno
// baixava e interpretava tudo isso antes da primeira tela — mesmo sem nunca entrar com conta.
import type { FirebaseUser } from './src/lib/firebase';
import { OperationType, cleanData } from './src/lib/firestoreUtils';
import { carregarFirebase, esquecerQueEntrou, ferramentasDoFirestore, jaEntrouAlgumaVez, lembrarQueEntrou, marcarSessao } from './src/lib/firebaseLazy';
import { CharacterProvider } from './contexts/CharacterContext';

import { addLocalDays, toLocalDateKey } from './utils/localDate';
import { calcularRitmo } from './utils/ritmo';
import { topicosDoConteudo } from './utils/editalTopicos';
import { chaveTopico, diasParaRevisao, Evento as EventoDesempenho, NotaTopico, notaDaMateria, registrar as registrarNota } from './services/notaTopico';

const readTimerMinutes = (mode: TimerMode, fallback: number): number => {
  try {
    const v = parseInt(localStorage.getItem(`tdh_timer_minutes_${mode}`) || '', 10);
    return Number.isFinite(v) && v >= 1 && v <= 180 ? v : fallback;
  } catch {
    return fallback;
  }
};

const App: React.FC = () => {
  const [isInitializing, setIsInitializing] = useState(true);
  // Tracks whether the SplashScreen's own on-screen animation has finished — kept
  // separate from `isInitializing` (which the Firestore-sync effects below key off of)
  // so the splash stays visible for its full intended duration even when auth resolves
  // almost instantly (e.g. a logged-out user), instead of being unmounted early.
  const [splashDone, setSplashDone] = useState(false);
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(() =>
    ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    new URLSearchParams(window.location.search).get('previewLogin') === '1'
  );
  const isProfilePreview =
    ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    new URLSearchParams(window.location.search).get('previewProfile') === '1';
  const isAvatarPreview =
    ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    new URLSearchParams(window.location.search).get('previewAvatar') === '1';
  const [isGoogleLoginLoading, setIsGoogleLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isStorageFull, setIsStorageFull] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [currentView, setCurrentViewState] = useState<AppView>(readViewFromUrl);
  const viewHistoryRef = useRef<AppView[]>([currentView]);
  const [isRevisionNoticeDismissed, setIsRevisionNoticeDismissed] = useState(false);
  const setCurrentView = useCallback((view: AppView) => {
    const stack = viewHistoryRef.current;
    if (stack[stack.length - 1] === view) return;
    if (stack.length > 1 && stack[stack.length - 2] === view) {
      window.history.back();
      return;
    }

    setCurrentViewState(view);
    setIsRevisionNoticeDismissed(false);
    const url = new URL(window.location.href);
    url.searchParams.set('view', view);
    window.history.pushState({ ...window.history.state, appView: view }, '', `${url.pathname}${url.search}${url.hash}`);
    stack.push(view);
  }, []);

  useEffect(() => {
    const syncViewWithHistory = () => {
      const nextView = readViewFromUrl();
      const stack = viewHistoryRef.current;
      if (stack.length > 1 && stack[stack.length - 2] === nextView) stack.pop();
      else if (stack[stack.length - 1] !== nextView) stack.push(nextView);
      setIsRevisionNoticeDismissed(false);
      setCurrentViewState(nextView);
    };
    window.addEventListener('popstate', syncViewWithHistory);
    return () => window.removeEventListener('popstate', syncViewWithHistory);
  }, []);
  const [timerMode, setTimerMode] = useState<TimerMode>(TimerMode.POMODORO);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Ref de callback, e não useRef: o efeito abaixo precisa rodar no instante
  // em que a caixa de rolagem entra na página. Com useRef ele não rodava —
  // na primeira montagem a tela é a de abertura, a caixa não existe, o efeito
  // saía pelo `if (!area)` e nada o fazia tentar de novo. Resultado: o
  // ouvinte nunca era instalado e nenhuma posição era gravada.
  const [areaRolagem, setAreaRolagem] = useState<HTMLDivElement | null>(null);
  // useCallback com lista vazia: uma função nova a cada render faria o React
  // chamar a ref com null e com o nó de novo a cada vez, e o setState aí
  // seria um laço sem fim.
  const guardarAreaRolagem = useCallback((no: HTMLDivElement | null) => setAreaRolagem(no), []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!isMenuOpen) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMenuOpen]);

  const [isDarkMode, setIsDarkMode] = useState(() => localStorage.getItem('focus_dark_mode') === 'true');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
    localStorage.setItem('focus_dark_mode', String(isDarkMode));
  }, [isDarkMode]);

  // Audio Global State
  const [activeChannel, setActiveChannel] = useState<'RELAX' | 'MPB' | null>(null);
  const [isPlayingRain, setIsPlayingRain] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.5);

  const relaxAudioRef = useRef<HTMLAudioElement | null>(null);
  const mpbAudioRef = useRef<HTMLAudioElement | null>(null);
  const rainAudioRef = useRef<HTMLAudioElement | null>(null);

  // Global Timer State
  const [globalTimerActive, setGlobalTimerActive] = useState(false);
  const [timerTerminouEm, setTimerTerminouEm] = useState(0);
  const [minutosPomodoro, setMinutosPomodoro] = useState(() => readTimerMinutes(TimerMode.POMODORO, 25));
  const [globalTimerSeconds, setGlobalTimerSeconds] = useState(() => readTimerMinutes(TimerMode.POMODORO, 25) * 60);

  // Estes dois eram definidos aqui dentro, e por isso recriados a cada render — eram usados em
  // ~20 efeitos sem estarem nas dependências deles. Agora vêm de utils/persistencia.ts, onde a
  // detecção de disco cheio e o tratamento de modo privado ficam num lugar só.
  const safeJsonParse = lerJson;
  const avisarArmazenamentoCheio = useCallback(() => setIsStorageFull(true), []);
  const safeSetItem = useCallback(
    (chave: string, valor: string) => gravarTexto(chave, valor, avisarArmazenamentoCheio),
    [avisarArmazenamentoCheio],
  );

  // States
  const [flashcards, setFlashcards] = useState<Flashcard[]>(() => {
    const cards = safeJsonParse('focus_flashcards', []);
    // Migrate cards without folderId to 'default'
    return cards.map((c: any) => ({ ...c, folderId: c.folderId || 'default' }));
  });
  const [flashcardFolders, setFlashcardFolders] = useState<FlashcardFolder[]>(() => {
    return safeJsonParse('focus_flashcard_folders', [
      {
        id: 'default',
        name: 'Geral',
        color: '#3B82F6',
        createdAt: Date.now(),
      },
    ]);
  });
  const [folders, setFolders] = useState<QuizFolder[]>(() => {
    return safeJsonParse('focus_folders', []);
  });
  const [attempts, setAttempts] = useState<QuizAttempt[]>(() => {
    return safeJsonParse('focus_attempts', []);
  });

  const [activeNotebookInfo, setActiveNotebookInfo] = useState<{
    folderId: string;
    notebookId: string;
  } | null>(null);
  // A quiz needs the notebook held in memory. Reloading (or going forward) on ?view=QUIZ_PLAYER would show a blank page:
  // send the student to their notebooks instead.
  useEffect(() => {
    if (currentView !== 'QUIZ_PLAYER' || activeNotebookInfo) return;
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'MATERIALS');
    window.history.replaceState({ ...window.history.state, appView: 'MATERIALS' }, '', `${url.pathname}${url.search}${url.hash}`);
    viewHistoryRef.current[viewHistoryRef.current.length - 1] = 'MATERIALS';
    setCurrentViewState('MATERIALS');
  }, [currentView, activeNotebookInfo]);

  const [guidedLessonData, setGuidedLessonData] = useState<{
    subject: string;
    topic: string;
    initialLesson?: any;
  } | null>(null);
  // Kept in sessionStorage so reloading the Aula Viva page repeats the same request.
  const [livingLessonData, setLivingLessonData] = useState<{ subject: string; topic: string } | null>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('living_lesson_request') || 'null');
      return saved && typeof saved.subject === 'string' && typeof saved.topic === 'string' ? saved : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (livingLessonData) sessionStorage.setItem('living_lesson_request', JSON.stringify(livingLessonData));
      else sessionStorage.removeItem('living_lesson_request');
    } catch { /* storage unavailable: lesson still works, just not after reload */ }
  }, [livingLessonData]);
  // Sair da Aula Viva apaga o pedido. Sem isso ele ficava guardado para sempre: voltar à aba (ou abrir o
  // app de novo na mesma sessão) mandava a IA gerar a MESMA aula outra vez, sem formulário e sem jeito de
  // parar — a tela só dizia "montando sua Aula Viva". Era gasto de cota e um laço do qual não se saía.
  useEffect(() => {
    if (currentView !== 'LIVING_LESSON' && livingLessonData) setLivingLessonData(null);
  }, [currentView, livingLessonData]);
  const [activeSubjectId, setActiveSubjectId] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[]>(() => {
    return safeJsonParse('focus_activities', []);
  });
  const [history, setHistory] = useState<DailyHistory>(() => {
    return safeJsonParse('focus_history', {});
  });

  const [focusSettings, setFocusSettings] = useState<FocusSettings>(() => {
    return safeJsonParse('focus_settings', {
      waterReminder: true,
      waterInterval: 45,
      medicationReminder: false,
      medicationTime: '08:00',
      workTransition: true,
      workStartTime: '09:00',
      prepTime: 15,
    });
  });

  const [studyPlan, setStudyPlan] = useState<StudyPlan>(() => {
    // `schedule: []` estava faltando no padrão, e o `any` do antigo safeJsonParse escondia isso:
    // um aluno novo nascia com um plano fora do tipo, e só o efeito de migração mais abaixo
    // consertava, um render depois. Com o tipo de verdade, o tsc apontou na hora.
    return safeJsonParse<StudyPlan>('focus_studyplan', {
      subjects: [],
      dailyGoalMinutes: 120,
      sessions: [],
      schedule: [],
    });
  });

  const [stats, setStats] = useState<UserStats>(() => {
    return safeJsonParse('focus_stats', {
      name: 'Peixe Focado',
      avatarColor: '#facc15',
      level: 1,
      xp: 0,
      coins: 0,
      streak: 0,
      totalDaysStudied: 0,
      studyProfile: undefined,
      explanationStyle: 'Explique de forma técnica e exaustiva com mapeamento lógico passo a passo.',
    });
  });

  const [editalConfig, setEditalConfig] = useState<EditalConfig>(() => {
    return comAssuntosDoConteudo(safeJsonParse('focus_edital', {
      isActive: false,
      subjects: [],
      examDate: '',
      dailyHours: 4,
    }));
  });

  // Nota de 0 a 100 por tópico (services/notaTopico.ts): o que o aluno domina de cada assunto, medido pelo
  // desempenho real e corroído pelos dias sem estudar. É ela que decide quando o assunto volta para revisão.
  const [notasTopicos, setNotasTopicos] = useState<NotaTopico[]>(() => safeJsonParse('focus_notas_topicos', []));

  /** Guarda o resultado de uma atividade no tópico dela. É o único caminho para a nota mudar. */
  const registrarDesempenho = useCallback((evento: EventoDesempenho) => {
    setNotasTopicos((prev) => {
      const id = chaveTopico(evento.materia, evento.assunto);
      const atual = prev.find((t) => t.id === id);
      const atualizado = registrarNota(atual, evento);
      return atual ? prev.map((t) => (t.id === id ? atualizado : t)) : [...prev, atualizado];
    });
  }, []);

  const [smartSystem, setSmartSystem] = useState<SmartRevisionSystem>(() => {
    return safeJsonParse('focus_smart_system', { queue: [], vault: [] });
  });

  const [socialState, setSocialState] = useState<SocialState>(() => {
    return safeJsonParse('focus_social_state', {
      myFriends: [],
      pendingRequests: [],
      chats: {},
      myId: Math.random().toString(36).substr(2, 6).toUpperCase(),
    });
  });

  const [studyCycle, setStudyCycle] = useState<StudyCycle | null>(() => {
    return safeJsonParse('focus_studycycle', null);
  });

  const [notes, setNotes] = useState<HandwrittenNote[]>(() => {
    return safeJsonParse('focus_notes', []);
  });

  const [noteFolders, setNoteFolders] = useState<NoteFolder[]>(() => {
    return safeJsonParse('focus_note_folders', []);
  });

  const [isAIEnabled, setIsAIEnabled] = useState<boolean>(() => {
    return safeJsonParse('focus_ai_enabled', true);
  });

  // Modo edital: as ferramentas do dia a dia (Aula Direta, TDHQuestões, Flashcards, Cronômetro) oferecem as
  // matérias e os assuntos do edital em vez de pedir o tema digitado.
  //
  // Já foi uma chave de navegação: nascia desligada, só ligava ao entrar por um card da aba Edital do Hub, e
  // todo "voltar" desligava. Quem cadastrava o edital e abria a mesma tela pela barra de cima encontrava a
  // caixa em branco, sem nada na tela explicando a diferença — e recarregar a página desfazia tudo.
  //
  // Agora: vale em qualquer caminho, acompanha o edital estar ativo e fica guardada, porque é uma escolha do
  // aluno ("quero estudar pelo meu edital"), não um efeito de por onde ele passou.
  const [strategicMode, setStrategicMode] = useState<boolean>(() => {
    const guardado = safeJsonParse('focus_modo_edital', null);
    const edital = safeJsonParse('focus_edital', { isActive: false });
    return typeof guardado === 'boolean' ? guardado && edital.isActive : !!edital.isActive;
  });
  // Os ajustes do aluno. Saneados na leitura: um valor estragado no disco não
  // pode deixar a aula ilegível nem quebrar a tela onde ele iria consertar.
  const [ajustes, setAjustes] = useState<Ajustes>(() => sanear(safeJsonParse('focus_ajustes', null)));
  const mudarAjustes = useCallback((mudanca: Partial<Ajustes>) => {
    setAjustes((anterior) => {
      const proximo = sanear({ ...anterior, ...mudanca });
      // O modo escuro e a IA já tinham dono antes desta tela existir; os ajustes
      // mandam neles em vez de criar um segundo lugar que discorda do primeiro.
      if (proximo.modoEscuro !== anterior.modoEscuro) setIsDarkMode(proximo.modoEscuro);
      if (proximo.iaLigada !== anterior.iaLigada) setIsAIEnabled(proximo.iaLigada);
      if (proximo.modoEdital !== anterior.modoEdital) setStrategicMode(proximo.modoEdital);
      return proximo;
    });
  }, []);
  useEffect(() => { aplicarNaPagina(ajustes); }, [ajustes]);

  const [prefillAI, setPrefillAI] = useState<{
    topic: string;
    autoStart: boolean;
  } | null>(null);
  const [prefillQuiz, setPrefillQuiz] = useState<string | null>(null);

  // O dia de hoje mora no estado, e não só numa chamada a `new Date()` dentro do render.
  //
  // Por quê: lido no render, o dia só é relido quando algo JÁ causou um render novo. Com o app parado na
  // tela — ou voltando do segundo plano no dia seguinte, que é o caso do APK, que suspende em vez de
  // recarregar — os contadores ficavam no dia em que a tela foi montada até o aluno mexer em alguma coisa.
  // Aqui a virada do dia em si provoca o render.
  const [hoje, setHoje] = useState(() => toLocalDateKey());
  useEffect(() => {
    const conferirDia = () => setHoje((atual) => {
      const agora = toLocalDateKey();
      return agora === atual ? atual : agora; // mesma string: não re-renderiza
    });
    // Um minuto é fino o bastante para a meia-noite e grosso o bastante para não pesar.
    const relogio = window.setInterval(conferirDia, 60_000);
    document.addEventListener('visibilitychange', conferirDia);
    window.addEventListener('focus', conferirDia);
    return () => {
      window.clearInterval(relogio);
      document.removeEventListener('visibilitychange', conferirDia);
      window.removeEventListener('focus', conferirDia);
    };
  }, []);

  // Ritmo (dias seguidos) e dias estudados: saem do histórico, que já é gravado por dia. Antes nasciam
  // em 0 e nada escrevia neles — "RITMO: 0" para sempre e a patente do peixe travada.
  useEffect(() => {
    const ritmo = calcularRitmo(history, hoje);
    setStats((prev) => {
      if (prev.streak === ritmo.streak && prev.totalDaysStudied === ritmo.totalDaysStudied && prev.lastStudyDate === ritmo.lastStudyDate) {
        return prev; // nada mudou: não mexe no estado
      }
      return { ...prev, streak: ritmo.streak, totalDaysStudied: ritmo.totalDaysStudied, lastStudyDate: ritmo.lastStudyDate };
    });
  }, [history, hoje]);

  const getPendingRevisionsCount = () =>
    smartSystem.queue.filter((item) => item.status === 'PENDING' && item.scheduledDate <= hoje).length;

  // Tamanho da fonte (Perfil): escala o texto em rem e as classes text-[Npx] (ver index.css).
  // Limite de 1.3: acima disso o cabeçalho, o seletor de estudo e a gaveta quebravam no celular.
  const fontScale = Math.min(stats.fontSizeMultiplier || 1, 1.3);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--font-scale', String(fontScale));
    root.style.fontSize = fontScale === 1 ? '' : `${16 * fontScale}px`;
    return () => { root.style.fontSize = ''; root.style.removeProperty('--font-scale'); };
  }, [fontScale]);

  // Categoria do painel (Edital, Organizacao, Relaxe, Motivacao): mora aqui porque quem
  // troca e a barra unica do topo. 'ESTUDO' saiu da barra — era a grade de atalhos repetidos.
  const [hubCategory, setHubCategory] = useState<HubCategory>('EDITAL');
  const pendingRevisionCount = getPendingRevisionsCount();
  const showRevisionNotice = STUDY_VIEWS.includes(currentView) && pendingRevisionCount > 0 && !isRevisionNoticeDismissed;

  // States for Sidebar Navigation
  const [tdhQuestionSession, setTDHQuestionSession] = useState(false);
  const isQuestionSession = currentView === 'QUIZ_PLAYER' || (currentView === 'TDH_QUESTOES' && tdhQuestionSession);
  // Telas de ler e escrever (Aula Viva, Vade Mecum, cadernos): cabeçalho
  // compacto e o companheiro mais alto, longe do texto.
  const isFocusLesson = currentView === 'LIVING_LESSON' || currentView === 'VADE_MECUM' || currentView === 'DIGITAL_NOTEBOOK' || currentView === 'NOTES';
  const [materialsSelectedFolderId, setMaterialsSelectedFolderId] = useState<string | null>(null);
  const [materialsSelectedNotebookId, setMaterialsSelectedNotebookId] = useState<string | null>(null);
  const [flashcardsSelectedFolderId, setFlashcardsSelectedFolderId] = useState<string | null>(null);
  const [flashcardsViewMode, setFlashcardsViewMode] = useState<'FOLDERS' | 'FOLDER_DETAIL' | 'REVIEW'>('FOLDERS');
  // Ao trocar de tela ou de subtela (pasta/deck aberto): tela nunca vista abre
  // no topo, tela já visitada volta para onde estava. Antes zerava sempre, o
  // que consertava a ida e estragava a volta — abrir uma pasta do meio de uma
  // lista longa e voltar devolvia o aluno ao topo.
  const memoriaDeRolagem = useRef(criarMemoriaDeRolagem());
  const chaveDeRolagem = [currentView, flashcardsViewMode, flashcardsSelectedFolderId, materialsSelectedFolderId, materialsSelectedNotebookId].join('|');
  // Restaurar e gravar moram no mesmo efeito, com a mesma dependência, por
  // dois motivos. O ouvinte de rolagem num efeito de montagem só não servia:
  // na primeira montagem a tela é a de abertura e a caixa de rolagem ainda
  // não existe, então ele nunca era instalado e nada era gravado. E manter os
  // dois juntos garante a ordem — a chave muda antes de o ouvinte novo
  // entrar, então o evento de rolagem que o navegador dispara ao aparar o
  // scroll conta para a tela nova em vez de apagar a posição da antiga.
  useLayoutEffect(() => {
    const area = areaRolagem;
    if (!area) return;
    const alvo = memoriaDeRolagem.current.mudarPara(chaveDeRolagem);
    area.scrollTop = alvo;
    const aoRolar = () => memoriaDeRolagem.current.guardar(area.scrollTop);
    area.addEventListener('scroll', aoRolar, { passive: true });

    // Restaurar a posição é uma coisa que tem de ser insistida, não feita uma
    // vez. Entre o efeito e o conteúdo final a altura da área passa por
    // valores intermediários — componente carregado sob demanda, lista longa,
    // markdown, imagem sem tamanho — e o navegador apara o scrollTop para o
    // que cabe no que existe naquele instante.
    //
    // Duas tentativas anteriores falharam, as duas medidas numa tela de 520px:
    // uma única repetição no quadro seguinte (um quadro não basta), e instalar
    // a repetição só quando a primeira escrita não colava (ela cola, porque o
    // conteúdo da tela anterior ainda está no lugar; o aparo vem depois).
    //
    // Então: insiste até o prazo, escrevendo só quando a área já comporta o
    // alvo — e sai na hora se o aluno rolar, para não brigar com ele.
    let desistir = () => {};
    if (alvo > 0) {
      const prazo = Date.now() + 1200;
      const tentar = () => {
        if (area.scrollTop < alvo && area.scrollHeight - area.clientHeight >= alvo) area.scrollTop = alvo;
        if (Date.now() > prazo) desistir();
      };
      const observador = typeof ResizeObserver === 'function' ? new ResizeObserver(tentar) : null;
      const main = area.querySelector('main');
      if (main && observador) observador.observe(main);
      const relogio = window.setInterval(tentar, 50);
      const sair = () => desistir();
      area.addEventListener('wheel', sair, { passive: true });
      area.addEventListener('touchstart', sair, { passive: true });
      desistir = () => {
        observador?.disconnect();
        window.clearInterval(relogio);
        area.removeEventListener('wheel', sair);
        area.removeEventListener('touchstart', sair);
      };
    }
    return () => { area.removeEventListener('scroll', aoRolar); desistir(); };
  }, [areaRolagem, chaveDeRolagem]);

  // The opening screen waits for a chain of Firestore reads. When Firestore does not answer (503, billing, offline) that chain never
  // ends and the app stayed on the splash forever: let go after 8 s. isSyncing stays true meanwhile, so nothing is written back to the cloud.
  useEffect(() => {
    if (!isInitializing) return undefined;
    const timer = setTimeout(() => setIsInitializing(false), 8000);
    return () => clearTimeout(timer);
  }, [isInitializing]);

  // Authentication and Data Loading
  useEffect(() => {
    // Quem nunca entrou neste navegador não precisa do SDK do Firebase: o app abre sem baixá-lo
    // e o carrega só quando o aluno tocar em "entrar". O sinalizador é uma dica de desempenho,
    // não uma decisão de autenticação — quem diz se há sessão continua sendo o Firebase.
    if (!jaEntrouAlgumaVez()) {
      setIsAdmin(false);
      setIsInitializing(false);
      return undefined;
    }

    let cancelado = false;
    let desinscrever: () => void = () => {};

    const ouvirAutenticacao = async () => {
      const fb = await carregarFirebase();
      if (cancelado) return;
      desinscrever = fb.onAuthStateChanged(fb.auth, async (firebaseUser) => {
      // Mantém exato o `temSessaoAgora()` que o services/geminiService.ts consulta de forma
      // síncrona para decidir se pode usar o proxy de IA que exige conta.
      marcarSessao(!!firebaseUser);
      setUser(firebaseUser);
      if (firebaseUser) {
        // Independent of the rest of this sync — a failed/denied admin check
        // shouldn't block the user's own data from loading.
        import('./services/questionBankService')
          .then(({ checkIsAdmin }) => checkIsAdmin(firebaseUser.uid))
          .then(setIsAdmin)
          .catch(() => setIsAdmin(false));
        setIsSyncing(true);
        try {
          // Sync Stats
          const { doc, getDoc, collection, getDocs } = await import('firebase/firestore');
          const userRef = doc(fb.db, 'users', firebaseUser.uid);
          const statsDoc = await getDoc(userRef);
          if (statsDoc.exists()) {
            setStats(statsDoc.data() as UserStats);
          }
          // First-time login (no doc yet): intentionally don't write `stats` here —
          // this effect's closure only ever sees the value from first render, so it
          // would overwrite Firestore with stale pre-session data (e.g. XP earned
          // before the user logged in). The stats-sync effect below (keyed on
          // [stats, user, isInitializing, isSyncing]) fires right after isInitializing
          // flips to false and writes the current, up-to-date stats instead.

          // Sync Edital
          const editalRef = doc(fb.db, 'users', firebaseUser.uid, 'configs', 'edital');
          const editalDoc = await getDoc(editalRef);
          if (editalDoc.exists()) setEditalConfig(comAssuntosDoConteudo(editalDoc.data() as EditalConfig));

          // Sync Quiz Folders
          const foldersRef = collection(fb.db, 'users', firebaseUser.uid, 'quizFolders');
          const foldersSnap = await getDocs(foldersRef);
          if (!foldersSnap.empty) {
            const cloudFolders: QuizFolder[] = [];
            for (const fDoc of foldersSnap.docs) {
              const fData = fDoc.data() as any;
              // Get notebooks
              const notebooksSnap = await getDocs(collection(fb.db, 'users', firebaseUser.uid, 'quizFolders', fDoc.id, 'notebooks'));
              const notebooks = notebooksSnap.docs.map((n) => n.data() as Notebook);
              cloudFolders.push({ ...fData, id: fDoc.id, notebooks });
            }
            // Merge instead of overwrite: cloud is the source of truth for folders
            // that exist there, but any folder that only exists locally (created
            // offline/unsynced before this login) must survive, not be discarded.
            setFolders((prevFolders) => {
              const cloudIds = new Set(cloudFolders.map((f) => f.id));
              const localOnly = prevFolders.filter((f) => !cloudIds.has(f.id));
              return [...cloudFolders, ...localOnly];
            });
          }

          // Sync Flashcards
          const cardsRef = collection(fb.db, 'users', firebaseUser.uid, 'flashcards');
          const cardsSnap = await getDocs(cardsRef);
          if (!cardsSnap.empty) {
            const cloudCards = cardsSnap.docs.map((d) => ({ ...d.data(), id: d.id }) as Flashcard);
            // Same merge rationale as folders above: keep local-only unsynced cards.
            setFlashcards((prevCards) => {
              const cloudIds = new Set(cloudCards.map((c) => c.id));
              const localOnly = prevCards.filter((c) => !cloudIds.has(c.id));
              return [...cloudCards, ...localOnly];
            });
          }
        } catch (error) {
          try {
            fb.handleFirestoreError(error, OperationType.GET, 'users/initialSync');
          } catch (e) {
            console.error('Initial Sync Error (Logged & Caught):', e);
          }
        } finally {
          setIsSyncing(false);
          setIsInitializing(false);
        }
      } else {
        setIsAdmin(false);
        setIsInitializing(false);
      }
      });
    };

    ouvirAutenticacao().catch((erro) => {
      // Firebase não carregou (rede caiu, bloqueador): o app segue funcionando sem nuvem, que é
      // como ele já funciona para quem nunca entrou. Travar na abertura seria pior.
      console.error('Não foi possível carregar o Firebase:', erro);
      setIsInitializing(false);
    });

    return () => {
      cancelado = true;
      desinscrever();
    };
  }, []);

  const handleLogin = () => {
    setLoginError(null);
    setIsLoginModalOpen(true);
  };

  const handleGoogleLogin = async () => {
    setIsGoogleLoginLoading(true);
    setLoginError(null);
    try {
      console.log('🔐 Tentando login com popup...');
      // Primeiro login deste navegador: é aqui que o SDK é baixado, a pedido do aluno.
      const fb = await carregarFirebase();
      await fb.signInWithPopup(fb.auth, fb.googleProvider);
      // Registra que este navegador já entrou, para a próxima abertura restaurar a sessão.
      lembrarQueEntrou();
      console.log('✅ Login OK!');
      setIsLoginModalOpen(false);
    } catch (error: any) {
      console.error('❌ Erro no login:', error?.code, error?.message);
      // Popups get silently blocked by a lot of mobile/privacy-focused browsers
      // (Brave, Safari, in-app webviews). Fall back to a full-page redirect,
      // which onAuthStateChanged picks up automatically when the user returns.
      if (['auth/popup-blocked', 'auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/operation-not-supported-in-this-environment'].includes(error?.code)) {
        try {
          const fb = await carregarFirebase();
          // O redirecionamento sai desta página, então o sinalizador precisa ser gravado ANTES:
          // quando o aluno voltar, é ele que faz o app carregar o SDK e ver a sessão nova.
          lembrarQueEntrou();
          await fb.signInWithRedirect(fb.auth, fb.googleProvider);
          return;
        } catch (redirectError) {
          // O sinalizador foi gravado antes de sair da página; se nem saímos, ele mentiria e
          // faria a próxima abertura baixar o SDK para nada.
          esquecerQueEntrou();
          console.error('Login failed (redirect)', redirectError);
          setLoginError('Não foi possível abrir o login agora. Tente novamente ou continue sem entrar.');
        }
      } else {
        console.error('Login failed', error);
        setLoginError(error?.code === 'auth/unauthorized-domain'
          ? `Este endereço (${window.location.hostname}) não está autorizado no Firebase Authentication. Adicione-o em Authentication → Settings → Authorized domains para entrar por este preview.`
          : error?.code === 'auth/network-request-failed'
            ? 'Verifique sua conexão e tente entrar novamente.'
            : 'Não foi possível entrar agora. Tente novamente em alguns instantes.');
      }
    } finally {
      setIsGoogleLoginLoading(false);
    }
  };

  useEffect(() => {
    if (user) setIsLoginModalOpen(false);
  }, [user]);

  const handleLogout = () => {
    // Sem o sinalizador, a próxima abertura não baixa o SDK — que é exatamente o certo para
    // quem acabou de sair.
    esquecerQueEntrou();
    carregarFirebase()
      .then((fb) => fb.auth.signOut())
      .then(() => setIsLoginModalOpen(true))
      .catch((e) => console.error('Logout failed', e));
  };

  // Helper to save sub-items to Firestore
  const saveToFirestore = async (path: string, data: any) => {
    if (!user) return;
    const fb = await carregarFirebase();
    const { doc, setDoc } = await import('firebase/firestore');
    try {
      await setDoc(doc(fb.db, 'users', user.uid, ...path.split('/')), cleanData(data));
    } catch (e) {
      fb.handleFirestoreError(e, OperationType.WRITE, path);
    }
  };
  useEffect(() => {
    // Migration for subjects without heat
    if (editalConfig.isActive && editalConfig.subjects.some((s) => s.heat === undefined)) {
      setEditalConfig((prev) => ({
        ...prev,
        subjects: prev.subjects.map((s) => ({ ...s, heat: s.heat ?? 50 })),
      }));
    }
    if (user && !isInitializing && !isSyncing) {
      saveToFirestore('configs/edital', editalConfig).catch((e) => {
        // Log is already done by handleFirestoreError inside saveToFirestore
        console.error('Background sync error (Edital):', e);
        setCloudSyncError('Não foi possível sincronizar seu edital com a nuvem. Suas alterações ficam salvas neste navegador, mas verifique sua conexão.');
      });
    }
  }, [editalConfig, user, isInitializing, isSyncing]);

  // Ligar o edital já deixa as ferramentas apontadas para ele — era esse o sentido de terminar o cadastro.
  // Desligar faz o contrário: sem edital ativo não há matéria nenhuma para oferecer.
  const editalAtivoRef = useRef(editalConfig.isActive);
  useEffect(() => {
    if (editalConfig.isActive !== editalAtivoRef.current) {
      editalAtivoRef.current = editalConfig.isActive;
      setStrategicMode(editalConfig.isActive);
    }
  }, [editalConfig.isActive]);

  // Assinatura do que cada documento tem na nuvem, para gravar só o que mudou de verdade.
  // Lido uma vez por conta, no primeiro envio: antes a coleção inteira era relida e
  // reescrita a cada tecla. Ver utils/cloudSync.ts.
  const naNuvemCartoes = useRef<{ uid: string; mapa: Map<string, string> } | null>(null);
  const naNuvemPastas = useRef<{ uid: string; mapa: Map<string, string> } | null>(null);

  const sincronizarCartoes = useMemo(() => criarSincronizador<{ uid: string; cartoes: Flashcard[] }>(
    async ({ uid, cartoes }) => {
      // Só chega aqui com alguém logado, então o SDK já está carregado (ou carrega agora).
      const fb = await carregarFirebase();
      const fs = await ferramentasDoFirestore();
      const { collection, getDocs } = await import('firebase/firestore');
      let guardado = naNuvemCartoes.current;
      if (!guardado || guardado.uid !== uid) {
        const existentes = await getDocs(collection(fb.db, 'users', uid, 'flashcards'));
        const mapa = new Map<string, string>();
        for (const documento of existentes.docs) mapa.set(chaveDe(['flashcards', documento.id]), assinar(documento.data()));
        guardado = { uid, mapa };
        naNuvemCartoes.current = guardado;
      }
      // Confere os limites das regras ANTES de enviar: um cartão fora do formato fazia o lote
      // inteiro ser negado, e o aviso culpava a conexão. Ver utils/limitesNuvem.ts.
      const recusados: Array<{ nome: string; motivo: string }> = [];
      const intocaveis = new Set<string>();
      const desejados: DocDesejado[] = [];
      for (const cartao of cartoes) {
        const motivo = motivoDeRecusaDoCartao(cartao);
        if (motivo) {
          recusados.push({ nome: (cartao.question || cartao.topic || cartao.id || 'sem título').replace(/<[^>]*>/g, '').slice(0, 60), motivo });
          // Fica de fora do envio, mas sem virar exclusão: se já estava na nuvem, continua lá.
          intocaveis.add(chaveDe(['flashcards', String(cartao.id)]));
          continue;
        }
        desejados.push({ caminho: ['flashcards', cartao.id], dados: cleanData(cartao) });
      }
      await aplicar(fs, fb.db, uid, planejar(guardado.mapa, desejados, intocaveis), guardado.mapa);
      setCloudSyncError(recusados.length ? avisoDoQueFicouDeFora('cartão', recusados) : null);
    },
    (erro) => {
      // O módulo já está carregado neste ponto (a falha veio de uma gravação), então o import
      // dinâmico resolve na hora, sem rede.
      void carregarFirebase().then((fb) => {
        try {
          fb.handleFirestoreError(erro, OperationType.WRITE, 'users/flashcards');
        } catch (relancado) {
          console.error('Background sync error (Flashcards):', relancado);
        }
      }).catch(() => console.error('Background sync error (Flashcards):', erro));
      setCloudSyncError('Não foi possível sincronizar seus flashcards com a nuvem. Suas alterações ficam salvas neste navegador, mas verifique sua conexão.');
    },
  ), []);

  useEffect(() => {
    if (user && !isInitializing && !isSyncing) sincronizarCartoes.enfileirar({ uid: user.uid, cartoes: flashcards });
  }, [flashcards, user, isInitializing, isSyncing, sincronizarCartoes]);


  const sincronizarPastas = useMemo(() => criarSincronizador<{ uid: string; pastas: QuizFolder[] }>(
    async ({ uid, pastas }) => {
      const fb = await carregarFirebase();
      const fs = await ferramentasDoFirestore();
      const { collection, getDocs } = await import('firebase/firestore');
      let guardado = naNuvemPastas.current;
      if (!guardado || guardado.uid !== uid) {
        // Uma leitura por pasta, mas só na primeira vez da sessão — antes era a cada tecla.
        const mapa = new Map<string, string>();
        const pastasRemotas = await getDocs(collection(fb.db, 'users', uid, 'quizFolders'));
        for (const pastaDoc of pastasRemotas.docs) {
          mapa.set(chaveDe(['quizFolders', pastaDoc.id]), assinar(pastaDoc.data()));
          const cadernos = await getDocs(collection(fb.db, 'users', uid, 'quizFolders', pastaDoc.id, 'notebooks'));
          for (const cadernoDoc of cadernos.docs) {
            mapa.set(chaveDe(['quizFolders', pastaDoc.id, 'notebooks', cadernoDoc.id]), assinar(cadernoDoc.data()));
          }
        }
        guardado = { uid, mapa };
        naNuvemPastas.current = guardado;
      }
      // Apagar uma pasta aqui já apaga os cadernos dela: toda chave abaixo dela sai do
      // conjunto do que continua vivo, então entra no plano como exclusão.
      const recusados: Array<{ nome: string; motivo: string }> = [];
      const intocaveis = new Set<string>();
      const desejados: DocDesejado[] = [];
      for (const pasta of pastas) {
        const { notebooks, ...meta } = pasta;
        desejados.push({ caminho: ['quizFolders', pasta.id], dados: cleanData(meta) });
        for (const caderno of notebooks || []) {
          // Um caderno acima de 500 questões é recusado pelas regras e levava o lote junto.
          const motivo = motivoDeRecusaDoCaderno(caderno);
          if (motivo) {
            recusados.push({ nome: String(caderno.name || caderno.id || 'sem nome').slice(0, 60), motivo });
            intocaveis.add(chaveDe(['quizFolders', pasta.id, 'notebooks', String(caderno.id)]));
            continue;
          }
          desejados.push({ caminho: ['quizFolders', pasta.id, 'notebooks', caderno.id], dados: cleanData(caderno) });
        }
      }
      await aplicar(fs, fb.db, uid, planejar(guardado.mapa, desejados, intocaveis), guardado.mapa);
      setCloudSyncError(recusados.length ? avisoDoQueFicouDeFora('caderno', recusados) : null);
    },
    (erro) => {
      void carregarFirebase().then((fb) => {
        try {
          fb.handleFirestoreError(erro, OperationType.WRITE, 'users/quizFolders');
        } catch (relancado) {
          console.error('Background sync error (QuizFolders):', relancado);
        }
      }).catch(() => console.error('Background sync error (QuizFolders):', erro));
      setCloudSyncError('Não foi possível sincronizar suas pastas de quiz com a nuvem. Suas alterações ficam salvas neste navegador, mas verifique sua conexão.');
    },
  ), []);

  useEffect(() => {
    if (user && !isInitializing && !isSyncing) sincronizarPastas.enfileirar({ uid: user.uid, pastas: folders });
  }, [folders, user, isInitializing, isSyncing, sincronizarPastas]);

  useEffect(() => {
    // Saiu da conta: o que estava na fila era da conta anterior, e as assinaturas guardadas
    // eram do que ela tinha na nuvem. Quem entrar depois começa lendo o próprio estado.
    if (!user) {
      sincronizarCartoes.descartar();
      sincronizarPastas.descartar();
      naNuvemCartoes.current = null;
      naNuvemPastas.current = null;
    }
    return () => {
      sincronizarCartoes.descartar();
      sincronizarPastas.descartar();
    };
  }, [user, sincronizarCartoes, sincronizarPastas]);





  useEffect(() => {
    // Migration for studyPlan schedule
    if (studyPlan && !studyPlan.schedule) {
      setStudyPlan((prev) => ({ ...prev, schedule: [] }));
    }
  }, [studyPlan]);

  useEffect(() => {
    if (user && !isInitializing && !isSyncing) {
      // `merge` é obrigatório aqui: sem ele este setDoc sobrescreve o documento inteiro e
      // apaga o `friendCode` que services/socialService.ts guarda no mesmo lugar. Como este
      // efeito roda a cada XP/moeda/nível, o código de amigo do aluno sumia quase na hora, o
      // app gerava outro, e o antigo ficava órfão para sempre em `userDirectory` (que tem
      // update/delete negados nas regras).
      void (async () => {
        const fb = await carregarFirebase();
        const { doc, setDoc } = await import('firebase/firestore');
        try {
          await setDoc(doc(fb.db, 'users', user.uid), cleanData(stats), { merge: true });
        } catch (e) {
          try {
            fb.handleFirestoreError(e, OperationType.WRITE, 'users/profile');
          } catch (err) {
            console.error('Background sync error (Profile):', err);
            setCloudSyncError('Não foi possível sincronizar seu progresso (XP/moedas) com a nuvem. Verifique sua conexão.');
          }
        }
      })();
    }
  }, [stats, user, isInitializing, isSyncing]);



  useEffect(() => {
    if (!user) return;
    void import('./services/socialService')
      .then(({ syncPublicProfile }) => syncPublicProfile(user.uid, {
        name: stats.name,
        avatarColor: stats.avatarColor,
        characterId: stats.characterId,
        level: stats.level,
        xp: stats.xp,
        status: globalTimerActive ? 'STUDYING' : 'ONLINE',
      }))
      .catch(() => {});
  }, [user, stats.name, stats.avatarColor, stats.characterId, stats.level, stats.xp, globalTimerActive]);





  // ---------------------------------------------------------------------------
  // Tudo o que fica guardado neste navegador, num lugar só.
  //
  // Eram 18 `useEffect` quase idênticos, um por chave, cada um reserializando o seu pedaço.
  // Aqui o App.tsx só declara O QUE guardar; utils/persistencia.ts decide quando gravar (só o
  // que mudou de referência) e o que fazer quando o navegador recusa.
  //
  // Para passar a guardar algo novo, basta uma linha nesta lista — e, mais importante, não dá
  // mais para ESQUECER de guardar: antes era preciso lembrar de escrever o efeito inteiro.
  // ---------------------------------------------------------------------------
  usePersistencia({
    focus_flashcards: flashcards,
    focus_flashcard_folders: flashcardFolders,
    focus_folders: folders,
    focus_attempts: attempts,
    focus_activities: activities,
    focus_history: history,
    focus_settings: focusSettings,
    focus_studyplan: studyPlan,
    focus_stats: stats,
    focus_smart_system: smartSystem,
    focus_social_state: socialState,
    focus_studycycle: studyCycle,
    focus_notes: notes,
    focus_note_folders: noteFolders,
    focus_ai_enabled: isAIEnabled,
    focus_edital: editalConfig,
    focus_modo_edital: strategicMode,
    focus_notas_topicos: notasTopicos,
    focus_ajustes: ajustes,
  }, avisarArmazenamentoCheio);

  // Due flashcards count
  const dueFlashcardsCount = useMemo(() => {
    const now = Date.now();
    return flashcards.filter((f) => !f.nextReview || f.nextReview <= now).length;
  }, [flashcards]);

  // Audio Effects
  useEffect(() => {
    if (relaxAudioRef.current) relaxAudioRef.current.pause();
    if (mpbAudioRef.current) mpbAudioRef.current.pause();

    const faixa = activeChannel === 'RELAX' ? relaxAudioRef.current : activeChannel === 'MPB' ? mpbAudioRef.current : null;
    if (!faixa) return;
    // Quando a música é pedida pelo mascote, ela só começa depois de ele ir buscar
    // o fone — segundos depois do clique. Safari pode recusar um play() tão longe
    // do toque, então, se recusar, tentamos de novo no primeiro toque seguinte.
    let destravar: (() => void) | null = null;
    faixa.play().catch(() => {
      destravar = () => { faixa.play().catch(() => {}); };
      window.addEventListener('pointerdown', destravar, { once: true });
    });
    return () => { if (destravar) window.removeEventListener('pointerdown', destravar); };
  }, [activeChannel]);

  useEffect(() => {
    if (rainAudioRef.current) {
      if (isPlayingRain) rainAudioRef.current.play().catch(() => {});
      else rainAudioRef.current.pause();
    }
  }, [isPlayingRain]);

  // Também quando alguma faixa entra no ar, e não só quando o volume muda: na
  // primeira montagem os <audio> ainda não existem (a tela de abertura está no
  // lugar deles), então o efeito não achava nada e a primeira faixa a tocar
  // saía a 100% enquanto o controle mostrava 50%.
  useEffect(() => {
    if (relaxAudioRef.current) relaxAudioRef.current.volume = audioVolume;
    if (mpbAudioRef.current) mpbAudioRef.current.volume = audioVolume;
    if (rainAudioRef.current) rainAudioRef.current.volume = audioVolume * 0.6;
  }, [audioVolume, activeChannel, isPlayingRain]);

  // Relógio global. Trabalha por PRAZO (o instante em que a sessão acaba), não por contagem
  // regressiva, e mede o estudo pelo relógio de parede.
  //
  // Antes este efeito tinha `globalTimerSeconds` nas dependências: o setInterval era destruído
  // e recriado a CADA TIQUE, perdendo a fração de segundo já decorrida, então o ciclo atrasava
  // de forma acumulativa. Pior, a contagem era por decremento: quando o navegador estrangula a
  // aba em segundo plano (um disparo por minuto, ou nenhum), o cronômetro praticamente
  // congelava — o aluno voltava e ainda faltavam 18 minutos de um ciclo que já tinha acabado.
  //
  // `estudadoMs` é o tempo que o relógio passou de fato rodando, somado entre as pausas. É ele
  // que vai para o histórico: antes ia `25` fixo, então quem estudava em blocos de 50 minutos
  // tinha metade registrada, e isso corrompia o RITMO e os gráficos, que leem o histórico.
  const terminaEmRef = useRef(0);
  const estudadoMsRef = useRef(0);
  const ligadoDesdeRef = useRef(0);
  /** Duração do bloco marcado: ninguém completa mais do que isso. Ver utils/relogio.ts. */
  const tetoDaSessaoMsRef = useRef(Infinity);
  // O registro é chamado lá na frente, quando o ciclo acaba. Sem esta referência ele usaria a
  // versão presa ao render em que o relógio começou, e uma troca de matéria no meio da sessão
  // sairia com o nome da matéria antiga.
  const registrarEstudoRef = useRef<(minutos: number) => void>(() => {});

  useEffect(() => {
    if (!globalTimerActive) {
      // Parou na mão: guarda o que já rodou, para a soma continuar de onde parou.
      if (ligadoDesdeRef.current) {
        estudadoMsRef.current += Date.now() - ligadoDesdeRef.current;
        ligadoDesdeRef.current = 0;
      }
      return undefined;
    }
    if (globalTimerSeconds <= 0) {
      setGlobalTimerActive(false);
      return undefined;
    }

    terminaEmRef.current = Date.now() + globalTimerSeconds * 1000;
    ligadoDesdeRef.current = Date.now();
    // O que já rodou mais o que falta = o bloco inteiro, inclusive quando isto é um "continuar".
    tetoDaSessaoMsRef.current = estudadoMsRef.current + globalTimerSeconds * 1000;

    const terminou = () => {
      const minutos = minutosEstudados(estudadoMsRef.current, ligadoDesdeRef.current, Date.now(), tetoDaSessaoMsRef.current);
      estudadoMsRef.current = 0;
      ligadoDesdeRef.current = 0;
      tetoDaSessaoMsRef.current = Infinity;
      setGlobalTimerActive(false);
      // Avisa o mascote para tocar o alarme. Acabar o tempo e parar na mão são
      // coisas diferentes, e as duas zeram globalTimerActive: sem esta marca
      // ele guardaria o relógio em silêncio nos dois casos.
      setTimerTerminouEm(Date.now());
      registrarEstudoRef.current(minutos);
    };

    const conferir = () => {
      const restam = restamSegundos(terminaEmRef.current, Date.now());
      setGlobalTimerSeconds(restam);
      if (restam === 0) terminou();
    };

    const relogio = window.setInterval(conferir, 1000);
    // Voltar para a aba recalcula na hora, em vez de esperar o próximo disparo: é o que faz o
    // cronômetro pegar o tempo que passou enquanto a aba estava em segundo plano.
    document.addEventListener('visibilitychange', conferir);
    window.addEventListener('focus', conferir);
    return () => {
      window.clearInterval(relogio);
      document.removeEventListener('visibilitychange', conferir);
      window.removeEventListener('focus', conferir);
    };
  }, [globalTimerActive]);

  const addXP = (amount: number) => {
    setStats((prev) => {
      const newXP = prev.xp + amount;
      const newLevel = Math.floor(newXP / 1000) + 1;
      return { ...prev, xp: newXP, level: newLevel };
    });
  };

  // Monitor for level up to post notification
  useEffect(() => {
    const lastLevel = safeJsonParse('focus_last_notified_level', 1);
    if (stats.level > lastLevel) {
      // Post notification WITHOUT giving XP to avoid potential recursion
      const newActivity: Activity = {
        id: Math.random().toString(36).substr(2, 9),
        userName: stats.name,
        avatarColor: stats.avatarColor,
        subject: `Subiu para o nível ${stats.level}! O cardume está orgulhoso.`,
        duration: 0,
        type: 'STATUS',
        timestamp: Date.now(),
        bubbles: 0,
      };
      setActivities((prev) => [newActivity, ...prev]);
      safeSetItem('focus_last_notified_level', stats.level.toString());
    }
  }, [stats.level, stats.name, stats.avatarColor]);

  const addCoins = (amount: number) => {
    setStats((prev) => ({ ...prev, coins: prev.coins + amount }));
  };

  const getSubjectForTopic = (topic: string): string | null => {
    if (!editalConfig.isActive) return null;
    const lowerTopic = topic.toLowerCase();

    // Check direct match
    const subject = editalConfig.subjects.find((s) => s.name.toLowerCase().includes(lowerTopic) || s.topics.some((t) => t.toLowerCase().includes(lowerTopic) || lowerTopic.includes(t.toLowerCase())));

    return subject ? subject.name : null;
  };

  /**
   * A matéria sob a qual guardar a nota. Usa a do edital quando o assunto bate com alguma, e cai na pasta
   * do próprio material quando não bate — senão quem não cadastrou edital (ou estuda algo fora dele)
   * resolve questões e não pontua nada, que era o caso antes.
   */
  const materiaPara = (assunto: string, alternativa: string) => getSubjectForTopic(assunto) || alternativa || assunto;

  const logStudyMinutes = (minutes: number) => {
    const today = toLocalDateKey();
    setHistory((prev) => ({ ...prev, [today]: (prev[today] || 0) + minutes }));
    addXP(minutes * 2);

    // Tempo de estudo NÃO mexe na nota: ficar sentado na frente da matéria não é prova de que aprendeu.
    // A nota vem só de resultado de atividade (services/notaTopico.ts).

    const newActivity: Activity = {
      id: Math.random().toString(36).substr(2, 9),
      userName: stats.name,
      avatarColor: stats.avatarColor,
      subject: activeSubjectId ? studyPlan.subjects.find((s) => s.id === activeSubjectId)?.name || 'Estudo' : 'Mergulho de Foco',
      duration: minutes,
      type: timerMode === TimerMode.EMERGENCY ? 'EMERGENCY' : 'POMODORO',
      timestamp: Date.now(),
      bubbles: 0,
    };
    setActivities((prev) => [newActivity, ...prev]);
  };

  useEffect(() => { registrarEstudoRef.current = logStudyMinutes; });

  const handleManualPost = (text: string) => {
    const newActivity: Activity = {
      id: Math.random().toString(36).substr(2, 9),
      userName: stats.name,
      avatarColor: stats.avatarColor,
      subject: text,
      duration: 0,
      type: 'STATUS',
      timestamp: Date.now(),
      bubbles: 0,
    };
    setActivities((prev) => [newActivity, ...prev]);
    addXP(10);
  };

  /** Quantos dias até a revisão daquele assunto, segundo a nota dele. Sem nota ainda, amanhã. */
  const diasAteRevisar = (topic: string, subjectName: string) => {
    const nota = notasTopicos.find((t) => t.id === chaveTopico(subjectName, topic));
    return nota ? Math.max(1, diasParaRevisao(nota)) : 1;
  };

  const scheduleRevision = (topic: string, subjectName: string) => {
    // A data saía de uma escada fixa de 1 → 7 → 30 dias, igual para todo mundo. Agora vem da nota do
    // tópico: indo bem ela afasta a revisão, errando ela antecipa.
    const dias = diasAteRevisar(topic, subjectName);

    const d1: SmartRevisionItem = {
      id: Math.random().toString(36).substr(2, 9),
      topic,
      subjectName,
      scheduledDate: addLocalDays(new Date(), dias),
      intervalLevel: dias,
      status: 'PENDING',
      createdAt: Date.now(),
    };

    setSmartSystem((prev) => ({
      ...prev,
      queue: [...prev.queue.filter((i) => !(i.topic === topic && i.subjectName === subjectName && i.status === 'PENDING')), d1],
    }));
  };

  const handleSmartComplete = (itemId: string, success: boolean) => {
    setSmartSystem((prev) => {
      const item = prev.queue.find((i) => i.id === itemId);
      if (!item) return prev;

      const newQueue = prev.queue.filter((i) => i.id !== itemId);

      if (success) {
        // O intervalo vem da nota, não de uma escada fixa. `registrarDesempenho` ainda não atualizou o
        // estado neste render, então a conta é feita aqui com o evento já aplicado.
        const id = chaveTopico(item.subjectName, item.topic);
        const depois = registrarNota(notasTopicos.find((t) => t.id === id), {
          materia: item.subjectName, assunto: item.topic, tipo: 'revisao', acerto: 1,
        });
        const nextInterval = Math.max(1, diasParaRevisao(depois));
        const newItem: SmartRevisionItem = {
          ...item,
          id: Math.random().toString(36).substr(2, 9),
          intervalLevel: nextInterval,
          scheduledDate: addLocalDays(new Date(), nextInterval),
          status: 'PENDING',
          createdAt: Date.now(),
        };
        newQueue.push(newItem);
        registrarDesempenho({ materia: item.subjectName, assunto: item.topic, tipo: 'revisao', acerto: 1 });
      } else {
        // Re-schedule 1st Revision (Day 1) tomorrow
        // Falhou: volta amanhã. A nota cai junto e segura os próximos intervalos curtos.
        const retryItem: SmartRevisionItem = {
          ...item,
          id: Math.random().toString(36).substr(2, 9),
          intervalLevel: 1,
          scheduledDate: addLocalDays(new Date(), 1),
          status: 'PENDING',
          createdAt: Date.now(),
        };
        newQueue.push(retryItem);
        registrarDesempenho({ materia: item.subjectName, assunto: item.topic, tipo: 'revisao', acerto: 0 });
      }

      return { ...prev, queue: newQueue };
    });
  };

  const logErrorToVault = (topic: string, subjectName: string, missedQuestions?: QuizQuestion[]) => {
    setSmartSystem((prev) => {
      const existing = prev.vault.find((v) => v.topic === topic && v.subjectName === subjectName && !v.resolved);
      if (existing) {
        return {
          ...prev,
          vault: prev.vault.map((v) =>
            v.id === existing.id
              ? {
                  ...v,
                  errorCount: v.errorCount + 1,
                  lastErrorDate: Date.now(),
                  isStuck: v.errorCount + 1 >= 3,
                  missedQuestions: missedQuestions || v.missedQuestions,
                }
              : v,
          ),
        };
      } else {
        const newItem: ErrorVaultItem = {
          id: Math.random().toString(36).substr(2, 9),
          topic,
          subjectName,
          errorCount: 1,
          lastErrorDate: Date.now(),
          isStuck: false,
          resolved: false,
          missedQuestions,
        };
        return { ...prev, vault: [...prev.vault, newItem] };
      }
    });

  };

  const resolveVault = (vaultId: string, recoveryFlashcards?: any[]) => {
    setSmartSystem((prev) => ({
      ...prev,
      vault: prev.vault.map((v) => (v.id === vaultId ? { ...v, resolved: true } : v)),
    }));

    // If recovery cards provided, add them to a "Resgate" folder or general
    if (recoveryFlashcards && recoveryFlashcards.length > 0) {
      const v = smartSystem.vault.find((v) => v.id === vaultId);
      const newFlashcards: Flashcard[] = recoveryFlashcards.map((rf) => ({
        id: Math.random().toString(36).substr(2, 9),
        type: 'SIMPLE',
        question: rf.question,
        answer: rf.answer,
        explanation: rf.explanation || '',
        topic: v?.topic || 'Recuperação',
        interval: 1,
        easeFactor: 2.5,
        reviewsCount: 0,
        nextReview: Date.now() + 86400000, // Review tomorrow
      }));
      setFlashcards((prev) => [...prev, ...newFlashcards]);
      handleManualPost(`IA programou ${recoveryFlashcards.length} cards de resgate para "${v?.topic}"!`);
    }

    // When resolved, add back to queue at Day 1
    const v = smartSystem.vault.find((v) => v.id === vaultId);
    if (v) scheduleRevision(v.topic, v.subjectName);
  };


  const handleSaveToNotebook = (folderId: string, notebookName: string, questions: QuizQuestion[], summary?: string, notebookColor?: string, folderColor?: string) => {
    let targetFolderId = folderId;

    setFolders((prev) => {
      let currentFolders = [...prev];

      // Handle NEW folder creation
      if (folderId.startsWith('NEW:')) {
        const newName = folderId.replace('NEW:', '');
        const newFolder: QuizFolder = {
          id: Math.random().toString(36).substr(2, 9),
          name: newName,
          color: folderColor || '#f4ad2d',
          topic: newName,
          notebooks: [],
          createdAt: Date.now(),
        };
        currentFolders.push(newFolder);
        targetFolderId = newFolder.id;
      }

      return currentFolders.map((f) => {
        if (f.id !== targetFolderId) return f;
        const existingNotebook = f.notebooks.find((n) => n.name.toLowerCase() === notebookName.toLowerCase());
        if (existingNotebook) {
          return {
            ...f,
            notebooks: f.notebooks.map((n) =>
              n.id === existingNotebook.id
                ? {
                    ...n,
                    color: notebookColor || n.color,
                    questions: [...n.questions, ...questions],
                    summary: summary || n.summary,
                  }
                : n,
            ),
          };
        } else {
          const newNotebook: Notebook = {
            id: Math.random().toString(36).substr(2, 9),
            name: notebookName,
            color: notebookColor || '#f97316',
            questions,
            summary,
            createdAt: Date.now(),
          };
          return { ...f, notebooks: [...f.notebooks, newNotebook] };
        }
      });
    });
  };

  // TDH Questões só filtra/gera as questões; responder e estudar acontece em
  // Meus Materiais (QuizPlayer). O aluno escolhe pasta (existente ou nova,
  // via o mesmo sentinel "NEW:<nome>" do SaveToFolderModal/handleSaveToNotebook)
  // e nome do caderno no próprio TDHQuestoes; aqui só resolvemos esse destino
  // e já abrimos o QuizPlayer nele, sem passar pela tela de prática que
  // existia dentro do TDHQuestoes.
  const handleStartFilteredQuiz = (topic: string, subject: string | undefined, questions: QuizQuestion[], folderId: string, notebookName: string, notebookColor?: string, folderColor?: string) => {
    if (!questions.length) return;
    const isNewFolder = folderId.startsWith('NEW:');
    const newFolderName = isNewFolder ? folderId.replace('NEW:', '') : null;
    const existingFolder = isNewFolder ? undefined : folders.find((f) => f.id === folderId);
    const targetFolderId = isNewFolder ? Math.random().toString(36).substr(2, 9) : folderId;
    const existingNotebook = existingFolder?.notebooks.find((n) => n.name.toLowerCase() === notebookName.toLowerCase());
    const notebookId = existingNotebook ? existingNotebook.id : Math.random().toString(36).substr(2, 9);
    const newNotebook: Notebook = {
      id: notebookId,
      name: notebookName,
      color: notebookColor || existingNotebook?.color || existingFolder?.color || '#f97316',
      questions,
      createdAt: Date.now(),
    };

    setFolders((prev) => {
      if (isNewFolder) {
        return [...prev, { id: targetFolderId, name: newFolderName!, color: folderColor || '#f4ad2d', topic: newFolderName!, notebooks: [newNotebook], createdAt: Date.now() }];
      }
      return prev.map((f) => {
        if (f.id !== targetFolderId) return f;
        if (existingNotebook) {
          return { ...f, notebooks: f.notebooks.map((n) => (n.id === existingNotebook.id ? { ...n, color: notebookColor || n.color, questions: [...n.questions, ...questions] } : n)) };
        }
        return { ...f, notebooks: [...f.notebooks, newNotebook] };
      });
    });

    setActiveNotebookInfo({ folderId: targetFolderId, notebookId });
    setCurrentView('QUIZ_PLAYER');
  };

  const handleUpdateQuestions = (folderId: string, notebookId: string, questions: QuizQuestion[]) => {
    setFolders((prev) =>
      prev.map((f) => {
        if (f.id !== folderId) return f;
        return {
          ...f,
          notebooks: f.notebooks.map((n) => (n.id === notebookId ? { ...n, questions } : n)),
        };
      }),
    );
  };

  const handleMoveQuestion = (questionId: string, sourceFolderId: string, sourceNotebookId: string, targetFolderId: string, targetNotebookId: string) => {
    setFolders((prev) => {
      let questionToMove: QuizQuestion | undefined;
      const newFolders = prev.map((f) => {
        if (f.id === sourceFolderId) {
          return {
            ...f,
            notebooks: f.notebooks.map((n) => {
              if (n.id === sourceNotebookId) {
                questionToMove = n.questions.find((q) => q.id === questionId);
                return {
                  ...n,
                  questions: n.questions.filter((q) => q.id !== questionId),
                };
              }
              return n;
            }),
          };
        }
        return f;
      });

      if (!questionToMove) return prev;

      return newFolders.map((f) => {
        if (f.id === targetFolderId) {
          return {
            ...f,
            notebooks: f.notebooks.map((n) => {
              if (n.id === targetNotebookId) {
                return { ...n, questions: [...n.questions, questionToMove!] };
              }
              return n;
            }),
          };
        }
        return f;
      });
    });
  };

  const handleMoveAllQuestions = (sourceNotebookId: string, sourceFolderId: string, targetNotebookId: string, targetFolderId: string) => {
    setFolders((prev) => {
      let questionsToMove: QuizQuestion[] = [];
      const newFolders = prev.map((f) => {
        if (f.id === sourceFolderId) {
          return {
            ...f,
            notebooks: f.notebooks.map((n) => {
              if (n.id === sourceNotebookId) {
                questionsToMove = [...n.questions];
                return { ...n, questions: [] };
              }
              return n;
            }),
          };
        }
        return f;
      });

      if (questionsToMove.length === 0) return prev;

      return newFolders.map((f) => {
        if (f.id === targetFolderId) {
          return {
            ...f,
            notebooks: f.notebooks.map((n) => {
              if (n.id === targetNotebookId) {
                return {
                  ...n,
                  questions: [...n.questions, ...questionsToMove],
                };
              }
              return n;
            }),
          };
        }
        return f;
      });
    });
  };

  // Funções do mascote, criadas uma vez. Em linha no JSX elas nasciam de novo a
  // cada render do App — e o App re-renderiza a cada segundo enquanto o
  // cronômetro roda e no instante em que a aba volta ao primeiro plano. Como
  // identidade nova anula o React.memo, o mascote era arrastado junto em todas
  // essas vezes. Ver components/FishCompanion.tsx.
  //
  // Ficam ACIMA das saídas antecipadas da splash e do onboarding, logo abaixo:
  // embaixo delas, a splash renderizava com seis hooks a menos e o render
  // seguinte derrubava o app com o erro 310 do React.
  const abrirRevisoes = useCallback(() => setCurrentView('SMART_REVISION'), [setCurrentView]);
  const abrirFlashcards = useCallback(() => {
    setFlashcardsSelectedFolderId(null);
    setFlashcardsViewMode('FOLDERS');
    setCurrentView('FLASHCARDS');
  }, [setCurrentView]);
  const abrirEstudio = useCallback(() => setCurrentView('MASCOTE'), [setCurrentView]);
  const ligarTimerDoMascote = useCallback(() => {
    setTimerMode(TimerMode.POMODORO);
    setGlobalTimerSeconds(minutosPomodoro * 60);
    setGlobalTimerActive(true);
  }, [minutosPomodoro]);
  const pararTimerDoMascote = useCallback(() => setGlobalTimerActive(false), []);
  const ajustarMinutosDoMascote = useCallback((min: number) => {
    setMinutosPomodoro(min);
    safeSetItem(`tdh_timer_minutes_${TimerMode.POMODORO}`, String(min));
    // Com o cronômetro parado o novo tempo já vale; rodando, mexer no
    // relógio no meio da contagem seria tirar o chão de quem está focado.
    if (!globalTimerActive) { setTimerMode(TimerMode.POMODORO); setGlobalTimerSeconds(min * 60); }
  }, [globalTimerActive]);

  const finishInitialization = useCallback(() => {
    setSplashDone(true);
  }, []);

  if (isInitializing || !splashDone)
    return (
      <>
        <SplashScreen onComplete={finishInitialization} pronto={!isInitializing} />
        <BuildTag />
      </>
    );
  if (isProfilePreview)
    return (
      <>
        <ProfileSelection onNext={() => undefined} />
        <BuildTag />
      </>
    );
  if (isAvatarPreview)
    return (
      <>
        <div className="min-h-screen bg-[#fdfbf7] px-4 py-5 dark:bg-[#1c1712] sm:px-6">
          <div className="mx-auto w-full max-w-[1180px]">
            <MascoteStudio
              characterId={stats.characterId}
              rotuloVoltar="Fechar"
              onBack={() => {
                const url = new URL(window.location.href);
                url.searchParams.delete('previewAvatar');
                window.location.assign(`${url.pathname}${url.search}${url.hash}`);
              }}
            />
          </div>
        </div>
        <BuildTag />
      </>
    );
  if (!stats.studyProfile)
    return (
      <>
        <OnboardingFlow
          onComplete={({ name, studyProfile, characterId }) => {
            const defaultStyles = {
              VESTIBULAR: 'Explique de forma didática e interdisciplinar, como nos grandes vestibulares. Use analogias com a vida real e foque na base do conhecimento.',
              CONCURSO: 'Explique de forma exaustiva, técnica e analítica. Use cabeçalhos para Passo a Passo, Embasamento Legal, Por que a certa está certa e por que as outras estão erradas.',
            };
            setStats((prev) => ({
              ...prev,
              name,
              characterId,
              studyProfile,
              explanationStyle: defaultStyles[studyProfile],
            }));
            // Quem acabou de escolher o personagem cai no estúdio dele: é o
            // momento em que a pessoa ainda está decidindo quem vai estudar
            // com ela. Nas aberturas seguintes o app volta a abrir na Aula
            // Direta, que é a ferramenta do dia a dia.
            setCurrentView('MASCOTE');
          }}
        />
        <BuildTag />
      </>
    );


  const sidebarProps = {
    currentView,
    questionSession: isQuestionSession,
    setView: (v: AppView) => {
      setIsMenuOpen(false);
      setCurrentView(v);
      if (v === 'MATERIALS') {
        setMaterialsSelectedFolderId(null);
        setMaterialsSelectedNotebookId(null);
      }
      if (v === 'FLASHCARDS') {
        setFlashcardsSelectedFolderId(null);
        setFlashcardsViewMode('FOLDERS');
      }
    },
    quizFolders: folders,
    flashcardFolders,
    stats,
    // A fileira de ferramentas some a partir de `lg`; estes números só
    // apareciam lá, então passam a aparecer aqui.
    pendingRevisions: pendingRevisionCount,
    pendingFlashcards: dueFlashcardsCount,
    onSelectNotebook: (fid: string, nid: string) => {
      setIsMenuOpen(false);
      setMaterialsSelectedFolderId(fid);
      setMaterialsSelectedNotebookId(nid);
      setCurrentView('MATERIALS');
    },
    onSelectFlashcardFolder: (fid: string) => {
      setIsMenuOpen(false);
      setFlashcardsSelectedFolderId(fid);
      setFlashcardsViewMode('FOLDER_DETAIL');
      setCurrentView('FLASHCARDS');
    },
    isDarkMode,
    onToggleDarkMode: () => setIsDarkMode((v) => !v),
  };

  return (
    <CharacterProvider characterId={stats.characterId}>
      <div className="min-h-screen w-screen bg-[#E8DDCC] dark:bg-[#141110] flex">
      <div className="flex w-full h-[100dvh] bg-[#FDFBF7] dark:bg-[#1c1712] text-[#473c33] dark:text-[#f4ebdd] overflow-hidden">
        <div className="app-sidebar-slot hidden lg:block shrink-0">
          <Sidebar {...sidebarProps} />
        </div>
        {isMenuOpen && (
          <div className="fixed inset-0 z-[1100] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu principal">
            <div className="absolute inset-0 bg-black/50" onClick={() => setIsMenuOpen(false)} aria-hidden="true" />
            <div className="absolute left-0 top-0 h-full shadow-2xl animate-in slide-in-from-left duration-200">
              <Sidebar {...sidebarProps} questionSession={false} drawer onClose={() => setIsMenuOpen(false)} />
            </div>
          </div>
        )}

        {/* A transformed pane contains fixed quiz headers, dialogs and progress bars within the space beside the sidebar. */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative" style={isQuestionSession ? { transform: 'translateZ(0)' } : undefined}>
          {cloudSyncError && (
            <div className="shrink-0 z-[200] bg-red-500 text-white text-xs font-bold px-4 py-2 flex items-center justify-between gap-3">
              <span>⚠️ {cloudSyncError}</span>
              <button onClick={() => setCloudSyncError(null)} className="shrink-0 opacity-80 hover:opacity-100 font-black px-2" title="Dispensar aviso">
                ✕
              </button>
            </div>
          )}
          {!isQuestionSession && <header className="shrink-0 z-50">
            <Header stats={stats} onLogoClick={() => setCurrentView('AI_DIRECT')} isAIEnabled={isAIEnabled} isDarkMode={isDarkMode} compact={isFocusLesson} onMenuClick={() => setIsMenuOpen(true)} />
          </header>}
          {/* Fora da área de rolagem de propósito: a barra fica à vista enquanto a ferramenta rola. */}
          {!isQuestionSession && (
            <div className="shrink-0 z-40">
              <ToolTabs
                currentView={currentView}
                setView={setCurrentView}
                hubCategory={hubCategory}
                setHubCategory={setHubCategory}
                pendingRevisions={pendingRevisionCount}
                pendingFlashcards={dueFlashcardsCount}
              />
            </div>
          )}

          <div ref={guardarAreaRolagem} data-main-scroll className="flex-1 overflow-y-auto custom-scrollbar relative">
            <audio ref={relaxAudioRef} src={LOFI_RELAX_URL} loop preload="none" />
            <audio ref={mpbAudioRef} src={MPB_LOFI_URL} loop preload="none" />
            <audio ref={rainAudioRef} src={RAIN_SOUND_URL} loop preload="none" />

            <main className="max-w-[1760px] min-h-full mx-auto px-4 lg:px-8 pt-8 relative" style={{ paddingBottom: !isQuestionSession && !isFocusLesson ? 'calc(7rem + env(safe-area-inset-bottom, 0px))' : '2rem' }}>
              {showRevisionNotice && (
                <aside role="status" className="mb-5 flex flex-col gap-3 rounded-2xl border border-[#e5d7bd] bg-[#fff8ec] px-4 py-3 text-[#473c33] shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-[#65533d] dark:bg-[#2b241b] dark:text-[#f4ebdd]">
                  <p className="text-sm font-semibold">
                    <span className="font-black">{pendingRevisionCount} {pendingRevisionCount === 1 ? 'revisão pendente' : 'revisões pendentes'}.</span>{' '}
                    Você pode revisar agora ou continuar estudando.
                  </p>
                  <div className="flex shrink-0 items-center gap-2">
                    <button onClick={() => setCurrentView('SMART_REVISION')} className="rounded-xl bg-[#e96f34] px-4 py-2 text-xs font-black text-white transition hover:bg-[#d8612b]">
                      Abrir revisão
                    </button>
                    <button onClick={() => setIsRevisionNoticeDismissed(true)} aria-label="Dispensar aviso de revisão" className="rounded-xl px-3 py-2 text-xs font-bold text-[#725442] hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e96f34] dark:text-[#d8c8b2] dark:hover:bg-white/10">
                      Agora não
                    </button>
                  </div>
                </aside>
              )}

              <>
                <Suspense fallback={<div role="status" className="flex min-h-[45vh] flex-col items-center justify-center gap-3 text-sm font-bold text-[#725442] dark:text-[#c2b6a6]"><span className="h-8 w-8 animate-spin rounded-full border-4 border-[#e96f34]/20 border-t-[#e96f34]" aria-hidden="true" />Carregando ferramenta…</div>}>
                  {currentView === 'HUB' && (
                    <Hub
                      category={hubCategory}
                      onCategoryChange={setHubCategory}
                      onReactivateEdital={() => { setEditalConfig({ ...editalConfig, isActive: true }); setCurrentView('EDITAL_VIEW'); }}
                      setView={setCurrentView}
                      setTimerMode={(mode) => {
                        setTimerMode(mode);
                        setGlobalTimerSeconds(readTimerMinutes(mode, mode === TimerMode.EMERGENCY ? 5 : 25) * 60);
                      }}
                      flashcardCount={dueFlashcardsCount}
                      stats={stats}
                      activeChannel={activeChannel}
                      setActiveChannel={setActiveChannel}
                      isPlayingRain={isPlayingRain}
                      setIsPlayingRain={setIsPlayingRain}
                      editalConfig={editalConfig}
                      setStrategicMode={setStrategicMode}
                      setGuidedLessonData={setGuidedLessonData}
                      setLivingLessonData={setLivingLessonData}
                      smartRevisionItems={smartSystem.queue}
                      isAIEnabled={isAIEnabled}
                      user={user}
                      onLogin={handleLogin}
                      isSyncing={isSyncing}
                      attempts={attempts}
                      folders={folders}
                      smartSystem={smartSystem}
                      isAdmin={isAdmin}
                    />
                  )}

                  {currentView === 'ADMIN_QUESTION_REVIEW' && user && <AdminQuestionReview uid={user.uid} onBack={() => setCurrentView('AI_DIRECT')} />}

                  {currentView === 'VR_METHOD' && <VRMethodView uid={user?.uid ?? null} onBack={() => setCurrentView('AI_DIRECT')} />}

                  {currentView === 'TIMER' && <TimerView isActive={globalTimerActive} setIsActive={setGlobalTimerActive} seconds={globalTimerSeconds} setSeconds={setGlobalTimerSeconds} mode={timerMode} onBack={() => setCurrentView('AI_DIRECT')} onComplete={() => logStudyMinutes(readTimerMinutes(timerMode, timerMode === TimerMode.EMERGENCY ? 5 : 25))} />}

                  {currentView === 'AI_DIRECT' && (
                    <AIView
                      onBack={() => {
                        setCurrentView('AI_DIRECT');
                      }}
                      folders={folders}
                      onSaveToNotebook={handleSaveToNotebook}
                      studyProfile={stats.studyProfile!}
                      explanationStyle={stats.explanationStyle}
                      onPracticeTopic={(temaDaAula) => {
                        setPrefillQuiz(temaDaAula);
                        setCurrentView('TDH_QUESTOES');
                      }}
                      onNewContent={(c) => {
                        const cards = c.flashcards.map((f: any) => ({
                          id: Math.random().toString(36).substr(2, 9),
                          ...f,
                          nextReview: Date.now(),
                          interval: 0,
                          easeFactor: 2.5,
                          reviewsCount: 0,
                        }));
                        setFlashcards((prev) => [...prev, ...cards]);
                        if (cards.length > 0) handleManualPost(`Gerou ${cards.length} flashcards sobre "${c.topic || 'seu tema'}"!`);
                        if (strategicMode && c.topic) {
                          const [subject, theme] = c.topic.includes(':') ? c.topic.split(':').map((s: string) => s.trim()) : ['', c.topic];
                          scheduleRevision(theme, subject);
                        }
                      }}
                      prefill={prefillAI}
                      onConsumedPrefill={() => setPrefillAI(null)}
                      strategicMode={strategicMode}
                      onModoEdital={setStrategicMode}
                      editalConfig={editalConfig}
                    />
                  )}
                  {currentView === 'FLASHCARDS' && (
                    <FlashcardView
                      flashcards={flashcards}
                      setFlashcards={setFlashcards}
                      folders={flashcardFolders}
                      setFolders={setFlashcardFolders}
                      onBack={() => {
                        setCurrentView('AI_DIRECT');
                      }}
                      studyProfile={stats.studyProfile!}
                      strategicMode={strategicMode}
                      onModoEdital={setStrategicMode}
                      editalConfig={editalConfig}
                      onReviewBatchComplete={(folderName, count, acertos) => {
                        addXP(count * 5);
                        handleManualPost(`Revisou ${count} flashcards de "${folderName}"!`);
                        if (count > 0) {
                          registrarDesempenho({ materia: materiaPara(folderName, 'Flashcards'), assunto: folderName, tipo: 'flashcards', acerto: (acertos ?? count) / count, itens: count });
                        }
                      }}
                      selectedFolderId={flashcardsSelectedFolderId}
                      setSelectedFolderId={setFlashcardsSelectedFolderId}
                      viewMode={flashcardsViewMode}
                      setViewMode={setFlashcardsViewMode}
                    />
                  )}
                  {currentView === 'TDH_QUESTOES' && (
                    <TDHQuestoes
                      onQuestionSessionChange={setTDHQuestionSession}
                      onQuestionsReady={handleStartFilteredQuiz}
                      onBack={() => {
                        setCurrentView('AI_DIRECT');
                      }}
                      folders={folders}
                      onSaveToNotebook={handleSaveToNotebook}
                      studyProfile={stats.studyProfile!}
                      explanationStyle={stats.explanationStyle}
                      questionProfileStyle={stats.questionProfileStyle}
                      fontSizeMultiplier={stats.fontSizeMultiplier || 1}
                      prefill={prefillQuiz}
                      onConsumedPrefill={() => setPrefillQuiz(null)}
                      strategicMode={strategicMode}
                      onModoEdital={setStrategicMode}
                      editalConfig={editalConfig}
                      onBatchComplete={(topic, subject, total, correct, questions) => {
                        if (correct < total) {
                          const missed = questions?.filter((q) => q.userAnswer !== q.correctAnswer);
                          logErrorToVault(topic, subject, missed);
                        }
                        // A taxa de acerto era descartada; agora é o que mais move a nota do assunto.
                        if (total > 0) registrarDesempenho({ materia: subject, assunto: topic, tipo: 'questoes', acerto: correct / total, itens: total });
                        if (strategicMode) scheduleRevision(topic, subject);
                      }}
                      onTriggerGuidedLesson={(subject, topic) => {
                        setGuidedLessonData({ subject, topic });
                        setCurrentView('GUIDED_LESSON');
                      }}
                    />
                  )}
                  {currentView === 'MATERIALS' && (
                    <MaterialsManager
                      folders={folders}
                      attempts={attempts}
                      onCreateFolder={(name, parentId, color) =>
                        setFolders((prev) => [
                          ...prev,
                          {
                            id: Math.random().toString(36).substr(2, 9),
                            name,
                            color,
                            topic: name,
                            notebooks: [],
                            createdAt: Date.now(),
                            parentId,
                          },
                        ])
                      }
                      onUpdateFolderColor={(folderId, color) =>
                        setFolders((prev) => prev.map((folder) => (folder.id === folderId ? { ...folder, color } : folder)))
                      }
                      onRenameFolder={(folderId, name) =>
                        setFolders((prev) => prev.map((folder) => (folder.id === folderId ? { ...folder, name } : folder)))
                      }
                      onCreateNotebook={(fid, name, color) =>
                        setFolders((prev) =>
                          prev.map((f) =>
                            f.id === fid
                              ? {
                                  ...f,
                                  notebooks: [
                                    ...f.notebooks,
                                    {
                                      id: Math.random().toString(36).substr(2, 9),
                                      name,
                                      color: color || '#f97316',
                                      questions: [],
                                      createdAt: Date.now(),
                                    },
                                  ],
                                }
                              : f,
                          ),
                        )
                      }
                      onUpdateNotebook={(fid, nid, changes) =>
                        setFolders((prev) =>
                          prev.map((folder) => folder.id === fid
                            ? { ...folder, notebooks: folder.notebooks.map((notebook) => notebook.id === nid ? { ...notebook, ...changes } : notebook) }
                            : folder),
                        )
                      }
                      onDeleteFolder={(fid) => setFolders((prev) => prev.filter((f) => f.id !== fid))}
                      onDeleteNotebook={(fid, nid) =>
                        setFolders((prev) =>
                          prev.map((f) =>
                            f.id === fid
                              ? {
                                  ...f,
                                  notebooks: f.notebooks.filter((n) => n.id !== nid),
                                }
                              : f,
                          ),
                        )
                      }
                      onBack={() => {
                        setCurrentView('AI_DIRECT');
                      }}
                      onPlayQuiz={(fid, nid) => {
                        setActiveNotebookInfo({
                          folderId: fid,
                          notebookId: nid,
                        });
                        setCurrentView('QUIZ_PLAYER');
                      }}
                      onMoveAllQuestions={handleMoveAllQuestions}
                      strategicMode={strategicMode}
                      editalConfig={editalConfig}
                      selectedFolderId={materialsSelectedFolderId}
                      setSelectedFolderId={setMaterialsSelectedFolderId}
                      selectedNotebookId={materialsSelectedNotebookId}
                      setSelectedNotebookId={setMaterialsSelectedNotebookId}
                    />
                  )}
                  {currentView === 'QUIZ_PLAYER' && activeNotebookInfo && (
                    <QuizPlayer
                      folder={folders.find((f) => f.id === activeNotebookInfo.folderId) as QuizFolder}
                      notebook={folders.find((f) => f.id === activeNotebookInfo.folderId)?.notebooks.find((n) => n.id === activeNotebookInfo.notebookId) as Notebook}
                      folders={folders}
                      onBack={() => setCurrentView('MATERIALS')}
                      onUpdateQuestions={(qs) => handleUpdateQuestions(activeNotebookInfo.folderId, activeNotebookInfo.notebookId, qs)}
                      onMoveQuestion={handleMoveQuestion}
                      initialFontSizeMultiplier={stats.fontSizeMultiplier || 1}
                      isAdmin={isAdmin}
                      onTriggerGuidedLesson={(subject, topic) => {
                        setGuidedLessonData({ subject, topic });
                        setCurrentView('GUIDED_LESSON');
                      }}
                      onComplete={(score, total) => {
                        setAttempts((prev) => [
                          ...prev,
                          {
                            folderId: activeNotebookInfo.folderId,
                            notebookId: activeNotebookInfo.notebookId,
                            date: Date.now(),
                            score,
                            total,
                          },
                        ]);
                        addXP(score * 50);
                        // Optional-chained on purpose: the folder/notebook can have been deleted
                        // (locally or via a cloud sync) while the quiz was still in progress.
                        const notebookName = folders.find((f) => f.id === activeNotebookInfo.folderId)?.notebooks.find((n) => n.id === activeNotebookInfo.notebookId)?.name || 'Simulado';
                        handleManualPost(`Acertou ${score}/${total} no quiz "${notebookName}"!`);
                        if (total > 0) {
                          const pasta = folders.find((f) => f.id === activeNotebookInfo.folderId)?.name || 'Meus materiais';
                          registrarDesempenho({ materia: materiaPara(notebookName, pasta), assunto: notebookName, tipo: 'questoes', acerto: score / total, itens: total });
                        }
                        setCurrentView('MATERIALS');
                      }}
                    />
                  )}
                  {currentView === 'STUDY_PLAN' && (
                    <StudyPlanView
                      onBack={() => setCurrentView('AI_DIRECT')}
                      plan={studyPlan}
                      history={history}
                      onUpdatePlan={setStudyPlan}
                      onStartTimer={(s) => {
                        setActiveSubjectId(s.id);
                        setTimerMode(TimerMode.POMODORO);
                        setGlobalTimerSeconds(1500);
                        setCurrentView('TIMER');
                      }}
                      editalConfig={editalConfig}
                      studyProfile={stats.studyProfile!}
                      onTopicComplete={(topic, subject, isCompleted) => {
                        if (isCompleted) {
                          scheduleRevision(topic, subject);
                          handleManualPost(`Concluiu o tópico "${topic}" de ${subject} pelo Plano de Estudos!`);
                        }
                      }}
                    />
                  )}
                  {currentView === 'FOCUS_MODE' && <FocusModeView settings={focusSettings} onUpdate={setFocusSettings} onBack={() => setCurrentView('AI_DIRECT')} />}
                  {currentView === 'DYNAMIC_TIMER' && (
                    <DynamicTimer
                      studyProfile={stats.studyProfile!}
                      onBack={() => {
                        setCurrentView('AI_DIRECT');
                      }}
                      onComplete={(mins) => {
                        logStudyMinutes(mins);
                        setCurrentView('AI_DIRECT');
                      }}
                      strategicMode={strategicMode}
                      onModoEdital={setStrategicMode}
                      editalConfig={editalConfig}
                    />
                  )}

                  {currentView === 'EDITAL_SETUP' && (
                    <EditalSetup
                      studyProfile={stats.studyProfile!}
                      onComplete={(c) => {
                        setEditalConfig(c);
                        setCurrentView('EDITAL_VIEW');
                      }}
                      onBack={() => setCurrentView('AI_DIRECT')}
                    />
                  )}

                  {currentView === 'EDITAL_VIEW' && (
                    <EditalView
                      studyProfile={stats.studyProfile!}
                      config={editalConfig}
                      onUpdate={setEditalConfig}
                      onBack={() => setCurrentView('AI_DIRECT')}
                      onDisable={() => {
                        setEditalConfig({ ...editalConfig, isActive: false });
                        setCurrentView('AI_DIRECT');
                      }}
                      onTopicComplete={(topic, subject, isCompleted) => {
                        if (isCompleted) {
                          scheduleRevision(topic, subject);
                          handleManualPost(`Concluiu o tópico "${topic}" de ${subject}!`);
                        }
                      }}
                      onSelectTopic={(subject, topic, type) => {
                        const fullTopic = `${subject}: ${topic}`;
                        if (type === 'LESSON') {
                          setPrefillAI({ topic: fullTopic, autoStart: true });
                          setCurrentView('AI_DIRECT');
                        } else if (type === 'GUIDED_LESSON') {
                          const [s, t] = fullTopic.includes(':') ? fullTopic.split(':').map((str) => str.trim()) : ['', fullTopic];
                          setGuidedLessonData({ subject: s, topic: t });
                          setCurrentView('GUIDED_LESSON');
                        } else if (type === 'QUIZ') {
                          setPrefillQuiz(fullTopic);
                          setCurrentView('TDH_QUESTOES');
                        } else if (type === 'FLASHCARDS') {
                          setPrefillAI({ topic: fullTopic, autoStart: true });
                          setCurrentView('AI_DIRECT');
                        }
                      }}
                      onSmartRevision={() => setCurrentView('SMART_REVISION')}
                    />
                  )}

                  {currentView === 'SMART_REVISION' && <SmartRevisionView hoje={hoje} items={smartSystem.queue} notas={notasTopicos} subjects={editalConfig.subjects} vault={smartSystem.vault} profile={stats.studyProfile!} plan={studyPlan} onBack={() => setCurrentView('AI_DIRECT')} onComplete={handleSmartComplete} onResolveVault={resolveVault} />}

                  {currentView === 'STUDY_CYCLE' && (
                    <StudyCycleView
                      onBack={() => setCurrentView('AI_DIRECT')}
                      edital={editalConfig}
                      currentCycle={studyCycle}
                      onUpdateCycle={setStudyCycle}
                      studyProfile={stats.studyProfile}
                      onStartSession={(step) => {
                        setActiveSubjectId(step.subjectId);
                        setTimerMode(TimerMode.POMODORO);
                        setGlobalTimerSeconds(1500);
                        setGlobalTimerActive(true);
                        setCurrentView('TIMER');
                      }}
                    />
                  )}

                  {currentView === 'SOCIAL_MODULE' && <SocialModule myUid={user?.uid} myStats={stats} isLoggedIn={!!user} onLogin={handleLogin} isStudyMode={globalTimerActive} onBack={() => setCurrentView('AI_DIRECT')} />}

                  {currentView === 'PROFILE' && <ProfileView stats={stats} onUpdate={setStats} onBack={() => setCurrentView('AI_DIRECT')} onOpenCatalog={() => setCurrentView('FISH_CATALOG')} myId={socialState.myId} isAIEnabled={isAIEnabled} setIsAIEnabled={setIsAIEnabled} onLogout={handleLogout} onLogin={handleLogin} isLoggedIn={!!user} onNotify={setToast} />}
                  {currentView === 'COMMUNITY' && <CommunityView activities={activities} onBack={() => setCurrentView('AI_DIRECT')} onPostManual={handleManualPost} />}
                  {currentView === 'FISH_CATALOG' && <FishCatalog onBack={() => setCurrentView('AI_DIRECT')} />}
                  {currentView === 'MASCOTE' && <MascoteStudio characterId={stats.characterId} onBack={() => setCurrentView('AI_DIRECT')} />}
                  {/* Os três interruptores que já tinham dono (escuro, IA, edital)
                      são lidos da fonte viva, não da cópia nos ajustes: assim a
                      tela nunca mostra um estado que o app não tem. */}
                  {currentView === 'AJUSTES' && (
                    <AjustesView
                      ajustes={{ ...ajustes, modoEscuro: isDarkMode, iaLigada: isAIEnabled, modoEdital: strategicMode }}
                      onChange={mudarAjustes}
                      onBack={() => setCurrentView('AI_DIRECT')}
                    />
                  )}
                  {currentView === 'VADE_MECUM' && <VadeMecumView onBack={() => setCurrentView('AI_DIRECT')} />}
                  {currentView === 'NOTES' && (
                    <NotesView
                      notes={notes}
                      folders={noteFolders}
                      onSave={(note) =>
                        setNotes((prev) => {
                          const exists = prev.some((n) => n.id === note.id);
                          return exists ? prev.map((n) => (n.id === note.id ? note : n)) : [...prev, note];
                        })
                      }
                      onDelete={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
                      onCreateFolder={(name, color) =>
                        setNoteFolders((prev) => [
                          ...prev,
                          {
                            id: Math.random().toString(36).substr(2, 9),
                            name,
                            color,
                            createdAt: Date.now(),
                          },
                        ])
                      }
                      onDeleteFolder={(id) => {
                        setNoteFolders((prev) => prev.filter((f) => f.id !== id));
                        setNotes((prev) => prev.map((n) => (n.folderId === id ? { ...n, folderId: undefined } : n)));
                      }}
                      onRenameFolder={(id, name) => setNoteFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name } : f)))}
                      onUpdateFolderColor={(id, color) => setNoteFolders((prev) => prev.map((f) => (f.id === id ? { ...f, color } : f)))}
                      onBack={() => setCurrentView('AI_DIRECT')}
                    />
                  )}
                  {currentView === 'PERFORMANCE' && <PerformanceView attempts={attempts} folders={folders} smartSystem={smartSystem} stats={stats} onBack={() => setCurrentView('AI_DIRECT')} />}
                  {currentView === 'GUIDED_LESSON' && (
                    <GuidedLessonView
                      subject={guidedLessonData?.subject || ''}
                      topic={guidedLessonData?.topic || ''}
                      profile={stats.studyProfile || 'VESTIBULAR'}
                      explanationStyle={stats.explanationStyle}
                      initialLesson={guidedLessonData?.initialLesson}
                      editalConfig={editalConfig}
                      modoEdital={strategicMode}
                      onModoEdital={setStrategicMode}
                      onBack={() => {
                        if (guidedLessonData?.initialLesson) {
                          setCurrentView('SAVED_GUIDED_LESSONS');
                        } else {
                          setCurrentView('AI_DIRECT');
                        }
                      }}
                      onComplete={(score) => {
                        addCoins(score * 10);
                        addXP(score * 20);
                        setCurrentView('AI_DIRECT');
                      }}
                    />
                  )}
                  {currentView === 'LIVING_LESSON' && (
                    <LivingLessonView
                      subject={livingLessonData?.subject || ''}
                      topic={livingLessonData?.topic || ''}
                      profile={stats.studyProfile || 'VESTIBULAR'}
                      explanationStyle={stats.explanationStyle}
                      editalConfig={editalConfig}
                      modoEdital={strategicMode}
                      onModoEdital={setStrategicMode}
                      onStart={(subject, topic) => setLivingLessonData({ subject, topic })}
                      onBack={() => setCurrentView('AI_DIRECT')}
                    />
                  )}

                  {currentView === 'SAVED_GUIDED_LESSONS' && (
                    <SavedGuidedLessonsView
                      onOpenLesson={(subject, topic, lesson) => {
                        setGuidedLessonData({
                          subject,
                          topic,
                          initialLesson: lesson,
                        });
                        setCurrentView('GUIDED_LESSON');
                      }}
                    />
                  )}
                  {currentView === 'DRIVE_READER' && <DriveReader onBack={() => setCurrentView('AI_DIRECT')} studyProfile={stats.studyProfile} activeChannel={activeChannel} setActiveChannel={setActiveChannel} isPlayingRain={isPlayingRain} setIsPlayingRain={setIsPlayingRain} audioVolume={audioVolume} setAudioVolume={setAudioVolume} />}
                  {currentView === 'DIGITAL_NOTEBOOK' && <DigitalNotebookView key={user?.uid || 'guest'} owner={user?.uid || 'guest'} onBack={() => setCurrentView('AI_DIRECT')} />}
                </Suspense>
                </>
              {currentView !== 'LIVING_LESSON' && !isQuestionSession && (
                <div aria-hidden="true" className="section-strip mt-10" />
              )}
            </main>
          </div>
        </div>

        {/* O companheiro fica em todas as telas, menos no estúdio: lá o mesmo
            boneco já aparece grande no painel, e desenhar os dois ao mesmo
            tempo dobrava o custo da tela que mais pesa — cada boneco são
            centenas de divs em 3D, e compor isso é o gargalo.

            Quem não quiser o companheiro pede para ele sair pela roda, e isso
            agora dura entre as sessões. Ele só muda de altura: cada tela tem a sua barra fixa no rodapé (a de responder
            questões ocupa ~6rem, a régua de escrita do quiz fica a 3px do chão,
            e nas aulas em foco há o relógio flutuante a 5,5rem), e ele precisa
            encostar acima dela para não cobrir botão nem ficar escondido. */}
        {currentView !== 'MASCOTE' && <FishCompanion studyProfile={stats.studyProfile} characterId={stats.characterId}
          telaAtual={currentView}
          revisoesPendentes={pendingRevisionCount}
          flashcardsPendentes={dueFlashcardsCount}
          emQuestao={isQuestionSession}
          onAbrirRevisoes={abrirRevisoes}
          onAbrirFlashcards={abrirFlashcards}
          onAbrirEstudio={abrirEstudio}
          recuoRem={currentView === 'NOTES' || currentView === 'DIGITAL_NOTEBOOK' ? 5.5 : isFocusLesson ? 10 : isQuestionSession ? 8.5 : 1}
          sobreEditor={currentView === 'NOTES' || currentView === 'DIGITAL_NOTEBOOK'}
          sobreAula={currentView === 'GUIDED_LESSON'}
          tempoJaNaTela={currentView === 'TIMER'}
          activeChannel={activeChannel} setActiveChannel={setActiveChannel}
          isPlayingRain={isPlayingRain} setIsPlayingRain={setIsPlayingRain}
          audioVolume={audioVolume} setAudioVolume={setAudioVolume}
          timerAtivo={globalTimerActive}
          onLigarTimer={ligarTimerDoMascote}
          minutosPomodoro={minutosPomodoro}
          onAjustarMinutos={ajustarMinutosDoMascote}
          onPararTimer={pararTimerDoMascote}
          timerTerminouEm={timerTerminouEm}
          timerSegundos={globalTimerSeconds}
        />}
        {toast && (
          <div role="status" aria-live="polite" className="fixed left-1/2 top-4 z-[2000] -translate-x-1/2 rounded-2xl bg-[#473c33] px-5 py-3 text-sm font-bold text-white shadow-2xl dark:bg-[#d9772b]">
            {toast}
          </div>
        )}
        <BuildTag />
        <LoginModal
          isOpen={isLoginModalOpen}
          isLoading={isGoogleLoginLoading}
          error={loginError}
          onClose={() => setIsLoginModalOpen(false)}
          onGoogleLogin={handleGoogleLogin}
        />
      </div>
      </div>
    </CharacterProvider>
  );
};

export default App;
