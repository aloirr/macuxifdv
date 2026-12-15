import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ler = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
const tela = ler('./novo-cliente.tsx');

describe('tela e folha Novo cliente (APP-UI-01; pré-cadastro RN-CORE-78 e RN-CORE-79)', () => {
  it('RN-CORE-78: o Core mantém a página /m/novo-cliente como fallback só no Campo e só para o vendedor, e exporta FolhaNovoCliente', () => {
    const index = ler('../index.ts');
    expect(index).toMatch(/id: 'novo-cliente', caminho: 'novo-cliente'[^}]*apps: \['campo'\], perfis: \['vendedor'\], acao: 'cliente\.pre_cadastrar'[^}]*PaginaNovoCliente/);
    expect(index).toContain('FolhaNovoCliente');
    expect(tela).toContain('PARAM_CLIENTE_ID');
    expect(tela).toMatch(/clienteId\?: string;/);
    expect(tela).toContain('export function FolhaNovoCliente(');
  });

  it('RN-CORE-78: sem usuário ou sem perfil de vendedor o formulário não abre, e a lista decide o botão numa checagem só', () => {
    expect(tela).toContain('if (!perfil || !podePreCadastrarCliente(perfil)) return null;');
    expect(tela).not.toContain("?? 'vendedor'");
    const lista = ler('./clientes.tsx');
    expect(lista.match(/podePreCadastrarCliente\(/g)).toHaveLength(1);
    expect(lista).toContain('aoNovoCliente ? <Botao');
  });

  it('APP-UI-01: TelaClientesDoShell abre FolhaNovoCliente diretamente sobre a carteira preservando busca, filtros e posição', () => {
    const lista = ler('./clientes.tsx');
    expect(lista).toContain('<FolhaNovoCliente');
    expect(lista).toContain('visivel={novoAberto}');
    expect(lista).not.toContain('abrirNovoCliente()');
  });

  it('APP-UI-01 e RN-CORE-78: a ficha do recusado abre FolhaNovoCliente diretamente sobre a ficha com o MESMO cliente e revisão vista (ADR 0069)', () => {
    const ficha = ler('./cliente.tsx');
    expect(ficha).toContain('ACAO_CORRIGIR_E_REENVIAR');
    expect(ficha).toContain('<FolhaNovoCliente');
    expect(ficha).toContain('visivel={corrigirAberto}');
    expect(ficha).toContain('clienteId={id}');
    expect(ficha).not.toContain('abrirNovoCliente(id)');
    expect(tela).toContain('const id = clienteId ?? novoId;');
    expect(tela).toContain('correcaoDoCliente(clientes, fila, clienteId)');
    expect(tela).toMatch(/salvarPreCadastro\(motor, \{[^}]*base \}\)/);
  });

  it('APP-UI-01 e RN-CORE-79: persiste rascunho offline no SQLite via motor.armazenamentoDoModulo("core") e limpa ao salvar e ao descartar', () => {
    expect(tela).toContain("motor?.armazenamentoDoModulo('core')");
    expect(tela).toContain('lerRascunhoPreCadastro(armazem');
    expect(tela).toContain('gravarRascunhoPreCadastro(');
    expect(tela).toContain('limparRascunhoPreCadastro(armazem');
    expect(tela).toContain('salvarPreCadastro(motor');
    expect(tela).toContain("motor.linhas<ParametroSync>('parametro')");
    expect(tela).toContain('if (!clienteId) setNovoId(rascunho.id)');
  });

  it('APP-UI-01: FolhaNovoCliente usa <Folha evitarTeclado rodapeFixo={...}> com botões F12 (Salvar à esquerda, Cancelar à direita) e confirmação de descarte em X/Cancelar/Voltar', () => {
    const inicioFolha = tela.lastIndexOf("if (modo === 'folha')");
    const blocoFolha = tela.slice(inicioFolha, tela.indexOf('return (\n    <View style={{ flex: 1', inicioFolha));
    expect(blocoFolha).toContain('<Folha');
    expect(blocoFolha).toContain('evitarTeclado');
    expect(blocoFolha).toContain('onFechar={aoVoltar}');
    expect(blocoFolha).toContain('onVoltar={aoVoltar}');
    expect(blocoFolha).toContain("fechar={{ rotulo: 'Fechar', testID: 'novo-cliente-fechar' }}");
    expect(blocoFolha).toContain('rodapeFixo={');
    expect(blocoFolha.indexOf('testID="novo-cliente-salvar"')).toBeGreaterThan(0);
    expect(blocoFolha.indexOf('testID="novo-cliente-salvar"')).toBeLessThan(blocoFolha.indexOf('testID="novo-cliente-cancelar"'));
    // Confirmação de descarte F12: Descartar à esquerda, Continuar à direita
    const blocoDescarte = tela.slice(tela.indexOf('const confirmacaoDescarte ='), inicioFolha);
    expect(blocoDescarte.indexOf('testID="novo-cliente-descartar"')).toBeGreaterThan(0);
    expect(blocoDescarte.indexOf('testID="novo-cliente-descartar"')).toBeLessThan(blocoDescarte.indexOf('testID="novo-cliente-continuar"'));
  });

  it('RN-CORE-78: os erros por campo da recusa abrem marcados no próprio campo, saem quando o valor muda e não bloqueiam o Salvar (spec §3.1)', () => {
    expect(tela).toContain('|| errosRecusa[c] || null');
    expect(tela).toContain('setErrosRecusa((e) => (e[c] ? { ...e, [c]: undefined } : e));');
    expect(tela).toContain('if (rolarAtePrimeira(faltas) || !motor) return;');
    expect(tela).not.toMatch(/rolarAtePrimeira\(\{[^)]*errosRecusa/);
  });

  it('RN-CORE-78: a recusa do vendedor aparece como linha de alerta "Vendedor: erro", só quando há erro', () => {
    expect(tela).toContain('setErroVendedor(correcao.erro_vendedor)');
    expect(tela).toMatch(/\{erroVendedor \? \(\s*<View [^>]*testID="novo-cliente-vendedor" accessibilityRole="alert">[\s\S]*?\$\{rotuloDoCampo\(CAMPO_VENDEDOR\)\}: \$\{erroVendedor\}/);
  });

  it('RN-CORE-78: no modo página fallback depois de salvar volta à lista (replace), e sem o cadastro no aparelho não reabre o formulário (spec §4)', () => {
    const salvar = tela.slice(tela.indexOf('salvo.current = true;\n    setAlterado(false);'));
    expect(salvar).toContain('limparRascunhoPreCadastro(armazem');
    expect(salvar).toContain('router.replace(ROTA_CLIENTES as never)');
    expect(tela).toContain('} else if (clienteId) {');
    expect(tela.slice(tela.indexOf('} else if (clienteId) {'))).toContain('router.replace(ROTA_CLIENTES as never)');
  });

  it('RN-CORE-78: o "Não enviado" também mostra "Corrigir e reenviar" na ficha, e o aviso do formulário só entra sem campo marcado', () => {
    expect(ler('./cliente.tsx')).toContain('ROTULO_PRE_CADASTRO_NAO_ENVIADO');
    expect(tela).toContain('rolarAtePrimeira(r.erros)) return;');
    expect(tela.match(/scrollTo\(/g)).toHaveLength(1);
    expect(tela.match(/rolarAte\(c\)/g)).toHaveLength(1);
    expect(tela).not.toContain('aoConcluir');
  });

  it('RN-VEN-38: a folha de descarte vale no voltar do Android e da barra (useBloquearSaida), no "Abrir" e depois de salvar não pergunta', () => {
    expect(tela).toContain('useBloquearSaida(alterado, pedirSaida)');
    expect(tela).toContain('pedirSaida(() => {');
    expect(tela).toContain("abrirCliente(duplicado.id, 'Clientes')");
  });

  it('RN-CORE-78: o fallback em página mantém toque com teclado aberto e Salvar acima dele; "Próximo" não quebra na UF', () => {
    const blocoPagina = tela.slice(tela.indexOf('<KeyboardAvoidingView'));
    expect(blocoPagina).toContain('keyboardShouldPersistTaps="handled"');
    expect(blocoPagina.indexOf('novo-cliente-salvar')).toBeLessThan(blocoPagina.indexOf('</KeyboardAvoidingView>'));
    expect(tela).toMatch(/'cidade', \{[^}]*returnKeyType: 'done'/);
    expect(tela).toMatch(/'inscricao_estadual', \{ returnKeyType: 'done' \}/);
  });

  it('Issue #1478: Clientes unifica busca e filtro em direita, + Novo cliente em abaixo e contagem acima da lista', () => {
    const lista = ler('./clientes.tsx');
    const cab = lista.indexOf('<CabecalhoTela');
    const idxDireita = lista.indexOf('direita={', cab);
    const idxAbaixo = lista.indexOf('abaixo={', idxDireita);
    const idxBusca = lista.indexOf('testID="customer-search"');
    const idxFiltro = lista.indexOf('testID="clientes-filtro"');
    const idxNovo = lista.indexOf('testID="clientes-novo"');
    const idxSub = lista.indexOf('testID="clientes-subtitulo"');
    expect(idxDireita).toBeGreaterThan(cab);
    expect(idxBusca).toBeGreaterThan(idxDireita);
    expect(idxFiltro).toBeGreaterThan(idxBusca);
    expect(idxAbaixo).toBeGreaterThan(idxFiltro);
    expect(idxNovo).toBeGreaterThan(idxAbaixo);
    expect(idxSub).toBeGreaterThan(idxNovo);
  });
});
