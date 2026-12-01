// Stub do harness: `api()` responde com os dados de entrada.tsx; a sessão é de uma pessoa autenticada (fuso de Manaus).
type Chamada = (caminho: string, opcoes?: { method?: string; body?: unknown; query?: Record<string, string> }) => Promise<unknown>;
export const respostas: { chamar: Chamada } = { chamar: async () => ({}) };
export const api: Chamada = (caminho, opcoes) => respostas.chamar(caminho, opcoes);
export const useSession = <T,>(): { status: string; user: T } => ({ status: 'authenticated', user: { fuso: 'America/Manaus' } as T });
export const downloadBlob = (): void => {};
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : 'Erro');
