import React from 'react';
import { UserStats } from '../types';
import FishLogo from './FishLogo';

interface HeaderProps {
  stats: UserStats;
  onLogoClick: () => void;
  isAIEnabled: boolean;
  isDarkMode: boolean;
  compact?: boolean;
  /** Quando definido, mostra o botão de menu (só onde a barra lateral está oculta). */
  onMenuClick?: () => void;
}

const Header: React.FC<HeaderProps> = ({ stats, onLogoClick, isAIEnabled, isDarkMode, compact = false, onMenuClick }) => {
  return (
    <header className={`${compact ? '' : 'app-header-pattern '}relative isolate overflow-hidden bg-white dark:bg-[#272019] border-b border-gray-100 dark:border-white/[0.06] ${compact ? 'py-2' : 'py-4'} px-6 flex items-center justify-between sticky top-0 z-50 shadow-sm dark:shadow-none`}>
      <div className="relative z-10 flex items-center gap-3 lg:gap-8">
        {onMenuClick && (
          <button
            type="button"
            onClick={onMenuClick}
            aria-label="Abrir menu"
            title="Abrir menu"
            className="lg:hidden flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#473c33] text-[#fdfbf7] dark:bg-[#d9772b] shadow-md active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ec6300]"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
        )}
        <button onClick={onLogoClick} className="hover:opacity-80 transition-opacity active:scale-95 shrink-0" title="Ir para o Hub">
          <FishLogo days={stats.totalDaysStudied} darkBg={isDarkMode} className="scale-75 md:scale-90 lg:scale-100 origin-left" />
        </button>
      </div>

      {/* Eram três pílulas do mesmo tamanho, peso e laranja: DIAS, RITMO e o
          estado da IA. Lado a lado com a marca, as quatro coisas disputavam o
          cabeçalho e nenhuma vencia. Agora os números do aluno moram num grupo
          só, em voz baixa — o número pesa, o rótulo não — e o estado da IA,
          que é aviso de sistema e não conquista, virou um ponto com legenda. */}
      <div className="relative z-10 flex items-center gap-4">
        <div className="hidden min-[440px]:flex items-center gap-3 rounded-full bg-[#fff6e8] px-3 py-1.5 dark:bg-[#523126]">
          <p className="flex items-baseline gap-1.5" title={`Dias estendidos: ${stats.totalDaysStudied}`}>
            <span className="text-sm font-bold leading-none text-[#a83100] dark:text-[#f0e89f]">{stats.totalDaysStudied}</span>
            <span className="text-xs font-medium leading-none text-[#705a4d] dark:text-[#c9ad96]">dias</span>
          </p>
          <span aria-hidden="true" className="h-3 w-px bg-[#e4d4bd] dark:bg-white/15" />
          <p className="flex items-baseline gap-1.5" title={`Ritmo: ${stats.streak} dias seguidos`}>
            <span className="text-sm font-bold leading-none text-[#a83100] dark:text-[#f0e89f]">{stats.streak}</span>
            <span className="text-xs font-medium leading-none text-[#705a4d] dark:text-[#c9ad96]">seguidos</span>
          </p>
        </div>

        <p className="hidden md:flex items-center gap-1.5" title={isAIEnabled ? 'IA ativa' : 'IA desativada'}>
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${isAIEnabled ? 'bg-[#fb4d00] dark:bg-[#f0e89f]' : 'bg-[#a89680]'}`} />
          <span className="text-xs font-medium leading-none text-[#705a4d] dark:text-[#c9ad96]">IA</span>
          <span className="sr-only">{isAIEnabled ? 'ativa' : 'desativada'}</span>
        </p>
      </div>
    </header>
  );
};

export default Header;
