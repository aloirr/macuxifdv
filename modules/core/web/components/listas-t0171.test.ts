import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// as páginas do BKO importam Next/React: confere no fonte (mesmo padrão de app/lib/ficha-sem-repeticao.test.ts)
const ler = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n');

describe('T-0171: listas do BKO com uma informação por linha', () => {
  it('RD-0216 (RF-CORE-02, RN-CORE-17; T-0213): Carteira com uma tag só ao lado do cliente (Cadastro incompleto antes de Sem coordenada) e Desvincular como única ação da linha', () => {
    const p = ler('carteira/carteira-page.tsx');
    expect(p).toContain('{c.cadastro_incompleto ? <EtiquetaCadastroIncompleto /> : c.lat === null ? <Badge tone="warning">Sem coordenada</Badge> : null}');
    expect(p).not.toContain("titulo: 'Situação'");
    expect(p).not.toContain("rotulo: 'Editar'");
    expect(p.match(/rotulo: 'Desvincular'/g)).toHaveLength(1);
  });

  it('RD-0218 (RF-CORE-05): Rotas mostram o bairro na linha do cliente, sem o código, e a lista sem repetir o KPI (RD-2525) nem explicar a tela', () => {
    const editor = ler('routes/route-editor.tsx');
    expect(editor).not.toContain('cód.');
    expect(editor.match(/<span className="truncate text-\[12px\] text-ink-2">\{c\.district\}<\/span>/g)).toHaveLength(2);
    const pagina = ler('routes/routes-page.tsx');
    expect(pagina).not.toContain('com visitas</span>');
    expect(pagina).not.toContain('clique para ver e configurar');
  });

  it('T-0213 (RF-CORE-02): Farol sem botões no cabeçalho; Atualizar como botão padrão no RodapeFixo e Parâmetros/Exportar CSV no rodapé da página Clientes', () => {
    const farol = ler('farol/farol-page.tsx');
    expect(farol).toContain("testId: 'farol.ir-parametros'");
    expect(farol).toContain('testId="farol.atualizar"');
    expect(farol).toContain("testId: 'farol.exportar-csv'");
    expect(farol).not.toContain('actions=');
    expect(farol).toContain('rodape ? (');
    expect(farol).toContain('rodape(acoes, botaoAtualizar)');
    const clientes = ler('clientes/clientes-page.tsx');
    expect(clientes).toContain('<FarolConteudo abas={abas} rodape={rodapeCom} />');
  });

  it('T-0213: Filiais e Carteira não repetem o aviso "Só analista e administrador… Você pode consultar."', () => {
    expect(ler('filiais/filiais-page.tsx')).not.toContain('Você pode consultar');
    expect(ler('carteira/carteira-page.tsx')).not.toContain('Você pode consultar');
  });
});
