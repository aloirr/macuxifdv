/**
 * 0142 — Biblioteca de Conhecimento (RN-BIB-01, RN-BIB-02) e Suporte Técnico (T-0251).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { banco, semBanco } from './estado';

describe.skipIf(semBanco())('0142 Biblioteca de Conhecimento e Suporte Técnico (banco)', () => {
  let app: pg.Client;
  let portal: pg.Client;

  beforeAll(async () => {
    app = new pg.Client({ connectionString: banco().urlApp ?? undefined });
    portal = new pg.Client({ connectionString: banco().urlPortal ?? undefined });
    await app.connect();
    await portal.connect();
  });

  afterAll(async () => {
    await app?.end();
    await portal?.end();
  });

  it('RN-BIB-02: lista 11 manuais Sistemas para o time geral e 17 manuais (11 + 6 Técnico) para analista/admin/superadmin', async () => {
    const rTime = await app.query<{ d: Array<{ slug: string; grupo: string; categoria: string; titulo: string }> }>(
      'select plataforma.biblioteca_listar_manuais(false, null) as d',
    );
    const manuaisTime = rTime.rows[0]!.d;
    expect(manuaisTime).toHaveLength(11);
    expect(manuaisTime.every((m) => m.grupo === 'sistemas')).toBe(true);

    const rTec = await app.query<{ d: Array<{ slug: string; grupo: string; categoria: string; titulo: string }> }>(
      'select plataforma.biblioteca_listar_manuais(true, null) as d',
    );
    const manuaisTec = rTec.rows[0]!.d;
    expect(manuaisTec).toHaveLength(17);
    const tecnicos = manuaisTec.filter((m) => m.grupo === 'tecnico');
    expect(tecnicos.map((t) => t.titulo)).toEqual([
      'Configuração de APIs',
      'Dados sobre sistemas',
      'Instalação e 1º acesso',
      'Troca de banco de dados',
      'Troca de e-mail',
      'Troca de VM',
    ]);
  });

  it('RN-BIB-02: bloqueia leitura direta e busca de manuais técnicos para quem não é analista/admin/superadmin (zero vazamento)', async () => {
    const proibido = await app.query<{ d: { status: string; manual?: unknown } }>(
      "select plataforma.biblioteca_obter_manual('tecnico-troca-vm', false) as d",
    );
    expect(proibido.rows[0]!.d).toEqual({ status: 'proibido' });

    const permitido = await app.query<{ d: { status: string; manual?: { titulo: string } } }>(
      "select plataforma.biblioteca_obter_manual('tecnico-troca-vm', true) as d",
    );
    expect(permitido.rows[0]!.d.status).toBe('ok');
    expect(permitido.rows[0]!.d.manual?.titulo).toBe('Troca de VM');

    // Busca por termo estritamente técnico (dbctl) não vaza nada para não-técnico
    const buscaTime = await app.query<{ d: Array<{ slug: string; grupo: string }> }>(
      "select plataforma.biblioteca_pesquisar_manuais('dbctl verify-full', false, 10) as d",
    );
    expect(buscaTime.rows[0]!.d.every((m) => m.grupo === 'sistemas')).toBe(true);
    expect(buscaTime.rows[0]!.d.some((m) => m.slug.startsWith('tecnico-'))).toBe(false);

    // Busca pelo mesmo termo para técnico retorna Troca de banco de dados
    const buscaTec = await app.query<{ d: Array<{ slug: string; grupo: string }> }>(
      "select plataforma.biblioteca_pesquisar_manuais('dbctl verify-full', true, 10) as d",
    );
    expect(buscaTec.rows[0]!.d.some((m) => m.slug === 'tecnico-troca-banco-dados')).toBe(true);
  });

  it('RN-BIB-01: autentica usuário ativo do Time pelo e-mail sem código da empresa e marca pode_tecnico conforme perfil', async () => {
    const rVendedor = await app.query<{ d: { encontrada: boolean; perfil?: string; pode_tecnico?: boolean } }>(
      "select plataforma.biblioteca_autenticar_por_email('vendedor@exemplo.com.br') as d",
    );
    expect(rVendedor.rows[0]!.d.encontrada).toBe(true);
    expect(rVendedor.rows[0]!.d.perfil).toBe('vendedor');
    expect(rVendedor.rows[0]!.d.pode_tecnico).toBe(false);

    const rAdmin = await app.query<{ d: { encontrada: boolean; perfil?: string; pode_tecnico?: boolean } }>(
      "select plataforma.biblioteca_autenticar_por_email('admin@exemplo.com.br') as d",
    );
    expect(rAdmin.rows[0]!.d.encontrada).toBe(true);
    expect(rAdmin.rows[0]!.d.pode_tecnico).toBe(true);
  });

  it('registra chamado de Suporte Técnico via SECURITY DEFINER com destino suporte@macuxifdv.com.br', async () => {
    const r = await app.query<{ d: { protocolo: string; email_destino: string; status_envio: string } }>(
      'select plataforma.suporte_registrar_chamado($1::jsonb) as d',
      [
        JSON.stringify({
          usuario_email: 'vendedor@exemplo.com.br',
          usuario_nome: 'Vendedor Teste',
          empresa_nome: 'Empresa Piloto',
          perfil: 'vendedor',
          sistema: 'FDV',
          categoria: 'Dúvida operacional',
          urgencia: 'normal',
          assunto: 'Ajuda com sincronização de pedidos',
          descricao: 'Ao finalizar o pedido no campo, gostaria de confirmar o status.',
          status_envio: 'enviado',
        }),
      ],
    );
    expect(r.rows[0]!.d.protocolo).toMatch(/^SUP-\d{8}-[A-F0-9]{6}$/);
    expect(r.rows[0]!.d.email_destino).toBe('suporte@macuxifdv.com.br');
    expect(r.rows[0]!.d.status_envio).toBe('enviado');
  });

  it('0144: 17 manuais não contêm marcas comerciais de terceiros nem frase de código da empresa', async () => {
    const rLista = await app.query<{ d: Array<{ slug: string }> }>(
      'select plataforma.biblioteca_listar_manuais(true, null) as d',
    );
    expect(rLista.rows[0]!.d).toHaveLength(17);
    for (const item of rLista.rows[0]!.d) {
      const rMan = await app.query<{ d: { status: string; manual?: { titulo: string; resumo: string; conteudo: string } } }>(
        'select plataforma.biblioteca_obter_manual($1, true) as d',
        [item.slug],
      );
      const m = rMan.rows[0]!.d.manual!;
      const texto = `${m.titulo}\n${m.resumo}\n${m.conteudo}`;
      expect(texto, `Marca comercial em ${item.slug}`).not.toMatch(/Resend|Cloudflare|Lightsail|GitHub|AWS|Ubuntu|Docker|\bS3\b/i);
      expect(texto, `Código da empresa em ${item.slug}`).not.toMatch(/c[óo]digo da empresa/i);
    }
  });

  it('0144: suporte_identidade_sessao resolve usuário e super_admin apenas via macuxi_app (bloqueado para macuxi_portal)', async () => {
    const uAuth = await app.query<{ d: { encontrada: boolean; id?: string } }>(
      "select plataforma.biblioteca_autenticar_por_email('vendedor@exemplo.com.br') as d",
    );
    expect(uAuth.rows[0]!.d.encontrada).toBe(true);
    const idUser = uAuth.rows[0]!.d.id!;

    const resUser = await app.query<{ d: { encontrada: boolean; email?: string; nome?: string; empresa_nome?: string; perfil?: string } }>(
      "select plataforma.suporte_identidade_sessao('usuario', $1::uuid) as d",
      [idUser],
    );
    expect(resUser.rows[0]!.d.encontrada).toBe(true);
    expect(resUser.rows[0]!.d.email).toBe('vendedor@exemplo.com.br');
    expect(resUser.rows[0]!.d.perfil).toBe('vendedor');
    expect(resUser.rows[0]!.d.empresa_nome).toBeTruthy();

    await expect(
      portal.query("select plataforma.suporte_identidade_sessao('usuario', $1::uuid)", [idUser]),
    ).rejects.toThrow(/permission denied/i);
  });
});
