import React, { useEffect, useState } from 'react';
import { faltaParaSair, podeSairDaAbertura } from '../utils/aberturaDoApp';

interface SplashScreenProps {
  onComplete: () => void;
  /** O app terminou de inicializar e já pode aparecer. */
  pronto: boolean;
}

const SPLASH_TITLE = 'ToDAHora';

const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete, pronto }) => {
  const [isVisible, setIsVisible] = useState(true);

  // A abertura cobre o carregamento; não o estende. Antes eram 5.000 ms fixos
  // mais 700 ms de saída, em toda abertura — e para quem não entra com conta o
  // app já estava pronto em milissegundos. Agora ela sai assim que o app está
  // de pé, com um mínimo curto para a marca não piscar, e um teto para uma
  // inicialização emperrada não prender ninguém no logo.
  useEffect(() => {
    const menosMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const inicio = Date.now();
    let saiuJa = false;
    const sair = () => {
      if (saiuJa) return;
      saiuJa = true;
      setIsVisible(false);
      window.setTimeout(onComplete, menosMovimento ? 150 : 400);
    };
    let agendado = 0;
    const conferir = () => {
      const estado = { decorridoMs: Date.now() - inicio, pronto, menosMovimento };
      if (podeSairDaAbertura(estado)) return sair();
      agendado = window.setTimeout(conferir, Math.max(50, faltaParaSair(estado)));
    };
    conferir();
    return () => window.clearTimeout(agendado);
  }, [onComplete, pronto]);

  return (
    <div
      className={`splash-screen fixed inset-0 z-[100] flex items-center justify-center overflow-hidden px-6 transition-opacity duration-700 ${isVisible ? 'opacity-100' : 'opacity-0'}`}
      role="status"
      aria-label="Carregando ToDAHora"
    >
      <div className="splash-screen__glow splash-screen__glow--left" aria-hidden="true" />
      <div className="splash-screen__glow splash-screen__glow--right" aria-hidden="true" />

      <div className="splash-screen__content flex flex-col items-center text-center">
        <div className="splash-wordmark" aria-label="ToDAHora">
          <h1 className="splash-wordmark__title" aria-hidden="true">
            {Array.from(SPLASH_TITLE).map((character, index) => (
              <span
                key={`${character}-${index}`}
                className={`splash-wordmark__letter splash-wordmark__letter--${[0, 2, 3, 4].includes(index) ? 'gold' : 'orange'}`}
                style={{
                  '--splash-delay': `${1.55 + index * 0.055}s`,
                  '--splash-from': `${-0.38 * (index + 1)}em`,
                } as React.CSSProperties}
              >
                {character}
              </span>
            ))}
            <span className="splash-wordmark__suffix">estude</span>
          </h1>

          <div className="splash-orb" aria-hidden="true">
            <div className="splash-orb__inner">
              <svg className="splash-orb__wave splash-orb__wave--back" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
                <path d="M799.09 90c-80.714 0-79.621-90-200-90-120.377 0-118.607 90-200 90-81.391 0-81.215-90-200-90C80.308 0 78.68 89.29-.91 90v510h800V90z" />
              </svg>
              <svg className="splash-orb__wave splash-orb__wave--front" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
                <path d="M799.09 90c-80.714 0-79.621-90-200-90-120.377 0-118.607 90-200 90-81.391 0-81.215-90-200-90C80.308 0 78.68 89.29-.91 90v510h800V90z" />
              </svg>
            </div>
          </div>
        </div>

        <p className="splash-screen__tagline mt-8 text-[10px] font-extrabold uppercase tracking-[0.42em] sm:text-xs">
          Seu foco, no seu ritmo
        </p>

        <div className="splash-screen__progress mt-8 h-1 w-44 overflow-hidden rounded-full" aria-hidden="true">
          <span className="splash-screen__progress-fill block h-full rounded-full" />
        </div>
      </div>
    </div>
  );
};

export default SplashScreen;
