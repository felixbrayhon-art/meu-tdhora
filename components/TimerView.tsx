import React, { useState } from 'react';
import { TimerMode } from '../types';

interface TimerViewProps {
  isActive: boolean;
  setIsActive: (a: boolean) => void;
  seconds: number;
  setSeconds: (s: number) => void;
  mode: TimerMode;
  onBack: () => void;
  onComplete: () => void;
}

const TimerView: React.FC<TimerViewProps> = ({ isActive, setIsActive, seconds, setSeconds, mode, onBack, onComplete }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editError, setEditError] = useState('');
  const [tempMinutes, setTempMinutes] = useState(Math.floor(seconds / 60).toString());

  const formatTime = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleEditConfirm = () => {
    const raw = tempMinutes.trim();
    const val = Number(raw);
    if (raw === '' || !Number.isInteger(val) || val < 1 || val > 180) {
      setEditError('Digite um número inteiro de minutos entre 1 e 180.');
      return;
    }
    setSeconds(val * 60);
    try { localStorage.setItem(`tdh_timer_minutes_${mode}`, String(val)); } catch { /* sem armazenamento */ }
    setEditError('');
    setIsEditing(false);
  };

  const isEmergency = mode === TimerMode.EMERGENCY;
  const themeColor = isEmergency ? 'bg-[#fdad74]' : 'bg-[#fed386]';
  const label = isEmergency ? 'MODO QUEBRA-INÉRCIA' : 'MODO FOCO PROFUNDO';

  return (
    <div className="animate-in fade-in zoom-in-95 duration-500 flex flex-col items-center py-10">
      <div className="w-full flex justify-between items-center mb-8">
        <button onClick={onBack} className="min-h-[44px] text-gray-400 font-bold uppercase text-xs tracking-widest flex items-center gap-2 hover:text-gray-600 transition-colors">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M15 19l-7-7 7-7" />
          </svg>
          VOLTAR
        </button>
        <div className={`px-4 py-2 rounded-full font-black text-[11px] tracking-widest uppercase ${isEmergency ? 'bg-[#fff1e8] text-[#fda769]' : 'bg-[#fff6e8] text-[#fec868]'}`}>{label}</div>
      </div>

      <div className="bg-white rounded-[60px] w-full max-w-2xl p-16 flex flex-col items-center border border-gray-100 shadow-2xl relative">
        {!isActive && !isEditing && (
          <button onClick={() => setIsEditing(true)} className="absolute top-8 right-12 flex items-center gap-2 text-[11px] font-black text-gray-300 hover:text-[#fecc73] uppercase tracking-widest transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
            EDITAR TEMPO
          </button>
        )}

        <div className="relative group">
          {isEditing ? (
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-4">
                <input autoFocus type="number" value={tempMinutes} onChange={(e) => { setTempMinutes(e.target.value); setEditError(''); }} onBlur={() => { if (tempMinutes.trim() !== '' && !editError) handleEditConfirm(); }} onKeyDown={(e) => { if (e.key === 'Enter') handleEditConfirm(); if (e.key === 'Escape') { setEditError(''); setIsEditing(false); } }} aria-invalid={!!editError} aria-label="Duração em minutos" min={1} max={180} className="text-[100px] md:text-[140px] font-black text-center bg-gray-50 rounded-[40px] w-48 md:w-80 outline-none border-4 border-[#ffe6b9] tabular-nums" />
                <span className="text-2xl font-black text-gray-300">MIN</span>
              </div>
              {editError ? <p role="alert" className="mt-4 text-xs font-bold text-red-600">{editError}</p> : <p className="mt-4 text-[11px] font-black text-[#fecc73] uppercase tracking-widest">ENTER PARA CONFIRMAR (1 a 180 min)</p>}
            </div>
          ) : (
            <button type="button" disabled={isActive} aria-label={`Editar duração do timer: ${formatTime(seconds)}`} className={`text-[110px] md:text-[150px] font-black leading-none tracking-tighter tabular-nums transition-all disabled:cursor-default ${!isActive ? 'cursor-pointer hover:scale-105 hover:text-[#fecc73] focus-visible:outline-4 focus-visible:outline-[#fecc73]' : ''}`} onClick={() => setIsEditing(true)}>
              {formatTime(seconds)}
            </button>
          )}
        </div>

        <div className="flex items-center gap-8 mt-16">
          <button
            onClick={() => {
              if (!isEditing) setIsActive(!isActive);
            }}
            aria-label={isActive ? 'Pausar cronômetro' : 'Iniciar cronômetro'}
            className={`w-28 h-28 rounded-[40px] text-white flex items-center justify-center shadow-2xl transition-all hover:scale-105 active:scale-95 ${isEditing ? 'bg-gray-200 cursor-not-allowed' : themeColor}`}
          >
            {isActive ? (
              <svg className="w-12 h-12" fill="currentColor" viewBox="0 0 24 24">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            ) : (
              <svg className="w-12 h-12 ml-2" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>

          <button
            onClick={() => {
              setIsActive(false);
              setSeconds(isEmergency ? 300 : 1500);
            }}
            className="w-20 h-20 rounded-[35px] bg-gray-50 text-gray-300 flex items-center justify-center transition-all hover:bg-gray-100 hover:text-red-400"
            title="Resetar"
          >
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>

      <div className="mt-12 max-w-md text-center">
        <p className="text-gray-400 dark:text-creme-apagado text-sm font-medium ">{isActive ? 'O cronômetro continua rodando enquanto você navega pelo app.' : 'Clique no tempo para ajustar a duração.'}</p>
      </div>
    </div>
  );
};

export default TimerView;
