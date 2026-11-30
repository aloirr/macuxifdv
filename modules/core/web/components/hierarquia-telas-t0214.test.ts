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
    // E2: o número do botão é o da prévia (quem já está no destino não conta) e a prévia não vira aviso amarelo
    expect(p).toContain('clientesQueMudam(selecionados, previa.data)');
    expect(p).not.toContain('tone="warning"');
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

  it('E1: a aba Carteira do usuário lê a lista da carteira (não grava um número na chave que as outras telas leem como lista)', () => {
    const aba = ler('usuarios/aba-carteira.tsx');
    expect(aba).toContain('useCarteiraDoUsuario(usuarioId)');
    expect(aba).toContain('rotuloDeClientes(q.data.length)');
    expect(aba).not.toContain('useQuery');
    // a chave 'carteira-do-usuario' tem um só dono: o hook; a página e a janela usam o hook
    expect(ler('../lib/queries.ts')).toContain("queryKey: ['core', 'carteira-do-usuario', usuarioId]");
    for (const f of ['carteira/carteira-page.tsx', 'carteira/transferir-carteira-janela.tsx']) {
      const t = ler(f);
      expect(t).toContain('useCarteiraDoUsuario(');
      expect(t).not.toMatch(/queryKey: \['core', 'carteira-do-usuario', [a-zA-Z.]+\],\s*queryFn/);
    }
  });

  it('E4: o aviso do rodapé "Corrija o campo marcado e salve novamente" entra na janela do usuário quando há erro de campo', () => {
    const p = ler('usuarios/usuarios-page.tsx');
    expect(p).toContain('avisoDoRodape({ erroDoServidor: erroCampo, tentou, errosDoFormulario: erros.length })');
    expect(p).toContain('data-testid="usuarios.aviso-rodape"');
  });

  it('E5: Carteira tem "Sem vendedor" no filtro (só em Clientes) e "Escolher vendedor" no lugar do "Retirar"', () => {
    const p = ler('carteira/carteira-page.tsx');
    expect(p).toContain('<option value={FILTRO_SEM_VENDEDOR}>Sem vendedor</option>');
    expect(p).toContain("aba === 'clientes' && filtroDaUrl === FILTRO_SEM_VENDEDOR");
    const sv = ler('carteira/sem-vendedor.tsx');
    expect(sv).toContain("sem_vendedor: 'true'");
    expect(sv).toContain("rotulo: 'Escolher vendedor'");
    expect(sv).not.toContain("'Retirar'");
    expect(sv).toContain('<TransferirCarteiraJanela origem={null} clientesIniciais={[escolhendo]}');
    // sem origem, a janela só acrescenta, para o vendedor escolhido nela
    const j = ler('carteira/transferir-carteira-janela.tsx');
    expect(j).toContain("origem ? operacaoInicial : 'acrescentar'");
    expect(j).toContain('{origem && (');
  });

  it('E6: a lista de usuários mostra "Perfil · Superior" embaixo do nome a 390 px', () => {
    expect(ler('usuarios/usuarios-page.tsx')).toContain('resumo: (u) => resumoDoUsuario(rotuloDoPerfilDe(u), u.superior_nome)');
  });

  it('RD-3878: o Código FDV só aparece quando existe; MC-2109: o campo só leitura do Gerente usa o mesmo fundo (bg-ground)', () => {
    expect(ler('usuarios/aba-dados.tsx')).toContain('{editando?.codigo_fdv && (');
    const eq = ler('usuarios/aba-equipe.tsx');
    expect(eq).toContain('!bg-ground');
    expect(eq).not.toContain('bg-neutral-soft');
  });

  it('RD-3871/3872/3874: "Retirar" da linha usa o corpo do contrato; as operações vêm do contrato; o gerente herdado vem do domain', () => {
    expect(ler('carteira/carteira-page.tsx')).toContain("corpoDaOperacao({ id: crypto.randomUUID(), op: 'retirar'");
    expect(ler('../lib/carteira-operacoes.ts')).toContain("export type TipoDeOperacao = OperacaoCarteira['tipo'];");
    const h = ler('../lib/hierarquia-usuario.ts');
    expect(h).toContain('gerenteHerdado(ID_DO_FORMULARIO, cadeia)');
    expect(h).not.toContain('TETO_DA_CADEIA');
    expect(ler('../lib/usuarios.ts')).not.toContain('CARGOS_COM_SUPERIOR_EXIGIDO');
  });
});
