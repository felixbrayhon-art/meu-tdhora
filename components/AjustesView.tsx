import React from 'react';
import { Ajustes, MAX_ESCALA, MAX_FOCO, MIN_ESCALA, MIN_FOCO, PADRAO, PASSO_ESCALA, emPorcento } from '../utils/ajustes';

// A mesma paleta de folha das outras telas (MaterialsManager, Aula Viva), para
// os Ajustes não parecerem uma janela de outro app.
const INK = 'text-[#473c33] dark:text-[#f4ebdd]';
const MUTED = 'text-[#8f8375] dark:text-[#a89680]';
const CARD = 'bg-white dark:bg-[#2d2e27]';
const RULE = 'border-[#e9e0d4] dark:border-white/10';

interface AjustesViewProps {
  ajustes: Ajustes;
  onChange: (mudanca: Partial<Ajustes>) => void;
  onBack: () => void;
}

const Secao: React.FC<{ titulo: string; descricao: string; children: React.ReactNode }> = ({ titulo, descricao, children }) => (
  <section className={`rounded-[28px] border ${RULE} ${CARD} p-5 sm:p-6`}>
    <h2 className={`text-sm font-black uppercase tracking-widest ${INK}`}>{titulo}</h2>
    <p className={`mt-1 text-xs font-semibold ${MUTED}`}>{descricao}</p>
    <div className="mt-5 space-y-4">{children}</div>
  </section>
);

/** Interruptor com o rótulo clicável inteiro: alvo grande, que é o que serve no celular. */
const Chave: React.FC<{ titulo: string; detalhe: string; ligado: boolean; onToggle: (v: boolean) => void }> = ({ titulo, detalhe, ligado, onToggle }) => (
  <label className={`flex cursor-pointer items-start justify-between gap-4 rounded-2xl border ${RULE} px-4 py-3 transition-colors hover:bg-[#f7f3ed] dark:hover:bg-white/5`}>
    <span className="min-w-0">
      <span className={`block text-sm font-bold ${INK}`}>{titulo}</span>
      <span className={`mt-0.5 block text-xs font-semibold ${MUTED}`}>{detalhe}</span>
    </span>
    <input
      type="checkbox"
      checked={ligado}
      onChange={(e) => onToggle(e.target.checked)}
      className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-[#e96f34]"
    />
  </label>
);

const AjustesView: React.FC<AjustesViewProps> = ({ ajustes, onChange, onBack }) => {
  const padraoDeTudo = JSON.stringify(ajustes) === JSON.stringify(PADRAO);

  return (
    <div className="mx-auto w-full max-w-3xl pb-10">
      <div className="mb-6 flex items-center justify-between gap-3">
        <button
          onClick={onBack}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 text-xs font-black uppercase tracking-[0.16em] ${MUTED} transition-colors hover:bg-[#f7f3ed] hover:text-[#473c33] dark:hover:bg-white/5`}
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" /></svg>
          Voltar
        </button>
        <button
          type="button"
          onClick={() => onChange(PADRAO)}
          disabled={padraoDeTudo}
          className={`rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest transition-colors disabled:opacity-40 ${MUTED} hover:bg-[#f7f3ed] hover:text-[#473c33] dark:hover:bg-white/5`}
        >
          Voltar ao padrão
        </button>
      </div>

      <h1 className={`text-3xl font-black uppercase tracking-tighter ${INK}`}>
        A<span className="text-[#e96f34]">justes</span>
      </h1>
      <p className={`mt-1 mb-6 text-sm font-semibold ${MUTED}`}>Tudo aqui vale na hora e fica guardado neste aparelho.</p>

      <div className="space-y-4">
        <Secao titulo="Leitura" descricao="Como o texto das aulas aparece para você.">
          <div className={`rounded-2xl border ${RULE} px-4 py-4`}>
            <div className="flex items-center justify-between gap-4">
              <span className={`text-sm font-bold ${INK}`}>Tamanho do texto das aulas</span>
              <span className={`text-sm font-black tabular-nums ${INK}`}>{emPorcento(ajustes.escalaDaAula)}</span>
            </div>
            <input
              type="range"
              min={MIN_ESCALA}
              max={MAX_ESCALA}
              step={PASSO_ESCALA}
              value={ajustes.escalaDaAula}
              onChange={(e) => onChange({ escalaDaAula: Number(e.target.value) })}
              aria-label="Tamanho do texto das aulas"
              className="mt-3 w-full cursor-pointer accent-[#e96f34]"
            />
            {/* A amostra muda junto: o aluno vê o resultado sem precisar abrir
                uma aula para descobrir se exagerou. */}
            <p
              className={`mt-3 rounded-xl bg-[#f7f3ed] px-4 py-3 dark:bg-white/5 ${INK}`}
              style={{ fontSize: `${ajustes.escalaDaAula}rem`, lineHeight: ajustes.linhasFolgadas ? 1.9 : 1.6 }}
            >
              O poder de polícia restringe direitos individuais em nome do interesse público.
            </p>
          </div>

          <Chave
            titulo="Linhas mais folgadas"
            detalhe="Mais espaço entre as linhas, para o olho não pular de uma para a outra."
            ligado={ajustes.linhasFolgadas}
            onToggle={(v) => onChange({ linhasFolgadas: v })}
          />
        </Secao>

        <Secao titulo="Aparência" descricao="Como o app se apresenta.">
          <Chave
            titulo="Modo escuro"
            detalhe="Fundo escuro no app inteiro."
            ligado={ajustes.modoEscuro}
            onToggle={(v) => onChange({ modoEscuro: v })}
          />
        </Secao>

        <Secao titulo="Estudo" descricao="O que o app faz enquanto você estuda.">
          <Chave
            titulo="Recursos de IA"
            detalhe="Gerar aulas, explicar questões e montar revisões. Desligado, o app funciona só com o que já está salvo."
            ligado={ajustes.iaLigada}
            onToggle={(v) => onChange({ iaLigada: v })}
          />
          <Chave
            titulo="Modo edital"
            detalhe="O app passa a trabalhar em cima do seu conteúdo programático."
            ligado={ajustes.modoEdital}
            onToggle={(v) => onChange({ modoEdital: v })}
          />
          <div className={`rounded-2xl border ${RULE} px-4 py-4`}>
            <div className="flex items-center justify-between gap-4">
              <span className={`text-sm font-bold ${INK}`}>Minutos de um bloco de foco</span>
              <span className={`text-sm font-black tabular-nums ${INK}`}>{ajustes.minutosDeFoco} min</span>
            </div>
            <input
              type="range"
              min={MIN_FOCO}
              max={MAX_FOCO}
              step={5}
              value={ajustes.minutosDeFoco}
              onChange={(e) => onChange({ minutosDeFoco: Number(e.target.value) })}
              aria-label="Minutos de um bloco de foco"
              className="mt-3 w-full cursor-pointer accent-[#e96f34]"
            />
            <p className={`mt-2 text-xs font-semibold ${MUTED}`}>Vale para os blocos que você começar a partir de agora.</p>
          </div>
        </Secao>
      </div>
    </div>
  );
};

export default AjustesView;
