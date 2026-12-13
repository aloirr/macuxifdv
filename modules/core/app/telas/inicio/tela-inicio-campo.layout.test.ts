/**
 * R-20261114-145000: o desenho do Início enquadrado, conferido pela estrutura da tela (sem render nativo): o Sincronizar fica
 * fora da área que rola, a saudação cabe na largura inteira, e o sino mora no painel do topo, não na linha de "Metas do mês".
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
  it('o Sincronizar e a última sincronização ficam fora do Screen (fora da rolagem)', () => {
    expect(corpoDaTela).toContain('testID="inicio-sincronizar"');
    expect(dentroDoScreen).not.toContain('inicio-sincronizar');
    expect(dentroDoScreen).not.toContain('inicio.ultima-sincronizacao');
    expect(corpoDaTela.indexOf('inicio-sincronizar')).toBeGreaterThan(corpoDaTela.indexOf('</Screen>'));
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

  it('a saudação pode usar duas linhas e reduz a fonte antes de truncar o nome', () => {
    const saudacao = painel.slice(painel.indexOf('inicio.saudacao'), painel.indexOf('</Text>', painel.indexOf('inicio.saudacao')));
    expect(saudacao).toContain('numberOfLines={2}');
    expect(saudacao).toContain('adjustsFontSizeToFit');
    expect(saudacao).toMatch(/minimumFontScale=\{0\.75\}/);
  });

  it('R-20261120-062210: só a citação do Campo usa o Sol claro em negrito itálico', () => {
    expect(fonte).toContain('citacao: { ...t.fraseInicio, fontSize: f.frase }');
    expect(painel).toContain('v.citacao && s.citacao');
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
  });

  it('o avatar do painel usa o tamanho da escala', () => {
    expect(fonte).toMatch(/avatar: \{ width: e\.painel\.avatar, height: e\.painel\.avatar/);
  });

  it('variação C: foto à esquerda e os textos à direita dela (saudação com o sino na linha, data e frase embaixo)', () => {
    const iAvatar = painel.indexOf('inicio.avatar');
    const iSaud = painel.indexOf('inicio.saudacao');
    const iSino = painel.indexOf('{sinoDoPainel}');
    const iData = painel.indexOf('inicio.data');
    const iFrase = painel.indexOf('inicio.frase');
    expect(iAvatar).toBeGreaterThan(-1);
    expect(iAvatar).toBeLessThan(iSaud);
    expect(iSaud).toBeLessThan(iSino);
    expect(iSino).toBeLessThan(iData);
    expect(iData).toBeLessThan(iFrase);
  });

  it('variação C: o sino mantém o alvo de 48 dp, sobe 10 e avança 12 no respiro (margem negativa)', () => {
    expect(fonte).toMatch(/linhaSaudacao: \{[^}]*marginRight: -space\.md/);
    expect(fonte).toMatch(/sinoBox: \{[^}]*marginVertical: -10/);
    expect(painel).toContain('s.sinoBox');
  });

  it('variação C: saudação encolhe até 0,75 e depois reticências; frase em até 2 linhas; foto com resizeMode cover', () => {
    expect(painel).toMatch(/minimumFontScale=\{0\.75\}/);
    expect(painel).toContain('ellipsizeMode="tail"');
    expect(painel).toMatch(/inicio\.frase' : 'inicio\.visitas[^>]*numberOfLines=\{2\}/);
    expect(painel).toContain('resizeMode="cover"');
    expect(painel).toContain('accessibilityLabel={`Foto de ${v.nome}`}');
  });

  it('variação C: um só alvo lido abre o Perfil e os textos ficam fora da leitura repetida', () => {
    expect(painel.match(/Abrir perfil/g)).toHaveLength(1);
    expect(painel).toContain("[v.saudacao, v.data, v.detalhe, 'Abrir perfil']");
    expect(painel.match(/onPress=\{onPerfil\}/g)?.length).toBeGreaterThanOrEqual(1);
    expect(painel).toContain('importantForAccessibility="no-hide-descendants"');
  });
});

describe('Metas do mês no Android', () => {
  it('o cartão parte da altura do conteúdo e cresce até a altura do vizinho', () => {
    // No Yoga, flex: 1 na coluna zera a base e reduz o cartão às bordas e ao preenchimento.
    expect(campo).toMatch(/<Cartao gap=\{e.cartao.gap\}[^>]*flexGrow: 1/);
    expect(campo).not.toMatch(/<Cartao gap=\{e.cartao.gap\}[^>]*flex: 1/);
  });

  it('não impõe teto de altura quando a letra aumenta e os valores quebram em duas linhas', () => {
    expect(campo).toMatch(/parLinha: \{[^}]*flexShrink: 0/);
    expect(campo).not.toMatch(/parLinha: \{[^}]*maxHeight/);
    expect(campo).toMatch(/valores: \{[^}]*flexWrap: 'wrap'/);
  });
});
