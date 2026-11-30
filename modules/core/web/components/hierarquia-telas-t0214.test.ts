import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ler = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');

describe('T-0214: telas de hierarquia no BKO (spec docs/design/T-0214/README.md §5, §6 e §8)', () => {
  it('RN-CORE-83/84: a aba Equipe e expediente tem Superior imediato e Gerente só leitura; Gerente e Supervisor antigos saem', () => {
    const p = ler('usuarios/aba-equipe.tsx');
    expect(p).toContain('rotulo="Superior imediato"');
    expect(p).toContain('ROTULO_SEM_SUPERIOR');
    expect(p).toMatch(/rotulo="Gerente"[\s\S]*readOnly/);
    expect(p).not.toContain('rotulo="Supervisor"');
  });

  it('RN-CORE-85: Acessa o sistema é Sim | Não, sem texto de ajuda, e o erro de licença aparece só no campo', () => {
    const p = ler('usuarios/aba-dados.tsx');
    expect(p).toContain("{ id: 'sim', rotulo: 'Sim' }");
    expect(p).toContain("{ id: 'nao', rotulo: 'Não' }");
    expect(p).toContain("erroDe('acessa_sistema')");
    expect(p).toContain('opcional={!form.acessa_sistema}');
    expect(p).toContain('rotulo="Código no ERP"');
  });

  it('RN-CORE-85/86: a janela do usuário esconde Módulos sem acesso e só mostra Carteira para Vendedor e Promotor salvos', () => {
    const p = ler('usuarios/usuarios-page.tsx');
    expect(p).toContain('modulos: !!licencas && form.acessa_sistema');
    expect(p).toContain('carteira: !!editando && podeCarteira && temCarteira(editando)');
    expect(p).toContain("rotulo: 'Transferir carteira'");
    expect(p).toContain('titulo: \'Superior imediato\'');
    expect(p).toContain('Sem acesso');
  });

  it('a aba Carteira do usuário tem só a contagem e "Abrir a carteira"', () => {
    const p = ler('usuarios/aba-carteira.tsx');
    expect(p).toContain('Abrir a carteira');
    expect(p).toContain('rotaDaCarteira(usuarioId)');
    expect(p).not.toContain('TabelaDados');
  });

  it('RN-CORE-86/90: Transferir carteira tem as três operações, o número no botão e o "Para" só com o nome dos permitidos', () => {
    const p = ler('carteira/transferir-carteira-janela.tsx');
    expect(p).toContain('title="Transferir carteira"');
    expect(p).toContain('rotuloDoBotao(op, clientes)');
    expect(p).toContain('opcoesDoPara(equipe.data ?? []');
    expect(p).toContain("variant={op === 'retirar' ? 'danger' : 'primary'}");
    expect(p).toContain('/core/carteira/movimentos/previa');
    expect(p).toContain('/core/carteira/movimentos');
  });

  it('RN-CORE-87: Carteira tem as abas Clientes e Histórico; o histórico mostra "Outro vendedor" com o vendedor no filtro e "De" e "Para" sem', () => {
    const p = ler('carteira/carteira-page.tsx');
    expect(p).toContain("rotulo: 'Clientes'");
    expect(p).toContain("rotulo: 'Histórico'");
    expect(p).toContain("titulo: 'Outro vendedor'");
    expect(p).toContain("titulo: 'De'");
    expect(p).toContain("titulo: 'Para'");
    expect(p).toContain("rotulo: 'Transferir carteira'");
    expect(p).toContain("vazio=\"Nenhuma mudança no período\"");
  });
});
