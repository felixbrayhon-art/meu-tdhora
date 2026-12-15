import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { EditalConfig, EditalSubject, StudyProfile } from '../types';
import { extractTopicsFromEdital } from '../services/geminiService';
import LoadingFish from './LoadingFish';
import { BookOpen } from './icons';

interface EditalViewProps {
  studyProfile?: StudyProfile;
  config: EditalConfig;
  onUpdate: (config: EditalConfig) => void;
  onSelectTopic: (subject: string, topic: string, type: 'LESSON' | 'QUIZ' | 'FLASHCARDS' | 'GUIDED_LESSON') => void;
  onBack: () => void;
  onDisable: () => void;
  onSmartRevision: () => void;
  onTopicComplete?: (topic: string, subject: string, isCompleted: boolean) => void;
}

const EditalView: React.FC<EditalViewProps> = ({ studyProfile = 'VESTIBULAR', config, onUpdate, onSelectTopic, onBack, onDisable, onSmartRevision, onTopicComplete }) => {
  const [activeSubjectId, setActiveSubjectId] = useState<string | null>(null);
  const [extractingSubjectIds, setExtractingSubjectIds] = useState<string[]>([]);
  const [failedSubjectIds, setFailedSubjectIds] = useState<string[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<{
    subject: string;
    topic: string;
  } | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editingTopic, setEditingTopic] = useState<{
    subjectId: string;
    oldTopic: string;
    newTopic: string;
  } | null>(null);
  const [showAddTopic, setShowAddTopic] = useState<{
    subjectId: string;
  } | null>(null);
  const [newTopicName, setNewTopicName] = useState('');

  const extractingRef = useRef(false);
  const [pendingDelete, setPendingDelete] = useState<{ subjectId: string; topic: string } | null>(null);
  const [confirmDisable, setConfirmDisable] = useState(false);

  const activeSubject = config.subjects.find((s) => s.id === activeSubjectId);
  const isExtracting = extractingSubjectIds.length > 0;

  const handleAutoExtract = async (subject: EditalSubject) => {
    // Sequencial: só uma chamada de IA por vez, sempre pedida pelo aluno.
    if (extractingRef.current) return;
    extractingRef.current = true;
    setExtractingSubjectIds((prev) => [...prev, subject.id]);
    // Clear any previous failure flag for this subject while we retry it
    setFailedSubjectIds((prev) => prev.filter((id) => id !== subject.id));
    try {
      const result = await extractTopicsFromEdital(subject.name, subject.content);
      const updatedSubjects = config.subjects.map((s) => (s.id === subject.id ? { ...s, topics: result.topics } : s));
      onUpdate({ ...config, subjects: updatedSubjects });
    } catch (error) {
      console.error('Erro ao extrair tópicos:', error);
      // Mark as failed instead of silently retrying forever (avoids burning API quota).
      // The auto-extract effect excludes failed subjects, so the user must explicitly retry.
      setFailedSubjectIds((prev) => (prev.includes(subject.id) ? prev : [...prev, subject.id]));
    } finally {
      extractingRef.current = false;
      setExtractingSubjectIds((prev) => prev.filter((id) => id !== subject.id));
    }
  };

  const handleRetryExtraction = (subject: EditalSubject) => {
    handleAutoExtract(subject);
  };

  const toggleTopicCompletion = (subjectId: string, topic: string) => {
    const updatedSubjects = config.subjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      const currentCompleted = sub.completedTopics || [];
      const isCompleted = currentCompleted.includes(topic);
      const newCompleted = isCompleted ? currentCompleted.filter((t) => t !== topic) : [...currentCompleted, topic];

      if (onTopicComplete) {
        onTopicComplete(topic, sub.name, !isCompleted);
      }

      return { ...sub, completedTopics: newCompleted };
    });
    onUpdate({ ...config, subjects: updatedSubjects });
  };

  const addManualTopic = (subjectId: string) => {
    if (!newTopicName.trim()) return;
    const updatedSubjects = config.subjects.map((s) => {
      if (s.id !== subjectId) return s;
      return { ...s, topics: [...s.topics, newTopicName.trim()] };
    });
    onUpdate({ ...config, subjects: updatedSubjects });
    setNewTopicName('');
    setShowAddTopic(null);
  };

  const removeTopic = (subjectId: string, topic: string) => {
    const updatedSubjects = config.subjects.map((s) => {
      if (s.id !== subjectId) return s;
      return {
        ...s,
        topics: s.topics.filter((t) => t !== topic),
        completedTopics: s.completedTopics?.filter((t) => t !== topic),
      };
    });
    onUpdate({ ...config, subjects: updatedSubjects });
  };

  const saveEditedTopic = () => {
    if (!editingTopic || !editingTopic.newTopic.trim()) return;
    const updatedSubjects = config.subjects.map((s) => {
      if (s.id !== editingTopic.subjectId) return s;
      return {
        ...s,
        topics: s.topics.map((t) => (t === editingTopic.oldTopic ? editingTopic.newTopic.trim() : t)),
        completedTopics: s.completedTopics?.map((t) => (t === editingTopic.oldTopic ? editingTopic.newTopic.trim() : t)),
      };
    });
    onUpdate({ ...config, subjects: updatedSubjects });
    setEditingTopic(null);
  };

  const calculateDaysLeft = () => {
    if (!config.examDate) return 0;
    const diff = new Date(config.examDate).getTime() - new Date().getTime();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  };

  const daysLeft = calculateDaysLeft();

  return (
    <div className="max-w-6xl mx-auto py-10 px-4">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-12">
        <div>
          <button onClick={onBack} className="min-h-[44px] text-gray-400 dark:text-creme-apagado font-bold uppercase text-xs tracking-widest flex items-center gap-2 hover:text-[#473c33] transition-colors mb-2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" />
            </svg>
            Voltar
          </button>
          <div className="flex items-center gap-4">
            {studyProfile === 'FACULDADE' ? (
              <h1 className="font-logo text-4xl uppercase leading-none">
                GRADE <span className="text-[#fec868]">CURRICULAR</span>
              </h1>
            ) : (
              <h1 className="font-logo text-4xl uppercase leading-none">
                MODO <span className="text-[#fec868]">EDITAL</span>
              </h1>
            )}
            <span className="bg-[#fec868] text-white px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-widest animate-pulse">Ativo</span>
          </div>
        </div>

        <div className="flex gap-4">
          <button onClick={onSmartRevision} className="group relative flex items-center gap-3 bg-[#473c33] text-white px-8 py-4 rounded-[30px] font-black text-xs uppercase tracking-widest hover:scale-105 active:scale-95 transition-all shadow-xl">
            <div className="w-8 h-8 bg-[#fec868] rounded-xl flex items-center justify-center group-hover:bg-[#fed386] group-hover:text-[#473c33] transition-all">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>
            SISTEMA DE REVISÃO
            <div className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full border-2 border-white animate-bounce"></div>
          </button>
          <div className="bg-white p-4 rounded-3xl border border-gray-100 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center font-black text-xl tabular-nums">{daysLeft}</div>
            <div>
              <p className="text-[11px] font-black text-gray-400 dark:text-creme-apagado uppercase tracking-widest leading-none">Dias para</p>
              <p className="text-xs font-black uppercase leading-none mt-1">{studyProfile === 'FACULDADE' ? 'Finais / Fim' : 'A Prova'}</p>
            </div>
          </div>
          <button onClick={() => setConfirmDisable(true)} className="bg-gray-100 text-gray-400 dark:text-creme-apagado px-6 py-4 rounded-3xl font-black text-xs uppercase tracking-widest hover:bg-red-50 hover:text-red-500 transition-all">
            Desativar
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        {/* Sidebar Subject List */}
        <div className="lg:col-span-1 space-y-3">
          <p className="text-[11px] font-black text-gray-400 dark:text-creme-apagado uppercase tracking-widest ml-4 mb-4 text-left">Navegação</p>

          <button onClick={() => setActiveSubjectId(null)} className={`w-full text-left p-5 rounded-[25px] font-black uppercase transition-all border-2 ${activeSubjectId === null ? 'bg-[#fec868] border-[#fec868] text-white shadow-xl shadow-[#fff0d5]/60 dark:shadow-black/30' : 'bg-white border-transparent text-gray-400 dark:text-creme-apagado hover:bg-gray-50'}`}>
            <div className="flex items-center gap-3">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 6h16M4 10h16M4 14h16M4 18h16" />
              </svg>
              <span className="text-sm">Visão Geral</span>
            </div>
          </button>

          <div className="pt-4 border-t border-gray-100 mt-4">
            <p className="text-[11px] font-black text-gray-400 dark:text-creme-apagado uppercase tracking-widest ml-4 mb-4 text-left">Disciplinas</p>
            {config.subjects.map((subject) => {
              const completedCount = subject.completedTopics?.length || 0;
              const totalCount = subject.topics.length;
              const progressPercentage = totalCount > 0 ? (completedCount / totalCount) * 100 : 0;
              return (
                <button key={subject.id} onClick={() => setActiveSubjectId(subject.id)} className={`w-full text-left p-5 rounded-[25px] font-black uppercase transition-all border-2 mb-2 ${activeSubjectId === subject.id ? 'bg-[#fec868] border-[#fec868] text-white shadow-xl shadow-[#fff0d5]/60 dark:shadow-black/30' : 'bg-white border-transparent text-gray-400 dark:text-creme-apagado hover:bg-gray-50'}`}>
                  <div className="flex justify-between items-center mb-3">
                    <div className="flex items-center gap-2 truncate">
                      <span className="text-sm truncate">{subject.name}</span>
                      {extractingSubjectIds.includes(subject.id) && <div className="w-2 h-2 bg-[#fed386] rounded-full animate-pulse shadow-sm shadow-[#fed386]/60 dark:shadow-black/30"></div>}
                      {failedSubjectIds.includes(subject.id) && <div title="Falha ao mapear tópicos" className="w-2 h-2 bg-red-500 rounded-full shadow-sm shadow-red-500"></div>}
                    </div>
                    <span className={`text-[11px] tracking-widest shrink-0 ${activeSubjectId === subject.id ? 'text-[#ffe6b9]' : 'text-gray-300'}`}>
                      {completedCount}/{totalCount}
                    </span>
                  </div>
                  <div className={`w-full h-1.5 rounded-full overflow-hidden ${activeSubjectId === subject.id ? 'bg-[#ffb22a]' : 'bg-gray-100'}`}>
                    <div className={`h-full transition-all duration-700 ${activeSubjectId === subject.id ? 'bg-white' : 'bg-[#fecc73]'}`} style={{ width: `${progressPercentage}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Content Area */}
        <div className="lg:col-span-3">
          <div className="bg-white rounded-[50px] p-10 shadow-xl border border-gray-100 min-h-[600px] relative">
            {extractingSubjectIds.includes(activeSubjectId || '') && (
              <div className="absolute inset-0 bg-white/80 backdrop-blur-sm flex items-center justify-center z-10 rounded-[50px]">
                <LoadingFish message="O Peixe está mapeando esta matéria..." submessage="Transformando texto bruto em tópicos estratégicos" />
              </div>
            )}

            {activeSubject ? (
              <div className="space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
                <div className="flex justify-between items-start border-b border-gray-100 pb-8 text-left">
                  <div className="flex-1">
                    <h2 className="text-3xl font-black uppercase tracking-tighter text-[#fec868]">{activeSubject.name}</h2>
                    <p className="text-gray-400 dark:text-creme-apagado font-bold text-xs mt-2 uppercase tracking-widest">Selecione um tópico para estudar ou gerencie sua lista</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setIsEditing(!isEditing)} className={`px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest transition-all ${isEditing ? 'bg-[#fdad74] text-white' : 'bg-gray-100 text-gray-400 dark:text-creme-apagado hover:bg-gray-200 hover:text-[#473c33]'}`}>
                      {isEditing ? 'Finalizar Edição' : 'Editar Lista'}
                    </button>
                    <button onClick={() => setShowAddTopic({ subjectId: activeSubject.id })} className="bg-[#fec868] text-white px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest hover:scale-105 active:scale-95 transition-all shadow-lg shadow-[#ffe6b9]/60 dark:shadow-black/30">
                      + Novo Tópico
                    </button>
                  </div>
                </div>

                {showAddTopic && (
                  <div className="bg-[#fff6e8]/50 p-6 rounded-[30px] border-2 border-[#fff0d5] animate-in fade-in slide-in-from-top-4 duration-300">
                    <h4 className="text-[11px] font-black text-[#fec868] uppercase tracking-widest mb-4 text-left">Novo Tópico em {activeSubject.name}</h4>
                    <div className="flex gap-4">
                      <input autoFocus value={newTopicName} onChange={(e) => setNewTopicName(e.target.value)} placeholder="Ex: Teoria da Relatividade Geral" className="flex-1 bg-white border border-[#ffe6b9] rounded-2xl px-6 py-4 font-bold focus:outline-none focus:ring-2 focus:ring-[#fecc73]" />
                      <div className="flex gap-2">
                        <button onClick={() => setShowAddTopic(null)} className="px-6 py-4 bg-white text-gray-400 dark:text-creme-apagado font-black rounded-2xl uppercase text-[11px] tracking-widest hover:bg-gray-100 transition-all">
                          Cancelar
                        </button>
                        <button onClick={() => addManualTopic(activeSubject.id)} className="px-8 py-4 bg-[#fec868] text-white font-black rounded-2xl uppercase text-[11px] tracking-widest hover:scale-105 active:scale-95 transition-all">
                          Adicionar
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {activeSubject.topics.map((topic, i) => {
                    const isCompleted = activeSubject.completedTopics?.includes(topic);
                    return (
                      <div key={i} className={`group p-6 rounded-[30px] border-2 text-left transition-all relative ${isCompleted ? 'border-[#e9efda] bg-[#f4f7ec]/30 hover:border-[#dae4bf]' : 'border-gray-50 bg-gray-50/30 hover:border-[#ffe6b9] hover:bg-white hover:shadow-lg'}`}>
                        <div className="flex items-start gap-4">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleTopicCompletion(activeSubject.id, topic);
                            }}
                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs shrink-0 transition-all ${isCompleted ? 'bg-[#b1c77b] text-white border-transparent' : 'bg-white border-2 border-[#fff0d5] text-[#fec868] hover:bg-[#fff6e8]'}`}
                          >
                            {isCompleted ? (
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                              </svg>
                            ) : (
                              i + 1
                            )}
                          </button>

                          <div
                            className="flex-1 cursor-pointer"
                            onClick={() =>
                              !isEditing &&
                              setSelectedTopic({
                                subject: activeSubject.name,
                                topic,
                              })
                            }
                          >
                            {editingTopic?.oldTopic === topic && editingTopic.subjectId === activeSubject.id ? (
                              <div className="flex gap-2 w-full" onClick={(e) => e.stopPropagation()}>
                                <input
                                  autoFocus
                                  value={editingTopic.newTopic}
                                  onChange={(e) =>
                                    setEditingTopic({
                                      ...editingTopic,
                                      newTopic: e.target.value,
                                    })
                                  }
                                  className="flex-1 bg-white border-2 border-[#fed386] rounded-xl px-4 py-1 font-bold text-sm"
                                />
                                <button onClick={saveEditedTopic} className="text-[#b1c77b] hover:scale-110 px-1">
                                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                                  </svg>
                                </button>
                                <button onClick={() => setEditingTopic(null)} className="text-red-500 hover:scale-110 px-1">
                                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M6 18L18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              </div>
                            ) : (
                              <p className={`font-bold leading-tight ${isCompleted ? 'text-[#799339] line-through opacity-70' : 'text-gray-700 dark:text-creme-fraco group-hover:text-[#fec868]'}`}>{topic}</p>
                            )}
                          </div>

                          {isEditing && (
                            <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                              <button
                                onClick={() =>
                                  setEditingTopic({
                                    subjectId: activeSubject.id,
                                    oldTopic: topic,
                                    newTopic: topic,
                                  })
                                }
                                aria-label={`Editar tópico ${topic}`}
                                title="Editar tópico"
                                className="text-[#fed386] hover:text-[#fec868] p-1"
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                </svg>
                              </button>
                              <button onClick={() => setPendingDelete({ subjectId: activeSubject.id, topic })} aria-label={`Excluir tópico ${topic}`} title="Excluir tópico" className="text-red-300 hover:text-red-500 p-1">
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {activeSubject.topics.length === 0 && !extractingSubjectIds.includes(activeSubject.id) && failedSubjectIds.includes(activeSubject.id) && (
                  <div className="flex flex-col items-center justify-center h-96 text-center space-y-4">
                    <div className="text-5xl opacity-40">⚠️</div>
                    <p className="text-red-400 font-bold max-w-xs">Não foi possível mapear os tópicos deste conteúdo automaticamente.</p>
                    <button onClick={() => handleRetryExtraction(activeSubject)} className="bg-red-500 text-white px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:scale-105 active:scale-95 transition-all shadow-lg shadow-red-200">
                      Tentar Novamente
                    </button>
                  </div>
                )}

                {activeSubject.topics.length === 0 && !isExtracting && !failedSubjectIds.includes(activeSubject.id) && (
                  <div className="flex flex-col items-center justify-center h-96 text-center space-y-4">
                    <div className="text-5xl opacity-20">📖</div>
                    {activeSubject.content.trim() ? (
                      <>
                        <p className="text-gray-400 dark:text-creme-apagado font-bold max-w-xs">Esta matéria ainda não tem tópicos. Você pode mapeá-los com IA a partir do conteúdo informado.</p>
                        <button onClick={() => handleRetryExtraction(activeSubject)} className="bg-[#fec868] text-white px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:scale-105 active:scale-95 transition-all">
                          Mapear tópicos com IA
                        </button>
                      </>
                    ) : (
                      <p className="text-gray-400 dark:text-creme-apagado font-bold max-w-xs">Esta matéria ainda não tem tópicos. Use "Adicionar" para criar os seus próprios tópicos.</p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
                <div className="border-b border-gray-100 pb-8 text-left">
                  <h2 className="text-3xl font-black uppercase tracking-tighter text-[#fec868]">{studyProfile === 'FACULDADE' ? 'Visão Geral da Grade' : 'Visão Geral do Edital'}</h2>
                  <p className="text-gray-400 dark:text-creme-apagado font-bold text-xs mt-2 uppercase tracking-widest">{studyProfile === 'FACULDADE' ? 'Acompanhe seu progresso em todas as disciplinas do período' : 'Acompanhe seu progresso em todas as disciplinas'}</p>
                </div>

                <div className="space-y-12">
                  {config.subjects.map((subject) => {
                    const completedCount = subject.completedTopics?.length || 0;
                    const totalCount = subject.topics.length;
                    const progressPercentage = totalCount > 0 ? (completedCount / totalCount) * 100 : 0;

                    return (
                      <div key={subject.id} className="space-y-6">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <h3 className="text-xl font-black uppercase tracking-tighter text-gray-800 dark:text-creme">{subject.name}</h3>
                          <div className="flex items-center gap-4 flex-1 max-w-md">
                            <div className="flex-1 h-3 bg-gray-100 rounded-full overflow-hidden border border-gray-50">
                              <div className="h-full bg-[#fecc73] transition-all duration-1000" style={{ width: `${progressPercentage}%` }} />
                            </div>
                            <span className="text-xs font-black tabular-nums text-gray-400 dark:text-creme-apagado min-w-[50px]">{Math.round(progressPercentage)}%</span>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {subject.topics.map((topic, i) => {
                            const isCompleted = subject.completedTopics?.includes(topic);
                            return (
                              <div key={i} className={`flex items-center gap-3 p-4 rounded-2xl border transition-all ${isCompleted ? 'border-[#e9efda] bg-[#f4f7ec]/20' : 'border-gray-50 bg-gray-50/20'}`}>
                                <button onClick={() => toggleTopicCompletion(subject.id, topic)} className={`w-6 h-6 rounded-lg flex items-center justify-center font-black text-[11px] shrink-0 transition-all ${isCompleted ? 'bg-[#b1c77b] text-white' : 'bg-white border-2 border-gray-100 text-gray-300 hover:border-[#ffe6b9]'}`}>
                                  {isCompleted ? (
                                    <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
                                      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                                    </svg>
                                  ) : null}
                                </button>
                                <p
                                  className={`text-sm font-bold cursor-pointer hover:text-[#fec868] transition-colors ${isCompleted ? 'text-gray-400 line-through' : 'text-gray-600'}`}
                                  onClick={() =>
                                    setSelectedTopic({
                                      subject: subject.name,
                                      topic,
                                    })
                                  }
                                >
                                  {topic}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Topic Action Modal */}
      <AnimatePresence>
        {selectedTopic && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSelectedTopic(null)} className="fixed inset-0 bg-[#473c33]/60 backdrop-blur-md z-[100]" />
            <motion.div initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 25, stiffness: 200 }} className="fixed bottom-0 left-0 right-0 bg-white rounded-t-[60px] p-8 md:p-12 z-[101] shadow-[0_-20px_60px_rgba(0,0,0,0.15)] border-t border-gray-100">
              <div className="max-w-4xl mx-auto">
                <div className="w-12 h-1.5 bg-gray-200 rounded-full mx-auto mb-8"></div>

                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-8 mb-10">
                  <div className="text-left">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="w-2 h-2 rounded-full bg-[#fecc73] animate-pulse"></span>
                      <p className="text-[11px] font-black text-[#fecc73] uppercase tracking-widest leading-none">{selectedTopic.subject}</p>
                    </div>
                    <h3 className="text-3xl font-black uppercase leading-none tracking-tighter">{selectedTopic.topic}</h3>
                  </div>

                  <button onClick={() => setSelectedTopic(null)} className="p-4 bg-gray-50 text-gray-400 dark:text-creme-apagado rounded-2xl hover:bg-gray-100 hover:text-[#473c33] transition-all">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <button
                    onClick={() => {
                      onSelectTopic(selectedTopic.subject, selectedTopic.topic, 'GUIDED_LESSON');
                      setSelectedTopic(null);
                    }}
                    className="group flex flex-col items-center gap-4 p-6 rounded-[30px] bg-[#fec868] text-white font-black uppercase tracking-tighter hover:scale-105 transition-all shadow-xl shadow-[#ffe6b9]/60 dark:shadow-black/30"
                  >
                    <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center group-hover:bg-white group-hover:text-[#fec868] transition-all font-sans">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <span className="text-xs">Aula Guiada IA</span>
                  </button>
                  <button
                    onClick={() => {
                      onSelectTopic(selectedTopic.subject, selectedTopic.topic, 'LESSON');
                      setSelectedTopic(null);
                    }}
                    className="group flex flex-col items-center gap-4 p-6 rounded-[30px] bg-[#fec868] text-white font-black uppercase tracking-tighter hover:scale-105 transition-all shadow-xl shadow-[#ffe6b9]/60 dark:shadow-black/30"
                  >
                    <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center group-hover:bg-white group-hover:text-[#fec868] transition-all font-sans">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253" />
                      </svg>
                    </div>
                    <span className="text-xs">Papo com Peixe</span>
                  </button>
                  <button
                    onClick={() => {
                      onSelectTopic(selectedTopic.subject, selectedTopic.topic, 'QUIZ');
                      setSelectedTopic(null);
                    }}
                    className="group flex flex-col items-center gap-4 p-6 rounded-[30px] bg-[#473c33] text-white font-black uppercase tracking-tighter hover:scale-105 transition-all shadow-xl shadow-gray-200 dark:shadow-black/30"
                  >
                    <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center group-hover:bg-[#fdad74] transition-all font-sans">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2-2z" />
                      </svg>
                    </div>
                    <span className="text-xs">Batalha Quiz</span>
                  </button>
                  <button
                    onClick={() => {
                      onSelectTopic(selectedTopic.subject, selectedTopic.topic, 'FLASHCARDS');
                      setSelectedTopic(null);
                    }}
                    className="group flex flex-col items-center gap-4 p-6 rounded-[30px] bg-[#fed386] text-white font-black uppercase tracking-tighter hover:scale-105 transition-all shadow-xl shadow-[#fff0d5]/60 dark:shadow-black/30"
                  >
                    <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center group-hover:bg-white group-hover:text-[#fec868] transition-all font-sans">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2v-2" />
                      </svg>
                    </div>
                    <span className="text-xs">Ver Flashcards</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {(pendingDelete || confirmDisable) && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#473c33]/60 p-4" role="dialog" aria-modal="true" onKeyDown={(e) => { if (e.key === 'Escape') { setPendingDelete(null); setConfirmDisable(false); } }}>
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-left shadow-2xl">
            <h3 className="text-lg font-black text-[#473c33]">{pendingDelete ? 'Excluir tópico?' : studyProfile === 'FACULDADE' ? 'Desativar a grade?' : 'Desativar o edital?'}</h3>
            <p className="mt-2 text-sm font-medium text-gray-600 dark:text-creme-fraco">
              {pendingDelete ? `"${pendingDelete.topic}" será removido da lista e do seu progresso.` : 'Seus dados são mantidos. Você pode reativar depois na aba inicial, pelo botão "Reativar".'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button autoFocus onClick={() => { setPendingDelete(null); setConfirmDisable(false); }} className="rounded-xl bg-gray-100 px-4 py-2 text-xs font-black uppercase tracking-widest text-gray-600 dark:text-creme-fraco">Cancelar</button>
              <button
                onClick={() => {
                  if (pendingDelete) removeTopic(pendingDelete.subjectId, pendingDelete.topic);
                  else onDisable();
                  setPendingDelete(null);
                  setConfirmDisable(false);
                }}
                className="rounded-xl bg-red-500 px-4 py-2 text-xs font-black uppercase tracking-widest text-white"
              >
                {pendingDelete ? 'Excluir' : 'Desativar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EditalView;
