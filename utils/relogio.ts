/**
 * Contas do relógio de estudo. Ficam fora do App.tsx para poderem ser testadas.
 *
 * O ponto das duas funções é o mesmo: **o relógio de parede manda**, não a quantidade de
 * tiques que o navegador deixou acontecer.
 *
 * Antes o ciclo era um decremento por `setInterval` de 1 s, e o efeito que o criava tinha o
 * próprio contador nas dependências — ou seja, o intervalo era destruído e recriado a cada
 * tique, perdendo a fração já decorrida. Some a isso o estrangulamento de aba em segundo
 * plano (o navegador reduz a um disparo por minuto, ou nenhum) e o cronômetro praticamente
 * congelava: o aluno voltava e ainda faltavam 18 minutos de um ciclo que já tinha acabado.
 */

/** Quanto falta, em segundos, para o prazo. Nunca negativo. */
export const restamSegundos = (terminaEm: number, agora: number): number =>
  Math.max(0, Math.round((terminaEm - agora) / 1000));

/**
 * Minutos de estudo de uma sessão: o que já estava somado das vezes anteriores mais o trecho
 * que está correndo agora. `ligadoDesde` é 0 quando o relógio está parado.
 *
 * Arredonda, com piso de 1 e teto na duração do bloco: uma sessão que terminou vale pelo menos
 * um minuto no histórico, nunca zero, e no máximo o bloco que o aluno marcou. É este número
 * que vai para o histórico — antes ia `25` fixo, então quem estudava em blocos de 50 minutos
 * tinha metade registrada, e o RITMO e os gráficos, que leem o histórico, saíam errados junto.
 */
export const minutosEstudados = (estudadoMs: number, ligadoDesde: number, agora: number, tetoMs = Infinity): number => {
  const corrido = estudadoMs + (ligadoDesde ? Math.max(0, agora - ligadoDesde) : 0);
  // `tetoMs` é a duração do bloco que o aluno marcou, e existe por causa da aba escondida: o
  // app só percebe que o prazo venceu quando a aba volta, e isso pode levar horas (basta
  // fechar a tampa do laptop com a aba aberta). Sem o teto, um pomodoro de 50 minutos
  // deixado dormindo a noite inteira entraria no histórico como oito horas de estudo.
  // Ninguém completa mais do que o bloco que marcou.
  return Math.max(1, Math.round(Math.min(corrido, tetoMs) / 60_000));
};
