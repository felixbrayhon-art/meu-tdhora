import React, { Suspense } from 'react';
import { lazyWithRetry } from '../utils/lazyWithRetry';

/**
 * O editor de texto rico, carregado só quando aparece na tela.
 *
 * Ele pesa 372 KB — o segundo maior arquivo do app, depois do pacote de
 * entrada — e vinha por importação estática em três das telas mais usadas:
 * Flashcards, QuizPlayer e TDHQuestões. Medido na página publicada, abrir os
 * Flashcards baixava os 372 KB mesmo que o aluno só fosse revisar cartões.
 *
 * Mas ele só serve para quem está ESCREVENDO: criar um cartão, comentar uma
 * questão, montar uma questão à mão. Quem só estuda nunca precisa dele.
 *
 * Este embrulho existe para os três lugares continuarem escrevendo
 * `<RichTextEditor …/>` sem cada um ter de montar o seu Suspense.
 */
const Editor = lazyWithRetry(() =>
  import('./RichTextEditor').then((m) => ({ default: m.RichTextEditor })),
);

interface RichTextEditorProps {
  content: string;
  onChange: (html: string) => void;
  fontSize?: number;
}

/** Caixa do tamanho aproximado do editor, para a tela não dar um pulo quando ele chega. */
const Esperando: React.FC = () => (
  <div
    aria-hidden="true"
    className="min-h-[120px] w-full animate-pulse rounded-xl border border-[#e9e0d4] bg-[#f7f3ed] dark:border-white/10 dark:bg-white/5"
  />
);

export const RichTextEditor: React.FC<RichTextEditorProps> = (props) => (
  <Suspense fallback={<Esperando />}>
    <Editor {...props} />
  </Suspense>
);

export default RichTextEditor;
