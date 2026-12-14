import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ler = (rel: string) => readFileSync(join(__dirname, '..', '..', rel), 'utf8');

describe('T-0186: ficha do cliente v2 (Resumo, Histórico e Documentação)', () => {
  it('R-20261119-0440: nenhum alerta financeiro na ficha (sem Vencidos, sem selo Bloqueado, sem "Última compra" nem mix)', () => {
    const fontes = ['app/telas/cliente.tsx', 'app/components/aba-resumo.tsx', 'app/components/aba-historico.tsx', 'app/components/aba-documentacao.tsx', 'app/components/cliente360.tsx'].map(ler).join('\n');
    for (const proibido of ['label="Vencidos"', 'Títulos vencidos', 'Limite disponível', 'Última compra', 'Sugestão de mix', 'Badge label="Bloqueado"', 'situacao_calculada']) {
      expect(fontes).not.toContain(proibido);
    }
  });
  it('T-0146: sem Positivado nem tag de curva solta (as curvas são linhas da Performance)', () => {
    const fontes = ler('app/telas/cliente.tsx') + ler('app/components/aba-resumo.tsx');
    expect(fontes).not.toMatch(/Positivado|positivated|abc_curve/);
    expect(fontes).not.toContain('<Badge label={c.rotulo}');
  });
  it('spec §3: a ficha tem três abas fixas, sem faixa rolável', () => {
    const tela = ler('app/telas/cliente.tsx');
    expect(tela).toContain('abasDoApp(locais.perfil, locais.verPedidos)');
    expect(tela).not.toMatch(/<Abas[^>]*rolavel/);
  });
  it('mantém datas tabulares em cada célula, inclusive quando o kit agrupa colunas', () => {
    for (const nome of ['aba-historico', 'aba-resumo', 'aba-documentacao']) {
      const aba = ler(`app/components/${nome}.tsx`);
      expect(aba, nome).toMatch(/<CelulaTexto [^>]*principal=\{data(?:Curta\([^)]+\))?\} mudo encolher numerica/);
    }
  });
  it('todas as ações da ficha permitem texto multilinha e rolam com o corpo se o alto e o pé não couberem', () => {
    const tela = ler('app/telas/cliente.tsx');
    const rodape = tela.slice(tela.indexOf('<View style={styles.footer}>'), tela.indexOf('<CheckinSheet'));
    expect(rodape.match(/\bquebrarLinha\b/g)).toHaveLength(4);
    expect(tela).toMatch(/footer: \{[^}]*flexWrap: 'wrap'/);
    expect(tela).toMatch(/botaoRodape: \{[^}]*maxWidth: '100%'/);
    expect(tela).toContain('scrollEnabled={rolarTudo}');
    expect(tela).toContain('scrollEnabled={!rolarTudo}');
  });
  it('só identifica a rolagem ativa e distingue o fim de Contatos da linha de Visitas', () => {
    const tela = ler('app/telas/cliente.tsx');
    expect(tela.match(/'cliente-rolagem'/g)).toHaveLength(2);
    expect(tela).toMatch(/<ScrollView\s+testID=\{rolarTudo \? 'cliente-rolagem' : undefined\}[^<]*scrollEnabled=\{rolarTudo\}/);
    expect(tela).toMatch(/<ScrollView\s+testID=\{rolarTudo \? undefined : 'cliente-rolagem'\}\s+scrollEnabled=\{!rolarTudo\}/);
    const resumo = ler('app/components/aba-resumo.tsx');
    expect(resumo).toMatch(/ficha\.contatos\.length === 0 \? \(\s*<Text [^>]*testID="cliente-contatos-vazio"/);
    expect(resumo).toContain("testID: i === ficha.contatos.length - 1 ? 'cliente-contatos-ultimo' : undefined");
    expect(resumo).toContain('<TabelaRotuloValor linhas={perf.linhas} testID="cliente-indicadores"');
  });
  it('spec §3: Resumo na ordem Dados cadastrais · crédito · Endereços · Contatos · Performance', () => {
    const r = ler('app/components/aba-resumo.tsx');
    const ordem = ['title="Dados cadastrais"', 'cliente-credito', 'title="Endereços"', 'title="Contatos"', 'title={perf.titulo}'].map((x) => r.indexOf(x));
    expect(ordem.every((n) => n > 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
  });
  it('spec §3: toda lista é tabela com cabeçalho (notas, documentos, contatos, endereços e itens)', () => {
    for (const f of ['aba-resumo', 'aba-historico', 'aba-documentacao']) expect(ler(`app/components/${f}.tsx`)).toContain('<TabelaDados');
    const historico = ler('app/components/aba-historico.tsx');
    expect(historico).toContain('const colunas = colunasDoHistorico(width, fontScale)');
    expect(historico).toContain('testID="tabela-notas" colunas={colunas} linhas={linhas}');
    expect(historico).toContain('principal={dataCurta(n.data)} mudo encolher');
    expect(historico).toContain('principal={n.numero_nf} segunda={n.forma_pagamento} numerica sublinhado');
    expect(historico).not.toMatch(/principal=\{n\.numero_nf\}[^>]*\bmono\b/);
    expect(ler('app/lib/ficha-v2.ts')).toContain("titulo: 'Nº NF'");
  });
  it('P15 e P17: nada é baixado nem guardado (sem gravar em disco, SQLite ou fila)', () => {
    const fontes = ler('app/lib/ficha-online.ts') + ler('app/lib/usar-ficha-online.ts');
    expect(fontes).not.toMatch(/FileSystem|writeFile|AsyncStorage|motor\.gravar|enfileirar|download/i);
  });
  it('RD-0075: o selo Cadastro incompleto não repete a linha das Observações na ficha', () => {
    expect(ler('app/components/aba-resumo.tsx')).not.toContain('EtiquetaCadastroIncompleto');
  });
});

describe('Ações e avisos da ficha do cliente', () => {
  it('o cartão de visita aberta oferece os dois atalhos sobre fundo claro e não duplica ações na própria ficha', () => {
    const barra = ler('app/components/open-visit-bar.tsx');
    expect(barra).toContain('open.customer_id === clienteAtual');
    expect(barra).toContain('bar: { backgroundColor: colors.surface');
    expect(barra).not.toContain('sobreEscuro');
    expect(barra).toContain('testID="open-visit-view"');
    expect(barra).toContain('testID="open-visit-checkout"');
  });
  it('preserva a justificativa obrigatória, o rodapé fixo e a verificação de pendências sem anunciar uma pesquisa como feita', () => {
    const entrada = ler('app/components/checkin-sheet.tsx');
    expect(entrada).toContain("rodapeFixo={phase?.kind === 'justificar'");
    expect(entrada).toMatch(/<CampoTexto\s+testID="checkin-justificativa"[^>]*obrigatorio/);
    const saida = ler('app/components/visit-sheets.tsx');
    expect(saida).toContain('if (!preparo.pode)');
    expect(saida).toContain('avisoDoCheckout(tentou, preparo.pendencias)');
    expect(saida).toContain('<Etapa contexto={contexto} />');
    expect(saida).not.toContain("'Feita'");
  });
  it('a rota trata listas vazias e mantém as ações dos filtros acessíveis durante a rolagem', () => {
    const rota = ler('app/telas/rota.tsx');
    expect(rota).toContain('textoSemOpcoes="Nenhuma cidade nesta rota."');
    expect(rota).toContain('textoSemOpcoes="Nenhum bairro nesta rota."');
    expect(rota).toContain('<FolhaFiltrar');
    const notas = ler('app/components/aba-historico.tsx');
    expect(notas).toContain('<FolhaFiltrar\n');
    expect(notas).toContain("testID: 'filtro-ver'");
    expect(notas).toContain("testID: 'filtro-limpar'");
    const filtro = ler('app/components/folha-filtrar.tsx');
    expect(filtro).toContain('rodapeFixo={');
    expect(filtro).toContain('evitarTeclado');
    const rodape = filtro.slice(filtro.indexOf('rodapeFixo={'));
    expect(rodape.indexOf('-ver')).toBeGreaterThan(0);
    expect(rodape.indexOf('-ver')).toBeLessThan(rodape.indexOf('-limpar'));
    expect(rodape.match(/<Botao [^>]*\bquebrarLinha\b/g)).toHaveLength(2);
    expect(rodape).toMatch(/rodape: \{[^}]*flexWrap: 'wrap'/);
    expect(rodape).toContain('limpar: { flexGrow: 2, flexShrink: 1 }');
    expect(rodape).toContain('ver: { flexGrow: 3, flexShrink: 1 }');
  });
});

it('o motivo da visita permite quebra do rótulo e não promete emissão de pedidos para todo perfil', () => {
  const entrada = ler('app/components/checkin-sheet.tsx');
  const saida = ler('app/components/visit-sheets.tsx');
  expect(entrada).toMatch(/testID="checkin-confirmar-justificativa"[^>]*quebrarLinha/);
  expect(saida).not.toContain('Pedidos para outros clientes continuam liberados');
  expect(saida).toMatch(/reason: \{ minHeight: ALVO_TOQUE/);
});
