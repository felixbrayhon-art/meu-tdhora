import React from 'react';

const formatStamp = (iso: string) => {
  try {
    const d = new Date(iso);
    const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `${date} ${time}`;
  } catch {
    return iso;
  }
};

/** Mostra o carimbo na tela só quando alguém pede: `?build` na URL ou
 *  `localStorage.tdh_build = '1'`. Fora disso ele some da interface. */
const querMostrar = () => {
  try {
    if (new URLSearchParams(window.location.search).has('build')) return true;
    return window.localStorage.getItem('tdh_build') === '1';
  } catch {
    return false;
  }
};

/* O carimbo de build existe para conferir se o service worker entregou o pacote
 * novo. Isso é trabalho de quem publica, não informação para quem estuda: na
 * tela ele era uma etiqueta fixa no canto, em 2,17:1 de contraste, cinza sobre
 * o app inteiro. Agora o carimbo vai para onde dá para conferir sem poluir —
 * o atributo `data-build` no <html> e uma linha no console — e só volta a
 * aparecer quando a URL traz `?build` ou o navegador guarda tdh_build=1. */
const BuildTag: React.FC = () => {
  const stamp = formatStamp(__BUILD_STAMP__);
  const [visivel, setVisivel] = React.useState(false);

  React.useEffect(() => {
    document.documentElement.dataset.build = __BUILD_STAMP__;
    setVisivel(querMostrar());
  }, []);

  if (!visivel) return null;

  return (
    <div className="fixed bottom-1 left-1 z-[9999] rounded-lg bg-[#42251d] px-2 py-0.5 font-mono text-xs tracking-tight text-[#f0e89f] pointer-events-none select-none">
      build {stamp}
    </div>
  );
};

export default BuildTag;
