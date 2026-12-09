-- 0144_biblioteca_ajustes_revisao.up.sql (T-0251)
-- Ajustes cirúrgicos de revisão (Corretor RD-02/RD-03, Design de Marca, Engenheiro de Software):
--   1. Remove menções a marcas comerciais de terceiros (GitHub, Ubuntu, Docker, S3) nos manuais técnicos.
--   2. Remove a frase redundante "Não é necessário informar código da empresa." do manual de Webmail (RD-03).
--   3. Garante `consulta_equipe` (Analista da Plataforma) em `biblioteca_autenticar_por_email` (RN-BIB-01/02).
--   4. Cria `plataforma.suporte_identidade_sessao(p_tipo text, p_id uuid)` (SECURITY DEFINER, exclusivo macuxi_app)
--      para resolver identidade autoritativa no banco em POST /v1/suporte/chamados (BKO e Portal).

UPDATE plataforma.biblioteca_manual
   SET conteudo = E'Para acessar seu e-mail corporativo, abra o endereço https://mail.macuxifdv.com.br e informe seu endereço completo (por exemplo, nome@suaempresa.macuxifdv.com.br) e a sua senha atual.\n\nA mesma senha usada no Macuxi ERP e no Macuxi FDV funciona automaticamente no Webmail.\n\nNa tela principal, você encontra as pastas Entrada, Enviados, Rascunhos, Arquivados e Lixeira, além da busca rápida por remetente ou assunto e da opção Escrever para enviar novas mensagens com anexos.',
       updated_at = now()
 WHERE slug = 'email-acesso-e-webmail';

UPDATE plataforma.biblioteca_manual
   SET resumo = 'Implantação por pacote offline Caminho 2 sem repositório externo na VM, /primeira-configuracao, Superadmin, 2FA/TOTP e empresas com subdomínio.',
       conteudo = E'Roteiro oficial de instalação limpa (Caminho 2 offline, operação 100% independente de repositório externo na VM):\n\n1. Baixe o pacote assinado (.tar.zst ou .tar.gz), manifesto.json, manifesto.json.sig e SHA256SUMS do armazenamento privado de releases.\n\n2. Execute instalar-pacote.sh: o script valida offline a assinatura Ed25519 contra /etc/macuxi/pacote-ed25519.pub e os checksums externo e interno antes de carregar as imagens locais.\n\n3. Acesse /primeira-configuracao para configurar o banco de dados (TLS verify-full) e o serviço de e-mail transacional (SMTP). Ao concluir, clique em Criar Superadmin e encerrar (senha com mínimo de 8 caracteres, letras e caractere especial).\n\n4. Ative o 2FA/TOTP do Master e cadastre empresas definindo o Subdomínio da empresa (@empresa.macuxifdv.com.br) sem alterar a empresa ativa da sessão.',
       updated_at = now()
 WHERE slug = 'tecnico-instalacao-primeiro-acesso';

UPDATE plataforma.biblioteca_manual
   SET resumo = 'Provisionamento de nova VM Linux 24.04 x86_64 fora das faixas reservadas, pacote offline, cofres cifrados e virada de túnel.',
       conteudo = E'Procedimento padronizado de troca de máquina virtual de produção (operação 100% por pacotes offline na VM):\n\n1. Provisione uma VM Linux 24.04 LTS x86_64 em rede privada fora das faixas internas reservadas (192.168.199.0/24 e 192.168.200.0/21), com IP estático e apenas porta SSH administrativa liberada.\n\n2. Instale o motor de contêineres, zstd, CLI de armazenamento (credencial somente leitura em releases/*, permissão 0600) e a chave pública /etc/macuxi/pacote-ed25519.pub.\n\n3. Restaure os cofres cifrados (.env, banco.env, smtp e chaves) com permissão 0600 e execute o instalador de releases offline para ERP, Mail e FDV, comprovando as 4 provas de saúde (versão, modo operacao, migrações HEAD e worker/mail estáveis).\n\n4. Conecte os subdomínios (erp, fdv, api, mail e biblioteca) no túnel seguro da nova VM, valide HTTP 200 externo e só então desligue a VM anterior.',
       updated_at = now()
 WHERE slug = 'tecnico-troca-vm';

