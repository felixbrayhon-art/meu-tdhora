
import React from 'react';

interface FishLogoProps {
  className?: string;
  /** @deprecated The flag mark uses the app's fixed brand palette. */
  primaryColor?: string;
  /** @deprecated The flag mark uses the app's fixed brand palette. */
  secondaryColor?: string;
  iconOnly?: boolean;
  /** Hide the flag icon and show only the "ToDaHORA" wordmark. */
  hideIcon?: boolean;
  /** Kept for compatibility with existing call sites. */
  days?: number;
  /** Set true when rendering on a dark background — dark-tone letters switch to cream for contrast. */
  darkBg?: boolean;
}

// "ToDaHORA" wordmark: T-D-A-H spell the acronym (dark tone), o-O-R-A spell "ORA" (yellow) —
// together the whole word reads "Toda hora" (PT-BR for "all the time"), sharing the H.
// Solid flat colors, no outline/shadow — see the `darkBg` prop for background-adaptive contrast.
const LOGO_LETTERS: { char: string; tone: 'dark' | 'light'; small?: boolean }[] = [
  { char: 'T', tone: 'dark' },
  { char: 'o', tone: 'light', small: true },
  { char: 'D', tone: 'dark' },
  { char: 'A', tone: 'dark' },
  { char: 'H', tone: 'dark' },
  { char: 'O', tone: 'light' },
  { char: 'R', tone: 'light' },
  { char: 'A', tone: 'light' },
];

const FishLogo: React.FC<FishLogoProps> = ({
  className = "",
  iconOnly = false,
  hideIcon = false,
  darkBg = false
}) => {
  return (
    <div className={`flex items-center gap-2 select-none ${className}`}>
      {!hideIcon && (
        <div className="relative w-12 h-12 flex-shrink-0 group flex items-center justify-center">
          <svg
            viewBox="21 0 78 78"
            className="w-full h-auto transform group-hover:scale-110 group-hover:-rotate-3 transition-all duration-500 drop-shadow-[0_4px_6px_rgba(0,0,0,0.1)]"
            role="img"
            aria-label="Bandeira do Brasil nas cores do ToDAHora"
          >
            <circle cx="60" cy="39" r="32" fill="#ed6b2f" />
            <circle cx="60" cy="39" r="26" fill="#628a46" stroke="#eab308" strokeWidth="2.5" />
            <path d="m60 19 31 20-31 20-31-20 31-20Z" fill="#eab308" />
            <circle cx="60" cy="39" r="12" fill="#473c33" />
            <path d="M47 37Q60 31 73 37" fill="none" stroke="#f2efd2" strokeWidth="2.8" strokeLinecap="round" />
          </svg>
        </div>
      )}

      {!iconOnly && (
        <div className="flex items-baseline group cursor-default">
          {LOGO_LETTERS.map((letter, idx) => (
            <span
              key={idx}
              className={`font-logo leading-none ${letter.small ? 'text-2xl' : 'text-4xl'}`}
              // As letras de "ORA" eram #eab308 nos dois fundos. Em cima do
              // papel creme isso dá 1,88 — texto grande precisa de 3 — e o
              // "ORA" sumia ao lado do "TDAH", que tem 10,9. No fundo escuro o
              // amarelo vivo continua: lá ele dá de 6,5 a 7,2. No claro desce
              // um degrau de luminosidade, mesmo matiz: 3,29 no papel mais
              // escuro do app (#f1e9d9, a folha da escolha de perfil) e 3,90
              // no creme do cabeçalho. O losango da bandeira não muda — é
              // figura em cima de verde, não letra em cima de papel.
              style={{
                color: letter.tone === 'dark'
                  ? (darkBg ? '#f2efd2' : '#473c33')
                  : (darkBg ? '#eab308' : '#a07a05'),
              }}
            >
              {letter.char}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export default FishLogo;
