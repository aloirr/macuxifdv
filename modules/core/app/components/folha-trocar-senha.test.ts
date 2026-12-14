import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { erroDaTrocaVoluntaria, precheckDaTrocaVoluntaria, TEXTOS_TROCAR_SENHA } from '../../contracts';

const fonte = readFileSync(new URL('./tela-trocar-senha.tsx', import.meta.url), 'utf8');
const indexApp = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');

describe('APP-UI-04: FolhaTrocarSenha reutilizável no módulo core', () => {
  it('exporta FolhaTrocarSenha e mantém TelaTrocarSenha no ponto de entrada @macuxi/core/app', () => {
    expect(indexApp).toContain('FolhaTrocarSenha');
    expect(indexApp).toContain('TelaTrocarSenha');
    expect(indexApp).toContain('type PropsFolhaTrocarSenha');
    expect(fonte).toContain('export function FolhaTrocarSenha(');
    expect(fonte).toContain('export function TelaTrocarSenha(');
  });

  it('usa <Folha evitarTeclado rodapeFixo={...}> com botões juntos na ordem F12 (Salvar à esquerda, Cancelar à direita)', () => {
    const blocoFolha = fonte.slice(fonte.indexOf('export function FolhaTrocarSenha'));
    expect(blocoFolha).toContain('<Folha');
    expect(blocoFolha).toContain('evitarTeclado');
    expect(blocoFolha).toContain('rodapeFixo={');
    expect(blocoFolha).toContain('onFechar={fechar}');
    expect(blocoFolha).toContain('onVoltar={fechar}');
    expect(blocoFolha).toContain("fechar={{ rotulo: 'Fechar', testID: 'trocar-senha.fechar' }}");
    expect(blocoFolha.indexOf('testID="trocar-senha.salvar"')).toBeGreaterThan(0);
    expect(blocoFolha.indexOf('testID="trocar-senha.cancelar"')).toBeGreaterThan(0);
    expect(blocoFolha.indexOf('testID="trocar-senha.salvar"')).toBeLessThan(blocoFolha.indexOf('testID="trocar-senha.cancelar"'));
  });

  it('trata feedback de sucesso, sem conexão, limpeza de memória ao fechar e callback aoEsqueci fechando a folha antes de navegar', () => {
    // feedback de sucesso
    expect(fonte).toContain('testID="trocar-senha.sucesso"');
    expect(fonte).toContain('TEXTOS_TROCAR_SENHA.trocada');
    // aviso claro sem conexão antes e durante envio
    expect(fonte).toContain('TEXTOS_TROCAR_SENHA.semInternet');
    expect(fonte).toContain('erroDaTrocaVoluntaria');
    expect(fonte).toContain('precheckDaTrocaVoluntaria');
    // limpa senhas da memória ao fechar / desativar
    expect(fonte).toContain('if (!ativo) limpar();');
    // aoEsqueci limpa, fecha a folha e navega
    const blocoEsqueci = fonte.slice(fonte.indexOf('const lidarEsqueci'), fonte.indexOf('return (\n    <Folha'));
    expect(blocoEsqueci).toContain('form.limpar();');
    expect(blocoEsqueci).toContain('onFechar();');
    expect(blocoEsqueci).toContain('aoEsqueci();');
    expect(blocoEsqueci.indexOf('onFechar();')).toBeLessThan(blocoEsqueci.indexOf('aoEsqueci();'));
  });

  it('valida regras de senha e erros de conexão compartilhados com TelaTrocarSenha', () => {
    expect(precheckDaTrocaVoluntaria('', 'Abcdef@12', 'Abcdef@12')).toEqual({ ok: false, atualVazia: true, foco: 'atual' });
    expect(precheckDaTrocaVoluntaria('Senha@123', 'abc', 'abc')).toMatchObject({ ok: false, atualVazia: false, foco: 'nova' });
    expect(precheckDaTrocaVoluntaria('Senha@123', 'NovaSenha@12', 'OutraSenha@12')).toMatchObject({ ok: false, foco: 'repita' });
    expect(precheckDaTrocaVoluntaria('Senha@123', 'NovaSenha@12', 'NovaSenha@12')).toEqual({ ok: true, atualVazia: false, foco: null });
    expect(erroDaTrocaVoluntaria({ status: 0 }, 'NovaSenha@12')).toMatchObject({
      texto: TEXTOS_TROCAR_SENHA.semInternet,
      tom: 'warning',
    });
  });

  it('mantém TelaTrocarSenha 100% compatível para a rota /trocar-senha (Screen, testID trocar-senha.tela, autoFocusAtual)', () => {
    const blocoTela = fonte.slice(fonte.indexOf('export function TelaTrocarSenha'));
    expect(blocoTela).toContain('<Screen');
    expect(blocoTela).toContain('testID="trocar-senha.tela"');
    expect(blocoTela).toContain("fallback: '/profile'");
    expect(blocoTela).toContain('autoFocusAtual');
    expect(blocoTela).toContain('<BarraDeAcoes');
    expect(blocoTela).toContain("testID: 'trocar-senha.salvar'");
    expect(blocoTela).toContain('carregando: form.salvando');
  });
});