-- Garante que `consulta_equipe` (Analista da Plataforma) também seja reconhecido como técnico em qualquer origem.
CREATE OR REPLACE FUNCTION plataforma.biblioteca_autenticar_por_email(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_sa record;
  v_u record;
BEGIN
  IF v_email = '' OR position('@' IN v_email) = 0 THEN
    RETURN jsonb_build_object('encontrada', false);
  END IF;

  -- 1. Superadmin / equipe da plataforma (super_admin, operador_plataforma, consulta_equipe)
  SELECT sa.id, sa.nome, lower(sa.email) AS email, sa.senha_hash, sa.perfil_plataforma
    INTO v_sa
    FROM plataforma.super_admin sa
   WHERE lower(sa.email) = v_email
     AND sa.ativo = true
     AND sa.deleted_at IS NULL
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'encontrada', true,
      'origem', 'superadmin',
      'id', v_sa.id,
      'tenant_id', NULL,
      'empresa_nome', 'Plataforma Macuxi',
      'nome', v_sa.nome,
      'email', v_sa.email,
      'perfil', coalesce(nullif(lower(v_sa.perfil_plataforma), ''), 'superadmin'),
      'senha_hash', v_sa.senha_hash,
      'pode_tecnico', true
    );
  END IF;

  -- 2. Qualquer usuário ativo de empresa ativa (RN-BIB-01)
  SELECT u.id, u.tenant_id, u.nome, lower(u.email) AS email, lower(u.perfil) AS perfil,
         u.senha_hash, coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome) AS empresa_nome
    INTO v_u
    FROM core.usuario u
    JOIN plataforma.tenant t ON t.id = u.tenant_id
   WHERE lower(u.email) = v_email
     AND u.ativo = true
     AND u.deleted_at IS NULL
     AND t.status = 'ativo'
     AND t.deleted_at IS NULL
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'encontrada', true,
      'origem', 'usuario',
      'id', v_u.id,
      'tenant_id', v_u.tenant_id,
      'empresa_nome', v_u.empresa_nome,
      'nome', v_u.nome,
      'email', v_u.email,
      'perfil', v_u.perfil,
      'senha_hash', v_u.senha_hash,
      'pode_tecnico', (v_u.perfil IN ('analista', 'consulta_equipe', 'admin', 'administrador', 'superadmin'))
    );
  END IF;

  RETURN jsonb_build_object('encontrada', false);
END;
$$;

-- Resolve identidade autoritativa no banco para POST /v1/suporte/chamados (BKO e Portal),
-- sem confiar no e-mail enviado pelo corpo HTTP. Acesso exclusivo a macuxi_app (T-0091).
CREATE OR REPLACE FUNCTION plataforma.suporte_identidade_sessao(
  p_tipo text,
  p_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_sa record;
  v_u record;
BEGIN
  IF p_id IS NULL THEN
    RETURN jsonb_build_object('encontrada', false);
  END IF;

  IF lower(btrim(coalesce(p_tipo, ''))) = 'super_admin' THEN
    SELECT sa.id, sa.nome, lower(sa.email) AS email,
           coalesce(nullif(lower(sa.perfil_plataforma), ''), 'superadmin') AS perfil
      INTO v_sa
      FROM plataforma.super_admin sa
     WHERE sa.id = p_id
       AND sa.ativo = true
       AND sa.deleted_at IS NULL
     LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'encontrada', true,
        'nome', v_sa.nome,
        'email', v_sa.email,
        'empresa_nome', 'Plataforma Macuxi',
        'perfil', v_sa.perfil
      );
    END IF;
    RETURN jsonb_build_object('encontrada', false);
  END IF;

  IF lower(btrim(coalesce(p_tipo, ''))) = 'usuario' THEN
    SELECT u.id, u.nome, lower(u.email) AS email, lower(u.perfil) AS perfil,
           coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome) AS empresa_nome
      INTO v_u
      FROM core.usuario u
      JOIN plataforma.tenant t ON t.id = u.tenant_id
     WHERE u.id = p_id
       AND u.ativo = true
       AND u.deleted_at IS NULL
       AND t.status = 'ativo'
       AND t.deleted_at IS NULL
     LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'encontrada', true,
        'nome', v_u.nome,
        'email', v_u.email,
        'empresa_nome', v_u.empresa_nome,
        'perfil', v_u.perfil
      );
    END IF;
    RETURN jsonb_build_object('encontrada', false);
  END IF;

  RETURN jsonb_build_object('encontrada', false);
END;
$$;

REVOKE ALL ON FUNCTION plataforma.suporte_identidade_sessao(text, uuid) FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura;
GRANT EXECUTE ON FUNCTION plataforma.suporte_identidade_sessao(text, uuid) TO macuxi_app;
