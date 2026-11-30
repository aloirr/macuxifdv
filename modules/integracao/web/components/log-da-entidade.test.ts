import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** T-0215: leitura da fonte, como o `monitor-page.test.ts` (os testes do módulo rodam em Node, sem DOM). */
const fonte = (arquivo: string) => readFileSync(new URL(arquivo, import.meta.url), 'utf8');

describe('LogDaEntidade e o log do monitor (T-0215, RF-INT-04)', () => {
  const log = fonte('./log-da-entidade.tsx');
  const dialogo = fonte('./historico-dialog.tsx');
  const painel = fonte('./entidades-panel.tsx');

  it('T-0215: o diálogo se chama "Log — <Entidade>", só com o conector no subtítulo (o n de lotes são as linhas da tabela)', () => {
    expect(dialogo).toMatch(/`Log — \$\{ROTULO_ENTIDADE\[linha\.entidade\]\}`/);
    expect(dialogo).not.toMatch(/Histórico —/);
    expect(dialogo).toMatch(/subtitle=\{linha\?\.lotes\[0\]\?\.conector_id\}/);
    expect(dialogo).not.toMatch(/linha\.lotes\.length\} \$\{/);
  });

  it('T-0215: o log lista quando, situação, linhas aceitas de total e com erro, e "Ver erros" por lote com erro', () => {
    const ids = [...dialogo.matchAll(/id: '(\w+)'/g)].map((m) => m[1]);
    expect(ids).toEqual(['recebido', 'falhou', 'situacao', 'linhas', 'comerro', 'acoes']);
    expect(dialogo).toMatch(/titulo: 'Com erro'/);
    expect(dialogo).toMatch(/integracao\.lote\.ver-erros\./);
    expect(dialogo).toMatch(/l\.status === 'falhou' \|\| l\.com_erro > 0/);
  });

  it('T-0215: o BKO e o portal usam o MESMO HistoricoDialog e o MESMO LoteDrawer (uma tabela só)', () => {
    expect(painel).toMatch(/<HistoricoDialog/);
    expect(log).toMatch(/<HistoricoDialog/);
    expect(log).toMatch(/<LoteDrawer/);
    expect(log).toMatch(/<AutorizarReprocessamento \{\.\.\.reprocesso\.autorizacao\} \/>/);
    expect(painel).toMatch(/<AutorizarReprocessamento \{\.\.\.reprocesso\.autorizacao\} \/>/);
  });

  it('T-0215: o log do portal guarda o estado em memória: nada de URL (o portal usa o # e a busca para a aba)', () => {
    expect(log).not.toMatch(/useFiltrosNaUrl|window\.|location|history/);
    expect(log).toMatch(/useState\(''\)/);
  });

  it('T-0215: monta o provider com o cliente recebido e lê o monitor e a linha da entidade', () => {
    expect(log).toMatch(/<ClienteIntegracaoProvider cliente=\{cliente\}>/);
    expect(log).toMatch(/useMonitor\(\)/);
    expect(log).toMatch(/agruparPorEntidade\(lotes\)\.find\(\(l\) => l\.entidade === entidade\)/);
  });

  it('RN-INT-16: reprocessar pelo log usa o mesmo hook de autorização do quadro de entidades', () => {
    expect(log).toMatch(/useReprocessoDeLotes\(lotes, tz, perfil, aoFechar\)/);
    expect(painel).toMatch(/useReprocessoDeLotes\(lotes, tz, perfil\)/);
    expect(painel).not.toMatch(/reprocessarLotes|precisaAutorizador/);
  });
});

describe('useReprocessoDeLotes (RN-INT-15, RN-INT-16)', () => {
  const hook = fonte('./use-reprocesso.ts');

  it('RN-INT-16: sem `lote.reprocessar`, pede a autorização antes de chamar a API', () => {
    expect(hook).toMatch(/podeExecutar\('lote\.reprocessar', perfil\)/);
    expect(hook).toMatch(/if \(!direto\) return setAutorizando\(ids\)/);
  });

  it('RN-INT-16: se a API pedir autorizador no meio do reprocesso, abre a autorização com os lotes que faltam', () => {
    expect(hook).toMatch(/precisaAutorizador\(r\.interrompido\)\) return setAutorizando\(r\.restantes\)/);
  });

  it('T-0215: `aoTerminar` roda no fim do reprocesso direto e quando a autorização fecha ou conclui', () => {
    expect(hook.match(/aoTerminar\?\.\(\)/g)).toHaveLength(3);
  });
});

describe('menu "⋯" da entidade (T-0215)', () => {
  it('T-0215: o menu mostra "Visualizar log", sem "Histórico (n)"', () => {
    const entidades = fonte('../lib/entidades.ts');
    expect(entidades).toMatch(/rotulo: 'Visualizar log'/);
    expect(entidades).not.toMatch(/Histórico \(/);
  });
});
