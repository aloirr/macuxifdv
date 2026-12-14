// Somente o estado visual da IA é fictício. A rota real exige autenticação,
// licença e perfil. Não há provedor, geração de orçamento ou telemetria.
const negar = async () => { throw Error('Execução de IA indisponível no ensaio visual.'); };

export const adaptadoresBloqueados = Object.fromEntries(['claude', 'chatgpt', 'gemini'].map(provedor => [
  provedor, { provedor, testarConexao: negar, executarTurno: negar, gerarResumoExecutivo: negar, transcreverAudioEmMemoria: negar },
]));

export function fonteIaVisual(perfil, podeCriar) {
  const disponivel = podeCriar === true && ['vendedor', 'gerente', 'supervisor'].includes(perfil);
  return {
    obterStatus: async () => ({
      disponivel, habilitado_empresa: disponivel, provedor_configurado: disponivel,
      usado_mes: 0, limite_mes: disponivel ? 300 : 0,
    }),
    obterContexto: negar,
    registrarTelemetria: negar,
    marcarConversao: negar,
  };
}
