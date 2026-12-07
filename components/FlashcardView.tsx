import React, { useState, useRef, useMemo, useEffect, useLayoutEffect, useCallback } from 'react';
import DOMPurify from 'dompurify';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Flashcard, FlashcardFolder, StudyProfile, EditalConfig } from '../types';
import { generateStudyContent } from '../services/geminiService';
import LoadingFish from './LoadingFish';
import ReactMarkdown from 'react-markdown';
import { RichTextEditor } from './RichTextEditorLazy';
import { ChevronLeft, Brain, Plus, Trash2, FolderPlus, Check, X, RotateCcw, HelpCircle, Layers, Maximize2, Minimize2, Pencil } from './icons';
import FlashcardDeck3D from './FlashcardDeck3D';
import StudyBook3D from './StudyBook3D';
import CustomColorField from './CustomColorField';
import EditalToggle from './EditalToggle';
import { doSM2, Nota as NotaFsrs, primeiraRevisao as primeiraRevisaoCarta, revisar as revisarCarta } from '../services/fsrs';

interface FlashcardViewProps {
  flashcards: Flashcard[];
  setFlashcards: React.Dispatch<React.SetStateAction<Flashcard[]>>;
  folders: FlashcardFolder[];
  setFolders: React.Dispatch<React.SetStateAction<FlashcardFolder[]>>;
  onBack: () => void;
  studyProfile: StudyProfile;
  strategicMode?: boolean;
  editalConfig?: EditalConfig;
  /** Liga/desliga o modo edital; guardado no App, por isso vale em qualquer tela e sobrevive ao recarregar. */
  onModoEdital?: (ligado: boolean) => void;
  /** `acertos` conta as cartas em que o aluno NÃO apertou 'errei' — é o que alimenta a nota do assunto. */
  onReviewBatchComplete?: (folderName: string, count: number, acertos: number) => void;
  selectedFolderId: string | null;
  setSelectedFolderId: (id: string | null) => void;
  viewMode: ManagedView;
  setViewMode: (view: ManagedView) => void;
}

type ManagedView = 'FOLDERS' | 'FOLDER_DETAIL' | 'REVIEW';

