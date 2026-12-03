import { handleAIRequest } from '../../api/ai';
import { runNodeHandler } from '../_lib/nodeAdapter';
import { anexarConsenso, comTempos, withFontes } from '../_lib/fontes';

type Context = Parameters<typeof runNodeHandler>[1] & { env: Record<string, unknown> & { FONTES?: any } };

export const onRequest = async (context: Context) => {
  // As duas metades da espera, medidas separadas: procurar nas fontes (e
  // calcular o consenso) de um lado, o modelo do outro. Sem isto, "a IA está
  // lenta" não tem como virar decisão — as duas se consertam de jeitos opostos.
  const comecou = Date.now();
  const { request, consenso } = await withFontes(context.request, context.env.FONTES);
  const aposFontes = Date.now();
  const resposta = await runNodeHandler(handleAIRequest, { ...context, request });
  const terminou = Date.now();
  return comTempos(anexarConsenso(resposta, consenso), {
    fontes: aposFontes - comecou,
    modelo: terminou - aposFontes,
    total: terminou - comecou,
  });
};
