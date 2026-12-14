/**
 * R-20261114-145000: estrutura do Início enquadrado. Em altura extrema, todos os controles ficam na mesma rolagem.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const fonte = readFileSync(join(__dirname, 'moldura-inicio.tsx'), 'utf8');
const campo = readFileSync(join(__dirname, 'tela-inicio-campo.tsx'), 'utf8');
const corpoDaTela = fonte.slice(fonte.indexOf('export function MolduraInicio'), fonte.indexOf('function estilos'));
const dentroDoScreen = corpoDaTela.slice(corpoDaTela.indexOf('<Screen'), corpoDaTela.indexOf('</Screen>'));
const painel = corpoDaTela.slice(corpoDaTela.indexOf('<View style={[layoutCabecalho'), corpoDaTela.indexOf('<Screen'));

describe('R-20261114-145000: Início do Campo enquadrado', () => {
  it('fixa a ação fora da lista e, em altura extrema, inclui topo e ação na mesma rolagem uma vez', () => {
    expect(corpoDaTela).toContain('testID="inicio-sincronizar"');
    expect(dentroDoScreen).not.toContain('inicio-sincronizar');
    expect(dentroDoScreen).not.toContain('inicio.ultima-sincronizacao');
    const antes = corpoDaTela.slice(0, corpoDaTela.indexOf('<Screen'));
    const depois = corpoDaTela.slice(corpoDaTela.indexOf('</Screen>'));
    expect(antes).toContain('{!esc.rolarTudo ? topo : null}');
    expect(depois).toContain('{!esc.rolarTudo ? rodape : null}');
    expect(dentroDoScreen).toMatch(/\{esc\.rolarTudo \? topo : null\}[\s\S]*s\.meio[\s\S]*\{esc\.rolarTudo \? rodape : null\}/);
  });

  it('aproxima o botão do conteúdo curto nas duas variantes e deixa a lista longa rolar', () => {
    expect(dentroDoScreen).toMatch(/<Screen\s+compacta\b/);
    const meio = fonte.match(/meio: \{([^}]+)\}/)?.[1];
    expect(meio).toContain('paddingBottom: e.meio.paddingBottom');
    expect(meio).not.toMatch(/\b(flex|flexGrow|height|minHeight|maxHeight)\s*:/);
    expect(corpoDaTela.match(/<BotaoSincronizar\b/g)).toHaveLength(1);
    expect(corpoDaTela).toContain('refreshing={!completaVisivel && !estado.sincronizando && auto.puxando}');
  });

  it('Campo usa a moldura comum com a atualização do kit e o indicador de dados antigos', () => {
    expect(campo).toContain('<MolduraInicio');
    expect(campo).not.toContain('<Screen');
    expect(corpoDaTela).toContain('<BotaoSincronizar');
    expect(corpoDaTela).toContain('avisoDados: v.avisoDados');
    expect(corpoDaTela).toContain('altura: esc.rodape.botao');
    expect(corpoDaTela).toContain('ultima: textoUltimaSincronizacao(estado.sincronizado_em, core.tz)');
    expect(corpoDaTela).toContain('onRefresh={auto.puxar}');
    expect(corpoDaTela).not.toContain('useInicioCampo()');
  });

  it('a saudação pode usar duas linhas sem segunda redução nativa no Android', () => {
    const saudacao = painel.slice(painel.indexOf('inicio.saudacao'), painel.indexOf('</Text>', painel.indexOf('inicio.saudacao')));
    expect(saudacao).toContain('numberOfLines={2}');
    expect(saudacao).not.toMatch(/adjustsFontSizeToFit|minimumFontScale/);
  });

  it('R-20261120-062210: só a citação do Campo usa o Sol claro em negrito itálico', () => {
    expect(fonte).toContain('citacao: { ...t.fraseInicio, fontSize: f.frase, color: colors.accentInk }');
    const detalhe = fonte.slice(fonte.indexOf('const detalhe ='), fonte.indexOf('const sincronizacao ='));
    expect(detalhe).toContain('v.citacao && s.citacao');
    expect(painel).toContain('!esc.fraseAbaixo ? detalhe : null');
    expect(painel).toContain('{detalhe}</Pressionavel>');
    expect(campo).toContain('citacao');
  });

  it('permite quebrar os rótulos da produtividade e acompanha o número de colunas nos divisores', () => {
    const indicador = campo.slice(campo.indexOf('function IndicadorDoInicio'), campo.indexOf('type Estilos'));
    expect(indicador).not.toContain('numberOfLines={1}');
    expect(campo).toContain('i % esc.colunasProdutividade');
  });

  it('o sino está no painel do topo e não na linha de "Metas do mês"', () => {
    expect(painel).toContain('{sinoDoPainel}');
    expect(dentroDoScreen).not.toContain('sinoDoPainel');
    expect(dentroDoScreen).not.toContain('sino(');
    expect(campo).toContain('useSinoCabecalho()');
    expect(campo).toContain('sino={sinoDoCabecalho ?? sino?.(v.sino.total)}');
  });

  it('a tela usa a escala pela janela e pela fonte do sistema (useWindowDimensions)', () => {
    expect(fonte).toContain('useWindowDimensions()');
    expect(fonte).toContain('escalaInicio({');
    expect(fonte).toContain('fontScale: janela.fontScale');
    expect(fonte).toContain('setAlturaUtil(e.nativeEvent.layout.height)');
    expect(fonte).toContain('altura: janela.height, alturaUtil,');
    expect(painel).toContain('{esc.fraseAbaixo ? (');
  });

  it('o avatar do painel usa o tamanho da escala', () => {
    expect(fonte).toMatch(/avatar: \{ width: e\.painel\.avatar, height: e\.painel\.avatar/);
  });

  it('a saudação ocupa todo o azul sem ação, e a foto, os textos e o sino ficam na linha clara', () => {
    const faixa = painel.slice(0, painel.indexOf('<View style={s.painel}>'));
    expect(faixa).toContain('layoutCabecalho(insets.top)');
    expect(faixa).toContain('testID="inicio.saudacao" accessibilityRole="header"');
    expect(faixa).not.toMatch(/onPress|sinoDoPainel|abrir-perfil/);
    expect(fonte).toContain('color: colors.faixaTitulo');
    const linha = painel.slice(faixa.length);
    expect(linha).not.toContain('v.saudacao');
    const ordem = ['inicio.avatar', 'inicio.data', '!esc.fraseAbaixo ? detalhe', 'sinoDoPainel'].map((id) => linha.indexOf(id));
    expect(ordem.every((i) => i > 0)).toBe(true);
    expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
  });

  it('o sino mantém o alvo de toque ao lado da data, sem sobreposição e fora da faixa azul', () => {
    expect(fonte).toContain('painel: { backgroundColor: colors.surface');
    expect(fonte).not.toMatch(/margin\w*: -/);
    expect(fonte).toContain('sinoBox: { minWidth: ALVO_TOQUE, minHeight: ALVO_TOQUE');
    expect(painel).toContain('s.sinoBox');
  });

  it('variação C: somente a saudação usa reticências. A foto preserva o corte', () => {
    expect(painel).toContain('ellipsizeMode="tail"');
    for (const id of ['inicio.frase', 'inicio.data']) {
      expect(fonte).toContain(id);
      const trecho = fonte.slice(fonte.indexOf(id)).split('>')[0];
      expect(trecho).not.toMatch(/numberOfLines|adjustsFontSizeToFit|minimumFontScale/);
    }
    expect(painel).toContain('resizeMode="cover"');
    expect(painel).toContain('accessibilityLabel={`Foto de ${v.nome}`}');
  });

  it('variação C: um só alvo lido abre o Perfil e os textos ficam fora da leitura repetida', () => {
    expect(painel.match(/Abrir perfil/g)).toHaveLength(1);
    expect(painel).toContain("[v.data, v.detalhe, 'Abrir perfil']");
    expect(painel.match(/onPress=\{onPerfil\}/g)?.length).toBe(2);
    expect(painel).toContain('importantForAccessibility="no-hide-descendants"');
  });
});

describe('Metas do mês no Android', () => {
  it('o cartão parte da altura do conteúdo e cresce até a altura do vizinho', () => {
    // No Yoga, flex: 1 na coluna zera a base e reduz o cartão às bordas e ao preenchimento.
    expect(campo).toMatch(/<Cartao gap=\{e.cartao.gap\}[^>]*flexGrow: 1/);
    expect(campo).not.toMatch(/<Cartao gap=\{e.cartao.gap\}[^>]*flex: 1/);
  });

  it('reparte a altura livre com os indicadores do Campo sem deslocar o rodapé', () => {
    expect(campo).toMatch(/grade: \{[^}]*flexGrow: 2/);
    expect(campo).toMatch(/parLinha: \{[^}]*flexGrow: 1/);
    expect(campo).toContain('produtividade: { flexGrow: 1 }');
    expect(campo).toContain("alignContent: 'space-evenly'");
  });

  it('não impõe teto de altura quando a letra aumenta e os valores quebram em duas linhas', () => {
    expect(campo).toMatch(/parLinha: \{[^}]*flexShrink: 0/);
    expect(campo).not.toMatch(/parLinha: \{[^}]*maxHeight/);
    expect(campo).toMatch(/valores: \{[^}]*flexWrap: 'wrap'/);
  });
});