// Card fields come from a rich editor as HTML; lists and checks need the plain text.
const plainText = (html: string): string => (html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Um campo do Arquiteto de Cards: rótulo, uma linha de apoio e o editor. */
const CampoDoCard: React.FC<{ rotulo: string; apoio: string; children: React.ReactNode }> = ({ rotulo, apoio, children }) => (
  <div className="space-y-2">
    <div>
      <p className="text-[11px] font-black uppercase tracking-widest" style={{ color: 'var(--passo-titulo)' }}>{rotulo}</p>
      <p className="text-[11px] font-medium" style={{ color: 'var(--passo-apoio)' }}>{apoio}</p>
    </div>
    {children}
  </div>
);

const FlashcardView: React.FC<FlashcardViewProps> = ({ flashcards, setFlashcards, folders, setFolders, onBack, studyProfile, strategicMode, editalConfig, onModoEdital, onReviewBatchComplete, selectedFolderId, setSelectedFolderId, viewMode, setViewMode }) => {
  // Quantas cartas o aluno acertou na sessão em curso (tudo que não foi "errei").
  const acertosRef = useRef(0);
  const shouldReduceMotion = useReducedMotion();
  const [showAddCardModal, setShowAddCardModal] = useState(false);
  const [showAddFolderModal, setShowAddFolderModal] = useState(false);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [showAIModal, setShowAIModal] = useState(false);
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [aiTopic, setAiTopic] = useState('');

  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [selectedTopic, setSelectedTopic] = useState<string>('');

  const [newCard, setNewCard] = useState<{
    type: 'SIMPLE' | 'MULTIPLE_CHOICE';
    question: string;
    answer: string;
    explanation: string;
    options: string[];
    correctAnswerIndex: number;
    topic: string;
  }>({
    type: 'SIMPLE',
    question: '',
    answer: '',
    explanation: '',
    options: ['', '', '', '', ''],
    correctAnswerIndex: 0,
    topic: '',
  });
  const [newFolder, setNewFolder] = useState({ name: '', color: '#d9772b' });

  // Review State
  const [reviewQueue, setReviewQueue] = useState<string[]>([]);
  // Voltar do navegador pode restaurar o modo REVIEW sem fila (sessão fantasma "1 / 0"): volta às pastas.
  useEffect(() => {
    if (viewMode === 'REVIEW' && reviewQueue.length === 0) setViewMode('FOLDERS');
  }, [viewMode, reviewQueue.length, setViewMode]);
  const [currentReviewIndex, setCurrentReviewIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  /**
   * A altura da carta acompanha o que está escrito nela.
   *
   * A carta tinha altura fixa e o conteúdo rolava dentro dela. Num enunciado
   * comprido isso virava uma janelinha de uns 370px com dois mil pixels de
   * texto dentro — e, como a área tinha `overscroll-behavior: contain`, a roda
   * do mouse em cima da carta não movia a página nem quando não havia mais o
   * que rolar dentro: a rolagem parecia travar bem no meio da tela.
   *
   * Agora a carta cresce com o texto até um teto, e o que passar do teto rola
   * dentro dela — e, ao chegar na ponta, a rolagem segue na página, como em
   * qualquer outro lugar do app.
   *
   * O giro em 3D exige as duas faces sobrepostas e absolutas, então a altura
   * não pode vir do fluxo: é medida do conteúdo da face visível.
   */
  // Callback ref, e não `useRef`: a cena nasce bem depois, quando a revisão
  // começa, e um efeito que depende de `ref.current` roda antes disso e não
  // volta a rodar — foi exatamente assim que a memória de rolagem do app
  // falhou calada uma vez. Guardar o nó em estado faz o efeito esperar por ele.
  const [cena, setCena] = useState<HTMLDivElement | null>(null);
  const guardarCena = useCallback((no: HTMLDivElement | null) => setCena(no), []);
  const [alturaDaCarta, setAlturaDaCarta] = useState<number | null>(null);
  const [isReviewDone, setIsReviewDone] = useState(false);

  const activeFolder = useMemo(() => folders.find((f) => f.id === selectedFolderId), [folders, selectedFolderId]);
  const folderCards = useMemo(() => flashcards.filter((f) => (selectedFolderId === 'all' ? true : f.folderId === selectedFolderId)), [flashcards, selectedFolderId]);

  const dueCountOverall = useMemo(() => {
    const now = Date.now();
    return flashcards.filter((f) => !f.nextReview || f.nextReview <= now).length;
  }, [flashcards]);

  const getFolderDueCount = (folderId: string) => {
    const now = Date.now();
    return flashcards.filter((f) => f.folderId === folderId && (!f.nextReview || f.nextReview <= now)).length;
  };

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolder.name.trim()) return;
    if (editingFolderId) {
      setFolders((prev) => prev.map((folder) => folder.id === editingFolderId ? { ...folder, name: newFolder.name.trim(), color: newFolder.color } : folder));
      setEditingFolderId(null);
      setShowAddFolderModal(false);
      setNewFolder({ name: '', color: '#f97316' });
      return;
    }
    const folder: FlashcardFolder = {
      id: Math.random().toString(36).substr(2, 9),
      name: newFolder.name.trim(),
      color: newFolder.color,
      createdAt: Date.now(),
    };
    setFolders((prev) => [...prev, folder]);
    setShowAddFolderModal(false);
    setNewFolder({ name: '', color: '#f97316' });
  };

  const [cardError, setCardError] = useState('');
  /**
   * Em que etapa do Arquiteto de Cards estamos.
   *
   * O painel trazia os três editores de texto rico empilhados — pergunta,
   * explicação e resposta —, cada um com sua barra de formatação. Nem com a
   * tela inteira ele cabia: os campos rolavam dentro de uma caixa estreita e o
   * de baixo vivia cortado. Um campo por vez deixa o painel baixo o bastante
   * para caber sempre, e tira a decisão de "por onde começo" de quem escreve.
   */
  const [etapaCard, setEtapaCard] = useState(1);
  const TOTAL_ETAPAS = 3;
  // The message sits above the sticky footer, possibly below the visible part of the form: bring it into view.
  useEffect(() => { if (cardError) document.getElementById('card-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [cardError]);
  const cardHasDraft = () => Boolean(plainText(newCard.question) || plainText(newCard.answer) || plainText(newCard.explanation));
  const closeCardModal = () => {
    setEtapaCard(1);
    if (cardHasDraft() && !window.confirm('Descartar o que você escreveu neste card?')) return;
    setCardError('');
    setShowAddCardModal(false);
  };

  /** O que falta nesta etapa, em uma frase — ou vazio, se estiver pronta. */
  const faltaNaEtapa = (etapa: number): string => {
    if (etapa === 1 && !plainText(newCard.question)) return 'Escreva a pergunta do card para continuar.';
    if (etapa === 2 && newCard.type === 'SIMPLE' && !plainText(newCard.answer)) return 'Escreva a resposta do card para continuar.';
    if (etapa === 2 && newCard.type === 'MULTIPLE_CHOICE' && (!newCard.options || newCard.options.some((o) => !o))) return 'Preencha as cinco alternativas.';
    return '';
  };

  const avancarEtapa = () => {
    const falta = faltaNaEtapa(etapaCard);
    if (falta) { setCardError(falta); return; }
    setCardError('');
    setEtapaCard((e) => Math.min(TOTAL_ETAPAS, e + 1));
  };

  const handleCreateCard = (e: React.FormEvent) => {
    e.preventDefault();
    // The rich editor reports an empty field as "<p></p>", so check the visible text, and say what is missing.
    if (!plainText(newCard.question)) { setCardError('Escreva a pergunta do card antes de salvar.'); return; }
    if (newCard.type === 'SIMPLE' && !plainText(newCard.answer)) { setCardError('Escreva a resposta do card antes de salvar.'); return; }
    if (newCard.type === 'MULTIPLE_CHOICE' && (!newCard.options || newCard.options.some((o) => !o))) { setCardError('Preencha as cinco alternativas.'); return; }
    setCardError('');

    const card: Flashcard = {
      id: Math.random().toString(36).substr(2, 9),
      ...newCard,
      folderId: selectedFolderId || 'default',
      nextReview: Date.now(),
      interval: 0,
      easeFactor: 2.5,
      reviewsCount: 0,
    };
    setFlashcards((prev) => [...prev, card]);
    setNewCard({
      type: 'SIMPLE',
      question: '',
      answer: '',
      explanation: '',
      options: ['', '', '', '', ''],
      correctAnswerIndex: 0,
      topic: activeFolder?.name || '',
    });
    setEtapaCard(1);
    setShowAddCardModal(false);
  };

  const generateAICards = async () => {
    const finalTopic = strategicMode ? (selectedSubject && selectedTopic ? `${selectedSubject}: ${selectedTopic}` : '') : aiTopic;
    if (!finalTopic.trim()) return;
    setIsGeneratingAI(true);
    try {
      const content = await generateStudyContent(finalTopic, 'Flashcards', 0, studyProfile);
      const newFlashcards: Flashcard[] = content.flashcards.map((f: any) => ({
        id: Math.random().toString(36).substr(2, 9),
        type: 'SIMPLE',
        question: f.question,
        answer: f.answer,
        explanation: f.explanation || '',
        topic: finalTopic,
        folderId: selectedFolderId || 'default',
        nextReview: Date.now(),
        interval: 0,
        easeFactor: 2.5,
        reviewsCount: 0,
      }));
      setFlashcards((prev) => [...prev, ...newFlashcards]);
      setShowAIModal(false);
      setAiTopic('');
    } catch (error: any) {
      console.error(error);
      alert(error.message || 'Erro desconhecido ao gerar cards com IA.');
    } finally {
      setIsGeneratingAI(false);
    }
  };

  const startReview = (folderId: string | 'all') => {
    const now = Date.now();
    const cards = flashcards.filter((f) => (folderId === 'all' || f.folderId === folderId) && (!f.nextReview || f.nextReview <= now));

    if (cards.length === 0) {
      alert('Nenhum card pendente para revisão nesta pasta!');
      return;
    }

    const ids = cards.map((c) => c.id).sort(() => Math.random() - 0.5);
    acertosRef.current = 0;
    setReviewQueue(ids);
    setCurrentReviewIndex(0);
    setShowAnswer(false);
    setIsReviewDone(false);
    setViewMode('REVIEW');
  };

  const handleRate = (quality: 0 | 1 | 2 | 3) => {
    if (quality > 0) acertosRef.current += 1;
    const currentId = reviewQueue[currentReviewIndex];
    const current = flashcards.find((f) => f.id === currentId);
    if (!current) return;

    setFlashcards((prev) =>
      prev.map((f) => {
        if (f.id !== current.id) return f;

        // FSRS no lugar do SM-2 que ficava escrito aqui: ele guarda estabilidade e dificuldade separadas,
        // em vez de um fator único, e por isso erra menos em carta difícil. Ver services/fsrs.ts.
        const nota = (quality + 1) as NotaFsrs; // 0..3 da tela → 1..4 do FSRS
        const anterior = f.estabilidade
          ? { estabilidade: f.estabilidade, dificuldade: f.dificuldade ?? 5, revisoes: f.reviewsCount || 0, proximaRevisao: f.nextReview || Date.now(), intervalo: f.interval || 0 }
          : doSM2(f.interval, f.easeFactor, f.reviewsCount);

        const estado = anterior
          ? revisarCarta(anterior, nota, Math.max(0, (Date.now() - (f.revisadaEm ?? f.nextReview ?? Date.now())) / 86400000))
          : primeiraRevisaoCarta(nota);

        return {
          ...f,
          interval: estado.intervalo,
          estabilidade: estado.estabilidade,
          dificuldade: estado.dificuldade,
          reviewsCount: estado.revisoes,
          revisadaEm: Date.now(),
          nextReview: estado.proximaRevisao,
        };
      }),
    );

    setShowAnswer(false);

    if (quality === 0) {
      setReviewQueue((prev) => [...prev, currentId]);
    }

    if (currentReviewIndex + 1 < reviewQueue.length) {
      setCurrentReviewIndex((prev) => prev + 1);
    } else {
      setIsReviewDone(true);
      if (onReviewBatchComplete) {
        onReviewBatchComplete(activeFolder?.name || 'Geral', reviewQueue.length, acertosRef.current);
      }
    }
  };

  useLayoutEffect(() => {
    if (!cena) return;
    const medir = () => {
      const face = cena.querySelector(showAnswer ? '.flashcard-face--answer' : '.flashcard-face--question');
      const conteudo = face?.querySelector('.flashcard-face__content') as HTMLElement | null;
      if (!face || !conteudo) return;
      const estilo = getComputedStyle(face as HTMLElement);
      const recheio = parseFloat(estilo.paddingTop) + parseFloat(estilo.paddingBottom);
      // Somar os filhos, e não ler `scrollHeight` da caixa: a caixa é `flex: 1`
      // dentro da face, então a altura dela é a da cena — ler dali devolveria
      // sempre o tamanho que já está lá, e a carta nunca encolheria. A soma dos
      // filhos é a altura que o conteúdo pede, e não depende da cena.
      const filhos = Array.from(conteudo.children) as HTMLElement[];
      // A dica do rodapé é presa embaixo com `margin-top: auto`, e
      // `getComputedStyle` devolve a margem JÁ RESOLVIDA — num card curto isso
      // vinha como 416px e fazia a carta pedir a altura toda de volta. Por isso
      // ela é marcada e contada à parte, com um respiro fixo.
      const somaDosFilhos = filhos.reduce((total, filho) => {
        if (filho.dataset.rodape) return total + filho.getBoundingClientRect().height + 24;
        const m = getComputedStyle(filho);
        return total + filho.getBoundingClientRect().height + (parseFloat(m.marginTop) || 0) + (parseFloat(m.marginBottom) || 0);
      }, 0);
      const natural = somaDosFilhos + recheio + 2;
      const teto = Math.min(Math.round(window.innerHeight * 0.72), 620);
      setAlturaDaCarta(Math.max(300, Math.min(teto, Math.round(natural))));
    };
    // Duas medições: a primeira pega o texto, a segunda pega as fontes já
    // trocadas, que mudam a altura de um parágrafo comprido.
    medir();
    const quadro = requestAnimationFrame(medir);
    window.addEventListener('resize', medir);
    return () => { cancelAnimationFrame(quadro); window.removeEventListener('resize', medir); };
  }, [cena, showAnswer, currentReviewIndex, reviewQueue]);

  if (isGeneratingAI) return <LoadingFish message="Criando seus flashcards..." submessage="A IA está organizando o conteúdo para você." />;

  return (
    <div className="relative z-10 bg-[#fdfbf7] text-[#473c33] dark:bg-[#473c33] dark:text-white selection:bg-orange-400/30 font-sans min-h-[80vh] rounded-[40px] shadow-2xl overflow-hidden border border-white/5">
      <div className="w-full max-w-5xl mx-auto px-6 py-12 animate-in fade-in slide-in-from-bottom-10 duration-700">
        <AnimatePresence mode="wait">
          {viewMode === 'FOLDERS' && (
            <motion.div key="folders" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="space-y-12">
              <div className="flex flex-wrap justify-between items-center gap-4 bg-black/[0.04] dark:bg-[#473c33]/40 backdrop-blur-2xl p-5 sm:p-8 rounded-[40px] border border-black/5 dark:border-white/5 shadow-2xl">
                <div className="flex min-w-0 items-center gap-4 sm:gap-6">
                  <button onClick={onBack} aria-label="Voltar" title="Voltar" className="p-4 bg-black/5 dark:bg-white/5 hover:bg-black/5 dark:bg-white/10 rounded-2xl transition-all group active:scale-90">
                    <ChevronLeft className="w-6 h-6 text-[#473c33]/50 dark:text-white/50 group-hover:text-[#473c33] dark:hover:text-[#473c33] dark:text-white" />
                  </button>
                  <div>
                    <h1 className="font-logo text-3xl sm:text-4xl uppercase leading-none tracking-wide">
                      Flash<span className="text-[#fdad74]">Cards</span>
                    </h1>
                    <p className="text-xs font-bold text-[#c8c5a9] uppercase tracking-widest mt-2">Revisão espaçada · repetição no ponto certo</p>
                  </div>
                </div>
                <button onClick={() => { setEditingFolderId(null); setNewFolder({ name: '', color: '#f97316' }); setShowAddFolderModal(true); }} aria-label="Nova pasta" className="bg-[#fdad74] text-white p-4 rounded-2xl hover:bg-[#fdb887] transition-all shadow-lg active:scale-90 flex items-center gap-2 group">
                  <FolderPlus className="w-6 h-6" />
                  <span className="hidden md:inline font-black text-xs uppercase tracking-widest">Nova Pasta</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {/* Quick Review Card */}
                <button onClick={() => startReview('all')} className="group relative overflow-hidden bg-gradient-to-br from-[#bf4f1b] to-[#d9772b] p-10 pb-14 rounded-[50px] text-left shadow-2xl transition-all hover:scale-[1.03] active:scale-95">
                  <div className="relative z-10">
                    <h3 className="font-logo text-3xl mb-2 uppercase tracking-wide leading-none text-[#fff6e8]">Revisão geral</h3>
                    <p className="text-[#fff6e8]/90 text-xs font-bold uppercase tracking-widest mb-10">Todos os cards pendentes</p>
                    <div className="flex items-center gap-4">
                      <span className="font-logo text-6xl text-[#fff6e8]">{dueCountOverall}</span>
                      <div className="text-xs font-black uppercase text-[#fff6e8]/90 leading-tight">
                        Cards
                        <br />
                        Para Hoje
                      </div>
                    </div>
                  </div>
                  <div className="absolute -top-4 -right-4 p-8 opacity-20 transform group-hover:scale-125 group-hover:rotate-12 transition-all duration-500">
                    <RotateCcw className="w-32 h-32" />
                  </div>
                  <div aria-hidden="true" className="card-strip absolute bottom-5 left-10 right-10 text-[#fff6e8]" />
                </button>

                {/* Folder List */}
                {folders.map((folder) => (
                  <div key={folder.id} className="group relative">
                    <button
                      onClick={() => {
                        setSelectedFolderId(folder.id);
                        setViewMode('FOLDER_DETAIL');
                      }}
                      className="w-full h-full bg-[#f0e8dc] dark:bg-[#2d2e27] p-10 rounded-[50px] text-left border border-white/[0.06] hover:border-[#e96f34]/40 transition-all hover:scale-[1.02] shadow-2xl overflow-hidden relative"
                    >
                      <FlashcardDeck3D color={folder.color} />
                      <h3 className="font-logo text-2xl uppercase tracking-wide leading-none mb-2 mt-3 text-[#f2efd2] group-hover:text-[#f08a52] transition-colors">{folder.name}</h3>
                      <p className="text-[#c8c5a9] text-xs font-bold uppercase tracking-widest">{flashcards.filter((f) => f.folderId === folder.id).length} Cards Totais</p>

                      {getFolderDueCount(folder.id) > 0 && (
                        <div className="mt-8 flex items-center gap-2">
                          <div className="w-2 h-2 rounded-full bg-[#fdad74] animate-pulse"></div>
                          <span className="text-[#fdad74] font-black text-[10px] uppercase tracking-widest">{getFolderDueCount(folder.id)} PENDENTES</span>
                        </div>
                      )}

                      <div className="absolute -bottom-6 -right-6 opacity-[0.03] group-hover:opacity-[0.07] transition-opacity">
                        <Layers className="w-32 h-32" />
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label={`Editar pasta ${folder.name}`}
                      title="Editar nome e cor"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingFolderId(folder.id);
                        setNewFolder({ name: folder.name, color: folder.color });
                        setShowAddFolderModal(true);
                      }}
                      className="absolute top-8 left-8 min-h-[44px] min-w-[44px] p-3 bg-black/5 dark:bg-white/10 text-white/70 rounded-2xl opacity-0 group-hover:opacity-100 hover:bg-white hover:text-[#473c33] transition-all z-20"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm('Excluir pasta e todos os seus cards?')) {
                          setFolders((prev) => prev.filter((f) => f.id !== folder.id));
                          setFlashcards((prev) => prev.filter((c) => c.folderId !== folder.id));
                        }
                      }}
                      aria-label="Excluir pasta" className="absolute top-8 right-8 min-h-[44px] min-w-[44px] p-3 bg-red-500/10 text-red-500 rounded-2xl opacity-0 max-md:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 hover:bg-red-500 hover:text-[#473c33] dark:hover:text-white transition-all z-20 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                {/* Empty State / Add Suggestion */}
                {folders.length === 0 && (
                  <div className="col-span-full py-20 text-center">
                    <div className="w-32 h-32 bg-black/5 dark:bg-white/5 rounded-full flex items-center justify-center mx-auto mb-8 border border-black/10 dark:border-white/10">
                      <Layers className="w-12 h-12 text-[#473c33]/20 dark:text-white/20" />
                    </div>
                    <h2 className="text-2xl font-black text-[#473c33]/30 dark:text-white/30 uppercase tracking-widest">Crie sua primeira pasta para começar</h2>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {viewMode === 'FOLDER_DETAIL' && activeFolder && (
            <motion.div key="folder-detail" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-12">
              <div className="flex justify-between items-center bg-black/[0.04] dark:bg-[#473c33]/40 backdrop-blur-2xl p-8 rounded-[40px] border border-black/5 dark:border-white/5 shadow-2xl">
                <div className="flex items-center gap-6">
                  <button onClick={() => setViewMode('FOLDERS')} aria-label="Voltar às pastas" title="Voltar às pastas" className="p-4 bg-black/5 dark:bg-white/5 hover:bg-black/5 dark:bg-white/10 rounded-2xl transition-all group active:scale-90">
                    <ChevronLeft className="w-6 h-6 text-[#473c33]/50 dark:text-white/50 group-hover:text-[#473c33] dark:hover:text-[#473c33] dark:text-white" />
                  </button>
                  <div>
                    <h2 className="text-4xl font-black tracking-tighter uppercase leading-none" style={{ color: activeFolder.color }}>
                      {activeFolder.name}
                    </h2>
                    <p className="text-[10px] font-black text-[#e4d4bd] uppercase tracking-[0.2em] mt-1">{folderCards.length} CARDS NO MÓDULO</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <button onClick={() => { setCardError(''); setEtapaCard(1); setShowAddCardModal(true); }} className="p-4 flex items-center gap-2 bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 text-[#473c33] dark:text-white rounded-2xl hover:bg-white hover:text-stone-900 transition-all active:scale-90" title="Novo card" aria-label="Novo card">
                    <Plus className="w-6 h-6" />
                    <span className="hidden sm:inline text-xs font-black uppercase tracking-widest">Novo card</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <button onClick={() => startReview(activeFolder.id)} className="lg:col-span-1 bg-[#9a3412] text-[#473c33] dark:text-white p-12 rounded-[50px] flex flex-col justify-between hover:scale-[1.02] transition-all shadow-3xl shadow-[#733000]/20 group relative overflow-hidden">
                  <div className="relative z-10">
                    <h3 className="text-4xl font-black uppercase tracking-tighter leading-none mb-2">REVISAR AGORA</h3>
                    <p className="text-[#473c33] dark:text-white text-[10px] uppercase font-black tracking-widest leading-tight">REVISÃO PROGRAMADA</p>
                  </div>
                  <div className="flex items-end justify-between mt-16 relative z-10">
                    <span className="text-8xl font-black tabular-nums">{getFolderDueCount(activeFolder.id)}</span>
                    <div className="text-[10px] font-black uppercase leading-tight mb-4 opacity-80">
                      Cards Para
                      <br />
                      Revisão
                    </div>
                  </div>
                  <div className="absolute -bottom-10 -right-10 opacity-20 transform group-hover:scale-125 group-hover:-rotate-12 transition-all duration-700">
                    <RotateCcw className="w-48 h-48" />
                  </div>
                </button>

                <div className="lg:col-span-2 space-y-8">
                  <button onClick={() => setShowAIModal(true)} className="w-full bg-black/5 dark:bg-white/5 border-2 border-dashed border-black/10 dark:border-white/10 p-12 rounded-[50px] hover:border-orange-300/50 hover:bg-orange-300/5 transition-all group flex flex-col items-center justify-center gap-6">
                    <div className="w-20 h-20 bg-orange-300/10 text-orange-300 rounded-[30px] flex items-center justify-center group-hover:scale-110 group-hover:rotate-12 transition-all duration-500">
                      <Brain className="w-10 h-10" />
                    </div>
                    <div className="text-center">
                      <h4 className="text-2xl font-black uppercase tracking-tight mb-2">Gerar com IA</h4>
                      <p className="text-[#d8c9b3] text-[10px] font-black uppercase tracking-widest">Criar flashcards prontos com a IA</p>
                    </div>
                  </button>

                  <div className="space-y-4">
                    <div className="flex justify-between items-center px-4">
                      <h3 className="text-[10px] font-black text-[#e4d4bd] uppercase tracking-[0.4em]">ACERVO DE CARDS ({folderCards.length})</h3>
                    </div>
                    <div className="grid grid-cols-1 gap-4 overflow-y-auto max-h-[400px] pr-2 custom-scrollbar">
                      {folderCards.length === 0 ? (
                        <div className="p-16 text-center bg-white/2 border-2 border-dashed border-black/5 dark:border-white/5 rounded-[40px]">
                          <p className="text-[#d8c9b3] font-black text-[10px] uppercase tracking-widest">Nenhum card cadastrado</p>
                        </div>
                      ) : (
                        folderCards.map((card) => (
                          <div key={card.id} className="bg-black/5 dark:bg-white/5 backdrop-blur-lg p-8 rounded-[35px] border border-black/5 dark:border-white/5 flex items-center justify-between group hover:border-white/20 transition-all">
                            <div className="flex-1 min-w-0 pr-6">
                              <p className="text-[#473c33] dark:text-white font-bold text-lg truncate ">{plainText(card.question)}</p>
                              <div className="flex items-center gap-4 mt-2">
                                <span className="text-[#d8c9b3] text-[9px] font-black uppercase tracking-widest">PRÓXIMA REVISÃO:</span>
                                <span className="text-orange-300/80 font-black text-[9px] uppercase tracking-widest">{card.nextReview ? new Date(card.nextReview).toLocaleDateString() : 'IMEDIATA'}</span>
                              </div>
                            </div>
                            <button
                              onClick={() => {
                                if (confirm('Excluir este card?')) setFlashcards((prev) => prev.filter((f) => f.id !== card.id));
                              }}
                              className="opacity-0 group-hover:opacity-100 p-4 bg-red-500/10 text-red-500 rounded-2xl hover:bg-red-500 hover:text-[#473c33] dark:hover:text-white transition-all cursor-pointer"
                            >
                              <Trash2 className="w-5 h-5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {viewMode === 'REVIEW' &&
            (() => {
              const currentCard = flashcards.find((f) => f.id === reviewQueue[currentReviewIndex]);
              return (
                <motion.div key="review" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.05 }} className="py-10 flex flex-col items-center">
                  {isReviewDone ? (
                    <div className="flex flex-col items-center text-center space-y-12 py-20 bg-black/5 dark:bg-white/5 rounded-[60px] border border-black/5 dark:border-white/5 p-16 w-full max-w-2xl shadow-3xl">
                      <div className="w-32 h-32 bg-[#b1c77b]/20 text-[#b1c77b] rounded-[50px] flex items-center justify-center shadow-2xl">
                        <Check className="w-16 h-16" />
                      </div>
                      <div>
                        <h2 className="text-3xl font-black tracking-tight uppercase mb-4">Missão Cumprida</h2>
                        <p className="text-gray-400 font-bold uppercase tracking-widest text-xs max-w-sm mx-auto leading-relaxed">Sessão de reforço sináptico concluída com sucesso. Seu cérebro está mais denso!</p>
                      </div>
                      <button onClick={() => setViewMode('FOLDERS')} className="bg-orange-300 text-[#2b1810] px-16 py-8 rounded-full font-black uppercase tracking-[0.3em] text-xs hover:scale-105 active:scale-95 transition-all shadow-2xl shadow-orange-300/20 dark:shadow-black/30">
                        Voltar ao HUB
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="w-full flex justify-between items-center mb-12 bg-black/[0.04] dark:bg-[#473c33]/40 backdrop-blur-2xl p-6 rounded-[35px] border border-black/5 dark:border-white/5">
                        <button onClick={() => setViewMode('FOLDERS')} className="text-gray-500 font-black text-[10px] tracking-[0.4em] uppercase flex items-center gap-3 hover:text-[#473c33] dark:hover:text-[#473c33] dark:text-white transition-all group">
                          <ChevronLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
                          ABORTAR
                        </button>
                        <div className="flex items-center gap-6">
                          <span className="text-[10px] font-black uppercase tracking-[0.4em] text-[#473c33]/30 dark:text-white/30 ">REVISÃO TÉCNICA EM CURSO</span>
                          <div className="px-4 py-2 bg-[#fdad74] text-white rounded-xl text-[10px] font-black tabular-nums">
                            {currentReviewIndex + 1} / {reviewQueue.length}
                          </div>
                        </div>
                      </div>

                      <div className="w-full max-w-3xl">
                        {currentReviewIndex < reviewQueue.length && (
                          <>
                            {/* Card Info Bar */}
                            <div className="flex justify-between items-center mb-6 px-4">
                              <span className="uppercase font-black text-[10px] tracking-[0.4em] text-[#fdad74]/50">{currentCard?.topic}</span>
                              <span className="uppercase font-black text-[10px] tracking-[0.4em] text-[#473c33]/50 dark:text-white/50 bg-black/5 dark:bg-white/5 px-4 py-1 rounded-full">{showAnswer ? 'RESOLUÇÃO' : 'ENUNCIADO'}</span>
                            </div>

                            {/* Immersive Card */}
                            <div
                              ref={guardarCena}
                              className="flashcard-flip-scene"
                              style={alturaDaCarta ? { height: `${alturaDaCarta}px` } : undefined}
                              role="button"
                              tabIndex={0}
                              aria-label={showAnswer ? 'Mostrar pergunta do flashcard' : 'Virar flashcard e mostrar resposta'}
                              onClick={() => setShowAnswer((visible) => !visible)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  setShowAnswer((visible) => !visible);
                                }
                              }}
                            >
                              <motion.div
                                className="flashcard-flipper"
                                animate={{ rotateY: showAnswer ? 180 : 0 }}
                                transition={{ duration: shouldReduceMotion ? 0 : 0.76, ease: [0.22, 0.68, 0.15, 1] }}
                              >
                                <div className="flashcard-face flashcard-face--question" aria-hidden={showAnswer}>
                                  <div className="flashcard-face__content items-center text-center">
                                    <div
                                      className="markdown-body mb-8 font-normal selection:bg-orange-400/40"
                                      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(currentCard?.question || '') }}
                                    />

                                    {currentCard?.type === 'MULTIPLE_CHOICE' && (
                                      <div className="w-full max-w-lg space-y-2.5">
                                        {currentCard?.options?.map((opt, idx) => (
                                          <div key={idx} className="flex w-full items-start gap-3 rounded-2xl border p-4 text-left text-sm font-bold" style={{ backgroundColor: 'var(--card-caixa)', borderColor: 'var(--card-caixa-borda)' }}>
                                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-black" style={{ backgroundColor: 'var(--card-caixa-borda)', color: 'var(--card-texto)' }}>{String.fromCharCode(65 + idx)}</span>
                                            <span className="min-w-0">{opt}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    <div data-rodape="sim" className="group mt-auto flex items-center justify-center gap-2.5 pt-6" style={{ color: 'var(--card-apoio)' }}>
                                      <Brain className="h-4 w-4 transition-colors group-hover:text-[#d9772b]" />
                                      <span className="text-[10px] font-black uppercase tracking-[0.3em]">Toque para virar</span>
                                    </div>
                                  </div>
                                  <div className="flashcard-face__edge" />
                                  <div className="flashcard-face__shine" />
                                </div>

                                <div className="flashcard-face flashcard-face--answer" aria-hidden={!showAnswer}>
                                  <div className="flashcard-face__content space-y-8">
                                    {(!currentCard?.type || currentCard.type === 'SIMPLE') && (
                                      <div className="text-center">
                                        <h4 className="mb-5 text-[10px] font-black uppercase tracking-[0.4em]" style={{ color: 'var(--card-apoio)' }}>RESPOSTA DIRETA</h4>
                                        <div
                                          className="markdown-body text-lg font-normal tracking-tight md:text-xl" style={{ color: 'var(--card-texto)' }}
                                          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(currentCard?.answer || '') }}
                                        />
                                      </div>
                                    )}

                                    {currentCard?.type === 'MULTIPLE_CHOICE' && (
                                      <div className="rounded-2xl border border-[#b1c77b]/35 bg-[#b1c77b]/12 p-6 text-center">
                                        <h4 className="text-[10px] font-black text-[#718b3f] uppercase tracking-[0.4em] mb-4 text-center">GABARITO CONFIRMADO</h4>
                                        <div className="text-lg font-normal leading-tight md:text-xl" style={{ color: 'var(--card-texto)' }}>
                                          {String.fromCharCode(65 + (currentCard.correctAnswerIndex || 0))}) {currentCard.options?.[currentCard.correctAnswerIndex || 0]}
                                        </div>
                                      </div>
                                    )}

                                    {currentCard?.explanation && (
                                      <div className="rounded-2xl border p-6 md:p-7" style={{ backgroundColor: 'var(--card-caixa)', borderColor: 'var(--card-caixa-borda)' }}>
                                        <div className="flex items-center gap-3 mb-5 text-[#fda769]">
                                          <HelpCircle className="w-5 h-5" />
                                          <span className="text-[10px] font-black uppercase tracking-[0.3em]">ANÁLISE TÉCNICA</span>
                                        </div>
                                        <div
                                          className="prose prose-base markdown-body font-normal leading-[1.6]" style={{ color: 'var(--card-texto)' }}
                                          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(currentCard.explanation) }}
                                        />
                                      </div>
                                    )}
                                    <div data-rodape="sim" className="mt-auto pt-2 text-center text-[10px] font-black uppercase tracking-[0.3em]" style={{ color: 'var(--card-apoio)' }}>Toque para voltar à pergunta</div>
                                  </div>
                                  <div className="flashcard-face__edge" />
                                  <div className="flashcard-face__shine" />
                                </div>
                              </motion.div>
                            </div>

                            {/* Rating Controls */}
                            <AnimatePresence>
                              {showAnswer ? (
                                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mt-12 grid grid-cols-2 sm:grid-cols-4 gap-6 animate-in slide-in-from-bottom-4">
                                  <button onClick={() => handleRate(0)} className="flex flex-col items-center gap-3 bg-[#a94432]/15 border border-[#a94432]/35 p-8 rounded-[40px] hover:bg-[#a94432] hover:text-[#473c33] dark:hover:text-[#473c33] dark:text-white transition-all group active:scale-95">
                                    <span className="text-3xl group-hover:scale-125 transition-transform">😫</span>
                                    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#e58a76] group-hover:text-[#473c33] dark:hover:text-[#473c33] dark:text-white">ERREI</span>
                                  </button>
                                  <button onClick={() => handleRate(1)} className="flex flex-col items-center gap-3 bg-[#fdad74]/10 border border-[#fdad74]/20 p-8 rounded-[40px] hover:bg-[#fdad74] hover:text-[#473c33] dark:hover:text-white transition-all group active:scale-95">
                                    <span className="text-3xl group-hover:scale-125 transition-transform">🫤</span>
                                    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#fdad74] group-hover:text-[#473c33] dark:hover:text-[#473c33] dark:text-white">DIFÍCIL</span>
                                  </button>
                                  <button onClick={() => handleRate(2)} className="flex flex-col items-center gap-3 bg-[#fecc73]/10 border border-[#fecc73]/20 p-8 rounded-[40px] hover:bg-[#fecc73] hover:text-[#473c33] transition-all group active:scale-95">
                                    <span className="text-3xl group-hover:scale-125 transition-transform">🙂</span>
                                    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#fecc73] group-hover:text-[#473c33]">BOM</span>
                                  </button>
                                  <button onClick={() => handleRate(3)} className="flex flex-col items-center gap-3 bg-[#b1c77b]/10 border border-[#b1c77b]/20 p-8 rounded-[40px] hover:bg-[#b1c77b] hover:text-[#2f3a1c] transition-all group active:scale-95">
                                    <span className="text-3xl group-hover:scale-125 transition-transform">😎</span>
                                    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#b1c77b] group-hover:text-[#2f3a1c]">FÁCIL</span>
                                  </button>
                                </motion.div>
                              ) : (
                                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-12 flex justify-center">
                                  <button onClick={() => setShowAnswer(true)} className="bg-white text-[#473c33] px-20 py-8 rounded-full font-black text-sm uppercase tracking-[0.4em] shadow-3xl hover:scale-105 active:scale-95 transition-all flex items-center gap-4 group">
                                    REVELAR <RotateCcw className="w-5 h-5 group-hover:rotate-180 transition-transform duration-500" />
                                  </button>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </motion.div>
              );
            })()}
        </AnimatePresence>
      </div>

      {/* MODALS ESTILO BRUTALISTA DARK */}
      <AnimatePresence>
        {showAddFolderModal && (
          <div className="fixed inset-0 bg-[#473c33]/80 backdrop-blur-xl z-[1000] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="bg-[#473c33] border border-black/10 dark:border-white/10 rounded-[60px] w-full max-w-lg p-12 shadow-3xl relative overflow-hidden">
              <div className="absolute top-0 left-0 w-2 h-full bg-orange-300"></div>
              <h3 className="text-3xl font-black mb-8 uppercase tracking-tighter">
                {editingFolderId ? 'Editar' : 'Novo'} <span className="text-orange-300">Módulo</span>
              </h3>
              <form onSubmit={handleCreateFolder} className="space-y-8">
                <div className="grid grid-cols-[minmax(100px,130px)_1fr] items-center gap-4">
                  <StudyBook3D title={newFolder.name || 'Novo caderno'} color={newFolder.color} />
                  <div className="space-y-3">
                  <label className="text-[10px] font-black text-[#e4d4bd] uppercase tracking-widest ml-4">Nome da Pasta</label>
                  <input
                    required
                    autoFocus
                    value={newFolder.name}
                    onChange={(e) =>
                      setNewFolder((prev) => ({
                        ...prev,
                        name: e.target.value,
                      }))
                    }
                    className="w-full bg-black/5 dark:bg-white/5 border-2 border-black/5 dark:border-white/5 rounded-[30px] px-8 py-6 focus:outline-none focus:border-orange-300 transition-all font-black text-xl text-[#473c33] dark:text-white ph-on-dark"
                    placeholder="Ex: Legislação Penal"
                  />
                  </div>
                </div>
                <CustomColorField dark label="Cor da capa" color={newFolder.color} onChange={(color) => setNewFolder((prev) => ({ ...prev, color }))} />
                <div className="flex flex-wrap gap-2" role="group" aria-label="Cores da paleta">
                  {['#c96c4a', '#d9772b', '#d8a53a', '#7d7a36', '#446b4e', '#8a9a7b', '#2e4a54', '#725442', '#a94432', '#d98b7b'].map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      aria-label={`Cor ${swatch}`}
                      aria-pressed={newFolder.color.toLowerCase() === swatch}
                      onClick={() => setNewFolder((prev) => ({ ...prev, color: swatch }))}
                      className={`h-10 w-10 rounded-xl border-2 transition-transform hover:scale-110 ${newFolder.color.toLowerCase() === swatch ? 'border-[#f2efd2] scale-110' : 'border-black/10 dark:border-white/10'}`}
                      style={{ backgroundColor: swatch }}
                    />
                  ))}
                </div>
                <div className="flex gap-4 pt-6">
                  <button type="button" onClick={() => { setShowAddFolderModal(false); setEditingFolderId(null); }} className="flex-1 py-6 font-black uppercase tracking-widest text-[10px] text-[#e4d4bd] hover:text-[#473c33] dark:hover:text-[#473c33] dark:text-white transition-colors uppercase">
                    Cancelar
                  </button>
                  <button type="submit" className="flex-[2] bg-orange-300 text-[#2b1810] py-6 rounded-[30px] font-black uppercase tracking-widest text-xs shadow-2xl shadow-orange-300/20 dark:shadow-black/30 active:scale-95">
                    {editingFolderId ? 'Salvar alterações' : 'Criar módulo'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {showAddCardModal && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-[#2a1f18]/55 px-4 py-6 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              className="relative flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-3xl border shadow-2xl"
              style={{ backgroundColor: 'var(--card-fundo-solido)', borderColor: 'var(--campo-borda)', color: 'var(--passo-titulo)' }}
            >
              {/* O acento era uma barra de 8px colada na lateral direita, atravessando
                  a curva do painel. Um fio no alto não briga com o raio. */}
              <div className="h-[3px] w-full shrink-0 bg-gradient-to-r from-[#fecc73] via-[#f06d32] to-[#b1c77b]" />

              <div className="shrink-0 px-6 pb-4 pt-5 sm:px-8">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="text-xl font-black uppercase tracking-tight">
                    Arquiteto de <span className="text-[#d9772b] dark:text-[#fdad74]">Cards</span>
                  </h3>
                  <span className="shrink-0 text-[10px] font-black uppercase tracking-[0.2em]" style={{ color: 'var(--passo-apoio)' }}>
                    Passo {etapaCard} de {TOTAL_ETAPAS}
                  </span>
                </div>
                {/* Três traços dizem onde você está sem ocupar uma linha de texto. */}
                <div className="mt-3 flex gap-1.5" aria-hidden="true">
                  {[1, 2, 3].map((n) => (
                    <span
                      key={n}
                      className="h-1 flex-1 rounded-full transition-colors"
                      style={{ backgroundColor: n <= etapaCard ? '#d9772b' : 'var(--campo-borda)' }}
                    />
                  ))}
                </div>
              </div>

              <form onSubmit={handleCreateCard} className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-2 sm:px-8">
                  {etapaCard === 1 && (
                    <>
                      <div className="flex gap-1 rounded-2xl p-1" style={{ backgroundColor: 'var(--campo-fundo)', border: '1px solid var(--campo-borda)' }}>
                        {([
                          { tipo: 'SIMPLE' as const, rotulo: 'Frente e verso' },
                          { tipo: 'MULTIPLE_CHOICE' as const, rotulo: 'Múltipla escolha' },
                        ]).map(({ tipo, rotulo }) => (
                          <button
                            key={tipo}
                            type="button"
                            aria-pressed={newCard.type === tipo}
                            onClick={() => setNewCard((p) => ({ ...p, type: tipo }))}
                            className="flex-1 rounded-xl py-2.5 text-[10px] font-black uppercase tracking-widest transition-colors"
                            style={newCard.type === tipo
                              ? { backgroundColor: '#d9772b', color: '#fffdf6' }
                              : { color: 'var(--passo-apoio)' }}
                          >
                            {rotulo}
                          </button>
                        ))}
                      </div>

                      <CampoDoCard rotulo="Pergunta" apoio="O que o card vai te perguntar na revisão.">
                        <div className="editor-escuro">
                          <RichTextEditor content={newCard.question} onChange={(html) => setNewCard((prev) => ({ ...prev, question: html }))} />
                        </div>
                      </CampoDoCard>
                    </>
                  )}

                  {etapaCard === 2 && newCard.type === 'SIMPLE' && (
                    <CampoDoCard rotulo="Resposta" apoio="O que aparece quando você vira a carta.">
                      <div className="editor-escuro">
                        <RichTextEditor content={newCard.answer} onChange={(html) => setNewCard((prev) => ({ ...prev, answer: html }))} />
                      </div>
                    </CampoDoCard>
                  )}

                  {etapaCard === 2 && newCard.type === 'MULTIPLE_CHOICE' && (
                    <CampoDoCard rotulo="Alternativas" apoio="Escreva as cinco e marque a correta.">
                      <div className="space-y-2">
                        {[0, 1, 2, 3, 4].map((i) => (
                          <label key={i} className="flex items-center gap-3 rounded-xl border px-3 py-2" style={{ backgroundColor: 'var(--campo-fundo)', borderColor: newCard.correctAnswerIndex === i ? '#b1c77b' : 'var(--campo-borda)' }}>
                            <input
                              type="radio"
                              name="gabarito-do-card"
                              checked={newCard.correctAnswerIndex === i}
                              onChange={() => setNewCard((p) => ({ ...p, correctAnswerIndex: i }))}
                              className="h-4 w-4 shrink-0 cursor-pointer accent-[#b1c77b]"
                              aria-label={`Marcar a alternativa ${String.fromCharCode(65 + i)} como correta`}
                            />
                            <span className="w-4 shrink-0 text-[11px] font-black" style={{ color: 'var(--passo-apoio)' }}>{String.fromCharCode(65 + i)}</span>
                            <input
                              value={newCard.options[i]}
                              onChange={(e) => setNewCard((p) => {
                                const novas = [...p.options];
                                novas[i] = e.target.value;
                                return { ...p, options: novas };
                              })}
                              className="min-w-0 flex-1 border-none bg-transparent py-1.5 text-sm font-bold outline-none"
                              style={{ color: 'var(--passo-titulo)' }}
                              placeholder={`Alternativa ${String.fromCharCode(65 + i)}`}
                            />
                          </label>
                        ))}
                      </div>
                    </CampoDoCard>
                  )}

                  {etapaCard === 3 && (
                    <CampoDoCard rotulo="Explicação" apoio="Opcional. Por que a resposta é essa — é o que aparece na revisão, embaixo do gabarito.">
                      <div className="editor-escuro">
                        <RichTextEditor content={newCard.explanation} onChange={(html) => setNewCard((prev) => ({ ...prev, explanation: html }))} />
                      </div>
                    </CampoDoCard>
                  )}

                  {cardError && (
                    <p id="card-error" role="alert" className="rounded-xl border border-[#e58a76]/50 bg-[#a94432]/15 px-4 py-2.5 text-sm font-bold text-[#a94432] dark:text-[#f2b3a6]">{cardError}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-3 border-t px-6 py-4 sm:px-8" style={{ borderColor: 'var(--campo-borda)' }}>
                  <button
                    type="button"
                    onClick={() => (etapaCard === 1 ? closeCardModal() : (setCardError(''), setEtapaCard((e) => e - 1)))}
                    className="rounded-xl px-4 py-3 text-[10px] font-black uppercase tracking-widest transition-colors"
                    style={{ color: 'var(--passo-apoio)' }}
                  >
                    {etapaCard === 1 ? 'Cancelar' : 'Voltar'}
                  </button>
                  {etapaCard < TOTAL_ETAPAS ? (
                    <button
                      type="button"
                      onClick={avancarEtapa}
                      className="flex-1 rounded-xl bg-[#d9772b] py-3.5 text-xs font-black uppercase tracking-widest text-[#fffdf6] transition-transform active:scale-95"
                    >
                      Continuar
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="flex-1 rounded-xl bg-[#d9772b] py-3.5 text-xs font-black uppercase tracking-widest text-[#fffdf6] transition-transform active:scale-95"
                    >
                      Salvar card
                    </button>
                  )}
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {showAIModal && (
          <div className="fixed inset-0 bg-[#473c33]/80 backdrop-blur-xl z-[1000] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="bg-[#473c33] text-[#473c33] dark:text-white rounded-[60px] w-full max-w-lg p-12 shadow-3xl border border-black/10 dark:border-white/10 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-2 bg-orange-300 shadow-[0_0_20px_rgba(249,115,22,0.5)]"></div>

              <div className="w-20 h-20 bg-orange-300/10 text-orange-300 rounded-[30px] flex items-center justify-center mb-10 shadow-xl mx-auto">
                <Brain className="w-12 h-12" />
              </div>

              <h3 className="text-4xl font-black mb-4 uppercase tracking-tighter text-center">
                Flashcards <span className="text-orange-300">com IA</span>
              </h3>
              <p className="text-[#e4d4bd] text-xs mb-12 text-center leading-relaxed font-black uppercase tracking-[0.2em] px-4">{strategicMode ? (studyProfile === 'FACULDADE' ? 'A IA vai usar as disciplinas da sua grade para criar flashcards de revisão.' : 'A IA vai usar as matérias do seu edital para criar flashcards de revisão.') : 'Informe um tema para criar flashcards com os principais conceitos.'}</p>

              <div className="space-y-8">
                <EditalToggle editalConfig={editalConfig} modoEdital={!!strategicMode} onModoEdital={onModoEdital} studyProfile={studyProfile} tom="escuro" className="mb-4 justify-center" />
                {strategicMode && editalConfig?.isActive ? (
                  <div className="space-y-6">
                    <div className="space-y-3">
                      <label className="text-[10px] font-black text-[#e4d4bd] uppercase tracking-widest ml-4">{studyProfile === 'FACULDADE' ? 'Disciplina da Grade' : 'Matéria do Edital'}</label>
                      <select
                        value={selectedSubject}
                        onChange={(e) => {
                          setSelectedSubject(e.target.value);
                          setSelectedTopic('');
                        }}
                        className="w-full bg-black/5 dark:bg-white/5 border-2 border-black/5 dark:border-white/5 rounded-[30px] px-8 py-6 focus:outline-none focus:border-orange-300 transition-all font-black text-lg appearance-none cursor-pointer text-[#473c33] dark:text-white"
                      >
                        <option value="" className="bg-[#473c33]">
                          Selecionar Matéria...
                        </option>
                        {editalConfig.subjects.map((s, i) => (
                          <option key={i} value={s.name} className="bg-[#473c33]">
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-3">
                      <label className="text-[10px] font-black text-[#e4d4bd] uppercase tracking-widest ml-4">Assunto Específico</label>
                      <select value={selectedTopic} onChange={(e) => setSelectedTopic(e.target.value)} disabled={!selectedSubject} className="w-full bg-black/5 dark:bg-white/5 border-2 border-black/5 dark:border-white/5 rounded-[30px] px-8 py-6 focus:outline-none focus:border-orange-300 transition-all font-black text-lg appearance-none cursor-pointer disabled:opacity-20 text-[#473c33] dark:text-white">
                        <option value="" className="bg-[#473c33]">
                          Selecionar Assunto...
                        </option>
                        {editalConfig.subjects
                          .find((s) => s.name === selectedSubject)
                          ?.topics.map((t, i) => (
                            <option key={i} value={t} className="bg-[#473c33]">
                              {t}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="text-[10px] font-black text-[#e4d4bd] uppercase tracking-widest ml-4">Tema do Card</label>
                    <input required autoFocus value={aiTopic} onChange={(e) => setAiTopic(e.target.value)} className="w-full bg-black/5 dark:bg-white/5 border-2 border-black/5 dark:border-white/5 rounded-[30px] px-10 py-8 focus:outline-none focus:border-orange-300 transition-all font-black text-2xl text-center text-[#473c33] dark:text-white ph-on-dark" placeholder="Ex: Mitose vs Meiose" onKeyPress={(e) => e.key === 'Enter' && generateAICards()} />
                  </div>
                )}

                <div className="flex gap-4 pt-6">
                  <button onClick={() => setShowAIModal(false)} className="flex-1 py-6 font-black uppercase tracking-widest text-[10px] text-[#e4d4bd] hover:text-[#473c33] dark:hover:text-[#473c33] dark:text-white transition-colors">
                    Cancelar
                  </button>
                  <button onClick={() => generateAICards()} disabled={strategicMode ? !selectedSubject || !selectedTopic : !aiTopic.trim()} className="flex-[2] bg-orange-300 text-[#2b1810] py-6 rounded-[30px] font-black uppercase tracking-widest text-xs shadow-3xl shadow-orange-300/20 dark:shadow-black/30 hover:scale-105 active:scale-95 transition-all disabled:opacity-20 disabled:cursor-not-allowed">
                    Criar flashcards
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default FlashcardView;
