-- 0142_biblioteca_conhecimento_e_suporte.up.sql (T-0251)
-- Biblioteca de Conhecimento oficial (fonte única em aloirr/macuxifdv) + Suporte Técnico (suporte@macuxifdv.com.br).
-- Dono: banco-dados.
--
-- Tabelas globais de plataforma (sem tenant_id, RLS + FORCE RLS + acesso exclusivo via SECURITY DEFINER):
--   - plataforma.biblioteca_manual (11 manuais operacionais em 'sistemas' + 6 manuais restritos em 'tecnico')
--   - plataforma.suporte_chamado (protocolo de chamados enviados ao e-mail interno suporte@macuxifdv.com.br)

-- Extensões opcionais para busca em linguagem natural (não quebram em bancos sem superusuário).
DO $$
BEGIN
  BEGIN CREATE EXTENSION IF NOT EXISTS unaccent; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN CREATE EXTENSION IF NOT EXISTS pg_trgm; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN CREATE EXTENSION IF NOT EXISTS vector; EXCEPTION WHEN OTHERS THEN NULL; END;
END $$;

CREATE TABLE IF NOT EXISTS plataforma.biblioteca_manual (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{2,80}$'),
  grupo text NOT NULL CHECK (grupo IN ('sistemas', 'tecnico')),
  categoria text NOT NULL CHECK (categoria IN ('E-mail', 'ERP', 'FDV', 'Técnico')),
  titulo text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 3 AND 140),
  resumo text NOT NULL CHECK (length(btrim(resumo)) BETWEEN 10 AND 400),
  conteudo text NOT NULL CHECK (length(btrim(conteudo)) >= 20),
  palavras_chave text NOT NULL DEFAULT '',
  ordem integer NOT NULL DEFAULT 100,
  ativo boolean NOT NULL DEFAULT true,
  vetor_fts tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('portuguese', coalesce(titulo, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(resumo, '') || ' ' || coalesce(palavras_chave, '')), 'B') ||
    setweight(to_tsvector('portuguese', coalesce(conteudo, '')), 'C')
  ) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  external_id text
);

-- Coluna de embedding vetorial quando pgvector (>= 0.8.0) estiver instalado no servidor.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector') THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'plataforma' AND table_name = 'biblioteca_manual' AND column_name = 'embedding'
    ) THEN
      ALTER TABLE plataforma.biblioteca_manual ADD COLUMN embedding vector(384);
    END IF;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS biblioteca_manual_fts_gin
  ON plataforma.biblioteca_manual USING gin (vetor_fts)
  WHERE ativo AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS biblioteca_manual_grupo_ordem_ix
  ON plataforma.biblioteca_manual (grupo, categoria, ordem, titulo)
  WHERE ativo AND deleted_at IS NULL;

ALTER TABLE plataforma.biblioteca_manual ENABLE ROW LEVEL SECURITY;
ALTER TABLE plataforma.biblioteca_manual FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS manutencao ON plataforma.biblioteca_manual;
CREATE POLICY manutencao ON plataforma.biblioteca_manual FOR ALL TO macuxi_manutencao USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE plataforma.biblioteca_manual FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura;

CREATE TABLE IF NOT EXISTS plataforma.suporte_chamado (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  protocolo text NOT NULL UNIQUE CHECK (length(btrim(protocolo)) BETWEEN 8 AND 40),
  usuario_email text NOT NULL CHECK (length(btrim(usuario_email)) BETWEEN 5 AND 200),
  usuario_nome text NOT NULL CHECK (length(btrim(usuario_nome)) BETWEEN 2 AND 160),
  empresa_nome text NOT NULL DEFAULT '',
  perfil text NOT NULL DEFAULT '',
  sistema text NOT NULL DEFAULT 'FDV' CHECK (sistema IN ('FDV', 'ERP', 'Biblioteca', 'E-mail')),
  categoria text NOT NULL CHECK (length(btrim(categoria)) BETWEEN 2 AND 80),
  urgencia text NOT NULL DEFAULT 'normal' CHECK (urgencia IN ('baixa', 'normal', 'alta', 'critica')),
  assunto text NOT NULL CHECK (length(btrim(assunto)) BETWEEN 3 AND 160),
  descricao text NOT NULL CHECK (length(btrim(descricao)) BETWEEN 10 AND 4000),
  email_destino text NOT NULL DEFAULT 'suporte@macuxifdv.com.br',
  status_envio text NOT NULL DEFAULT 'enviado' CHECK (status_envio IN ('enviado', 'enfileirado', 'pendente_smtp')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  external_id text
);

CREATE INDEX IF NOT EXISTS suporte_chamado_created_ix
  ON plataforma.suporte_chamado (created_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE plataforma.suporte_chamado ENABLE ROW LEVEL SECURITY;
ALTER TABLE plataforma.suporte_chamado FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS manutencao ON plataforma.suporte_chamado;
CREATE POLICY manutencao ON plataforma.suporte_chamado FOR ALL TO macuxi_manutencao USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE plataforma.suporte_chamado FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura;

-- ============================================================================
-- Seed idempotente: 11 manuais operacionais (SISTEMAS) + 6 manuais restritos (TÉCNICO)
-- Zero marca comercial de terceiros; zero jargão técnico nos 11 manuais operacionais.
-- ============================================================================
INSERT INTO plataforma.biblioteca_manual (slug, grupo, categoria, titulo, resumo, conteudo, palavras_chave, ordem)
VALUES
  -- SISTEMAS :: E-mail (3)
  (
    'email-acesso-e-webmail',
    'sistemas', 'E-mail',
    'Acesso ao e-mail corporativo e Webmail',
    'Como entrar no Webmail da empresa usando apenas seu e-mail corporativo e a mesma senha do sistema.',
    E'Para acessar seu e-mail corporativo, abra o endereço https://mail.macuxifdv.com.br e informe seu endereço completo (por exemplo, nome@suaempresa.macuxifdv.com.br) e a sua senha atual.\n\nNão é necessário informar código da empresa. A mesma senha usada no Macuxi ERP e no Macuxi FDV funciona automaticamente no Webmail.\n\nNa tela principal, você encontra as pastas Entrada, Enviados, Rascunhos, Arquivados e Lixeira, além da busca rápida por remetente ou assunto e da opção Escrever para enviar novas mensagens com anexos.',
    'webmail correio entrar login caixa entrada enviar mensagem anexo',
    10
  ),
  (
    'email-assinatura-e-recuperacao',
    'sistemas', 'E-mail',
    'Assinatura, senha e e-mail secundário de recuperação',
    'Como atualizar sua assinatura automática, alterar a senha e cadastrar um e-mail alternativo para recuperação.',
    E'Sua senha segue a regra única da plataforma: mínimo de 8 caracteres, contendo letras e ao menos um caractere especial.\n\nPara alterar sua senha, abra o menu do seu perfil no canto superior direito e clique em Alterar senha. A alteração passa a valer imediatamente no ERP, no FDV e no Webmail.\n\nMantenha um e-mail secundário cadastrado para receber o link de recuperação caso esqueça a senha. Na tela Entrar, clique em Esqueci a senha e informe apenas o seu e-mail corporativo; o link de redefinição tem validade de 72 horas.',
    'assinatura senha alterar recuperacao esqueci email secundario 72 horas',
    20
  ),
  (
    'email-caixas-compartilhadas',
    'sistemas', 'E-mail',
    'Uso de caixas compartilhadas da empresa',
    'Como acompanhar e responder mensagens de caixas da equipe, como comercial, financeiro e suporte.',
    E'Caixas compartilhadas permitem que várias pessoas da mesma equipe acompanhem atendimentos em um só lugar, sem dividir senhas pessoais.\n\nNo menu lateral do Webmail, selecione a caixa compartilhada liberada para o seu usuário. Ao responder uma mensagem, o envio sai identificado com o endereço oficial da caixa compartilhada e com a assinatura da equipe.\n\nCaso precise de acesso a uma nova caixa compartilhada, solicite ao administrador da sua empresa ou acione o suporte técnico pelo botão de ajuda (?) no topo da tela.',
    'caixa compartilhada comercial financeiro suporte equipe responder',
    30
  ),

  -- SISTEMAS :: ERP (4)
  (
    'erp-primeiros-passos',
    'sistemas', 'ERP',
    'Primeiros passos no Macuxi ERP',
    'Visão geral da tela inicial, menu lateral, atalhos do topo e troca de perfil no Macuxi ERP.',
    E'Ao entrar em https://erp.macuxifdv.com.br com seu e-mail corporativo e senha, você visualiza o menu lateral com os módulos liberados para o seu perfil.\n\nNo canto superior direito estão o sino de avisos, o botão de ajuda (?) — com acesso direto à Biblioteca de Conhecimento e ao formulário de Suporte Técnico — e o menu do seu perfil (Ver perfil, Alterar senha e Sair).\n\nTodas as telas mantêm os botões de ação reunidos na barra fixa inferior, e inclusões ou edições abrem em janela sobre a consulta atual sem perder filtros nem busca.',
    'inicio navegacao menu perfil ajuda suporte erp entrar',
    40
  ),
  (
    'erp-cadastros-clientes-produtos',
    'sistemas', 'ERP',
    'Cadastros de clientes, produtos e preços',
    'Como consultar, incluir e atualizar clientes, produtos, embalagens e tabelas de preço.',
    E'No grupo Cadastros, você gerencia clientes (com preenchimento rápido de endereço e dados fiscais), produtos (com unidades de venda, caixa master e fotos) e tabelas de preço por condição ou região.\n\nPara incluir ou editar um registro, clique no botão correspondente na barra inferior; a janela abre sobre a lista mantendo sua busca e paginação preservadas.\n\nQuando a empresa está integrada à força de vendas, alterações de clientes, produtos, estoque e tabelas são sincronizadas automaticamente para a equipe em campo.',
    'clientes produtos precos cadastro embalagem estoque tabela sincronizacao',
    50
  ),
  (
    'erp-pedidos-e-faturamento',
    'sistemas', 'ERP',
    'Pedidos, aprovação e faturamento',
    'Como acompanhar pedidos recebidos do campo, revisar descontos, aprovar e faturar.',
    E'Na tela Pedidos, você acompanha pedidos digitados no escritório e pedidos enviados pelos vendedores pelo aplicativo.\n\nUse os filtros superiores por situação, vendedor ou período para localizar rapidamente pedidos pendentes de análise. Ao abrir um pedido, confira cliente, condição de pagamento, itens, descontos e eventuais críticas antes de aprovar ou devolver.\n\nPedidos aprovados seguem para o faturamento com conferência de estoque e geração automática da nota e dos títulos financeiros.',
    'pedido aprovacao faturamento desconto criticas venda devolucao',
    60
  ),
  (
    'erp-notas-fiscais-e-boletos',
    'sistemas', 'ERP',
    'Emissão de notas fiscais, DANFE e acompanhamento',
    'Como emitir nota fiscal eletrônica, baixar o DANFE em PDF, consultar XML e acompanhar eventos.',
    E'No módulo Faturamento, selecione o pedido aprovado para gerar a Nota Fiscal Eletrônica (NF-e). Após a autorização, o sistema guarda o XML oficial e libera o download do DANFE em PDF para impressão ou envio ao cliente.\n\nCaso seja necessário registrar carta de correção ou cancelamento dentro do prazo legal, utilize o menu Ações da linha da nota. Notas já autorizadas nunca são editadas diretamente; todo ajuste ocorre por evento oficial registrado.',
    'nfe nota fiscal danfe pdf xml cancelamento carta correcao faturamento',
    70
  ),

  -- SISTEMAS :: FDV (4)
  (
    'fdv-app-campo-pedidos',
    'sistemas', 'FDV',
    'Macuxi Campo: catálogo, cliente e envio de pedidos',
    'Como usar o aplicativo de vendas em campo para consultar clientes, montar pedidos e trabalhar sem internet.',
    E'No aplicativo Macuxi Campo, faça login apenas com seu e-mail corporativo e senha. Após a primeira sincronização, você pode consultar clientes, histórico de compras, estoque e preços mesmo em locais sem sinal de internet.\n\nNa ficha do cliente, consulte títulos em aberto, limite disponível e últimas compras antes de iniciar um novo pedido. Ao adicionar itens sem estoque, o aplicativo indica previsão de chegada e sugere produtos similares disponíveis.\n\nAssim que a conexão retornar, os pedidos pendentes são enviados automaticamente para o escritório.',
    'campo aplicativo vendedor pedido offline catalogo similares cliente 360',
    80
  ),
  (
    'fdv-promotor-visitas-fotos',
    'sistemas', 'FDV',
    'Promotor: visitas, pesquisa em loja e fotos',
    'Rotina diária do promotor em loja: check-in, registro de fotos, ruptura, validade e pesquisa de preço.',
    E'O perfil de promotor foi desenhado para a execução de trade marketing no ponto de venda. Ao chegar à loja, registre o check-in da visita e preencha os formulários de pesquisa de gôndola, preço, ruptura, validade e presença de concorrentes.\n\nCapture fotos nítidas direto pelo aplicativo; as imagens ficam vinculadas automaticamente à visita e ao cliente e são enviadas na sincronização seguinte.\n\nO perfil de promotor atua exclusivamente em pesquisa e execução de loja, sem acesso à digitação ou aprovação de pedidos.',
    'promotor visita check-in foto gondola ruptura validade pesquisa preco loja',
    90
  ),
  (
    'fdv-gestao-aprovacao-metas',
    'sistemas', 'FDV',
    'Macuxi Gestão: aprovações, carteira e metas',
    'Como supervisores e gerentes acompanham a equipe, analisam pedidos pendentes e monitoram metas.',
    E'O aplicativo Macuxi Gestão reúne os indicadores da equipe em tempo real: faturamento realizado, cobertura de carteira, pedidos aguardando liberação e visitas concluídas.\n\nNa aba de aprovações, revise pedidos com solicitação de desconto especial ou bloqueio comercial, registre o motivo da decisão e libere ou devolva o pedido em poucos toques.\n\nOs painéis respeitam automaticamente a carteira sob sua supervisão, exibindo apenas os vendedores e clientes vinculados à sua equipe.',
    'gestao supervisor gerente aprovacao meta carteira indicadores equipe',
    100
  ),
  (
    'fdv-bko-equipe-sincronizacao',
    'sistemas', 'FDV',
    'Backoffice FDV: equipe, carteira e acompanhamento',
    'Gestão de usuários, divisão de carteiras, comunicados para o time e acompanhamento de pedidos na web.',
    E'Pelo painel web do Macuxi FDV (https://fdv.macuxifdv.com.br), administradores e gestores organizam a equipe comercial, vinculam filiais e carteiras de clientes, publicam comunicados no sino do sistema e acompanham a fila de pedidos enviados pelo campo.\n\nPara incluir um usuário que já possui cadastro no Macuxi ERP da mesma empresa, basta informar o e-mail corporativo: o sistema reconhece a conta existente e permite apenas Liberar acesso, mantendo a mesma senha nos dois sistemas.',
    'backoffice bko equipe carteira usuarios comunicados liberar acesso sincronizacao',
    110
  ),

  -- TÉCNICO :: Restrito a analista, admin e superadmin (6, ordem alfabética estrita)
  (
    'tecnico-configuracao-apis',
    'tecnico', 'Técnico',
    'Configuração de APIs',
    'API REST /v1 (86 endpoints), Hub de Integração /integracao/v1, webhooks HMAC e Simulador em modo rest_v1.',
    E'A plataforma opera com duas frentes de API complementares:\n\n1. API REST central (/v1/...): 12 recursos e 86 endpoints em 44 caminhos (31 de leitura), com arvore_catalogo embutida em produto, paginação por cursor, dinheiro em centavos e notas fiscais somente leitura (RN-INF-19). O Simulador do cliente opera por padrão em modo rest_v1.\n\n2. Hub de Integração (/integracao/v1): canal oficial entre sistemas, incluindo /integracao/v1/identidades/consultar e /integracao/v1/identidades/sincronizar assinados por HMAC-SHA256 (janela ±5 min) para identidade única ERP ↔ FDV sem cruzamento direto de bancos.\n\n3. Webhooks e chaves: cada credencial possui escopos granulares (<recurso>:<acao>), segredos cifrados com HKDF/AES-256-GCM e trava anti-duplicidade de modo de integração (409 Conflict).',
    'api rest v1 86 endpoints hub integracao webhooks hmac simulador rest_v1 chaves escopos',
    210
  ),
  (
    'tecnico-dados-sobre-sistemas',
    'tecnico', 'Técnico',
    'Dados sobre sistemas',
    'Isolamento de bancos macuxi_erp e macuxi_fdv com RLS, armazenamento privado de objetos, /v1/saude e backups cifrados.',
    E'Arquitetura de dados em produção:\n\n1. Bancos lógicos isolados no servidor PostgreSQL 16 (pgvector 0.8.6): macuxi_erp (ERP e Macuxi Mail) e macuxi_fdv (FDV e Biblioteca). Nenhum serviço consulta tabelas do outro banco; toda troca ocorre por API assinada.\n\n2. Segurança em camadas: Row Level Security (RLS) obrigatório em todas as tabelas multiempresa, papéis mínimos (macuxi_app, macuxi_portal, macuxi_worker, macuxi_leitura) e rotina idempotente reaplicar-grants-pos-restore.sql.\n\n3. Armazenamento de objetos privado com criptografia em repouso, acesso público bloqueado e prefixos isolados (macuxierp/ para anexos do ERP/Mail e fdv/ para fotos de promotores/vendedores e backups cifrados).\n\n4. Monitoramento: /v1/saude expõe versão ativa, modo (operacao), saúde do banco e outbox sem vazar segredos.',
    'bancos macuxi_erp macuxi_fdv rls pgvector armazenamento objetos prefixos saude backups cifrados',
    220
  ),
  (
    'tecnico-instalacao-primeiro-acesso',
    'tecnico', 'Técnico',
    'Instalação e 1º acesso',
    'Implantação por pacote offline Caminho 2 sem GitHub, /primeira-configuracao, Superadmin, 2FA/TOTP e empresas com subdomínio.',
    E'Roteiro oficial de instalação limpa (Caminho 2 offline, zero dependência de GitHub na VM):\n\n1. Baixe o pacote assinado (.tar.zst ou .tar.gz), manifesto.json, manifesto.json.sig e SHA256SUMS do armazenamento de releases.\n\n2. Execute instalar-pacote.sh: o script valida offline a assinatura Ed25519 contra /etc/macuxi/pacote-ed25519.pub e os checksums externo e interno antes de carregar as imagens locais.\n\n3. Acesse /primeira-configuracao para configurar o banco de dados (TLS verify-full) e o serviço de e-mail transacional (SMTP). Ao concluir, clique em Criar Superadmin e encerrar (senha com mínimo de 8 caracteres, letras e caractere especial).\n\n4. Ative o 2FA/TOTP do Master e cadastre empresas definindo o Subdomínio da empresa (@empresa.macuxifdv.com.br) sem alterar a empresa ativa da sessão.',
    'instalacao primeiro acesso pacote offline caminho 2 primeira-configuracao superadmin totp subdominio ed25519',
    230
  ),
  (
    'tecnico-troca-banco-dados',
    'tecnico', 'Técnico',
    'Troca de banco de dados',
    'Popup Alterar servidor via dbctl, TLS verify-full, pgvector >= 0.8.0, fluxo Testar → Copiar → Ativar e Reverter.',
    E'A troca de servidor PostgreSQL ocorre 100% pelo painel Plataforma › Banco de Dados (popup Alterar servidor), orquestrado localmente pelo serviço privilegiado dbctl:\n\n1. Informe host, porta, nome do banco, usuário administrador, senha e certificado CA PEM (TLS verify-full obrigatório em produção).\n\n2. Execute Testar conexão: valida conectividade TLS, versão PostgreSQL 16 e extensão pgvector >= 0.8.0 no destino.\n\n3. Execute Copiar banco: realiza dump/restore em staging atômico, aplica reaplicar-grants-pos-restore.sql e valida papéis e RLS antes da virada.\n\n4. Execute Ativar banco: atualiza o cofre cifrado (0600) e reinicia os contêineres com validação de /v1/saude. Em caso de anomalia, acione Reverter para voltar instantaneamente ao servidor anterior preservado.',
    'troca banco dados alterar servidor dbctl tls verify-full pgvector testar copiar ativar reverter',
    240
  ),
  (
    'tecnico-troca-email',
    'tecnico', 'Técnico',
    'Troca de e-mail',
    'Painel E-mail (SMTP) cifrado via dbctl-smtp, provisionamento de subdomínios DNS (MX, SPF, DKIM, DMARC) e Webmail.',
    E'A troca ou configuração do provedor de e-mail transacional e corporativo segue dois pontos integrados:\n\n1. E-mail transacional (SMTP): atualizado no painel E-mail (SMTP) via dbctl-smtp, armazenado em cofre cifrado AES-256-GCM (0600) com validação de envio real antes da ativação.\n\n2. E-mail corporativo e subdomínios (Plataforma › E-mail › Domínio e DNS): armazene a Chave da API de e-mail, o Token de API DNS e o Segredo do webhook no cofre cifrado com AAD dedicado. Acione Provisionar DNS para publicar de forma idempotente os registros MX, SPF, DKIM e DMARC de cada subdomínio (<empresa>.macuxifdv.com.br) sem proxy reverso nos registros de correio e validar o status Verificado.\n\n3. O serviço satélite macuxierp-mail entrega mensagens recebidas via webhook assinado roteando por endereço completo.',
    'troca email smtp dbctl-smtp subdominio dns mx spf dkim dmarc webmail webhook',
    250
  ),
  (
    'tecnico-troca-vm',
    'tecnico', 'Técnico',
    'Troca de VM',
    'Provisionamento de nova VM Linux 24.04 x86_64 fora das faixas reservadas, pacote offline, cofres cifrados e virada de túnel.',
    E'Procedimento padronizado de troca de máquina virtual de produção (zero GitHub na VM):\n\n1. Provisione uma VM Ubuntu 24.04 LTS x86_64 em rede privada fora das faixas internas reservadas (192.168.199.0/24 e 192.168.200.0/21), com IP estático e apenas porta SSH administrativa liberada.\n\n2. Instale Docker, zstd, CLI de armazenamento (credencial somente leitura em releases/*, permissão 0600) e a chave pública /etc/macuxi/pacote-ed25519.pub.\n\n3. Restaure os cofres cifrados (.env, banco.env, smtp e chaves) com permissão 0600 e execute aplicar-release-s3.sh para ERP, Mail e FDV, comprovando as 4 provas de saúde (versão, modo operacao, migrações HEAD e worker/mail estáveis).\n\n4. Conecte os subdomínios (erp, fdv, api, mail e biblioteca) no túnel seguro da nova VM, valide HTTP 200 externo e só então desligue a VM anterior.',
    'troca vm servidor linux 24.04 x86_64 faixas 192.168 pacote offline cofres tunel migracao',
    260
  )
ON CONFLICT (slug) DO UPDATE SET
  grupo = EXCLUDED.grupo,
  categoria = EXCLUDED.categoria,
  titulo = EXCLUDED.titulo,
  resumo = EXCLUDED.resumo,
  conteudo = EXCLUDED.conteudo,
  palavras_chave = EXCLUDED.palavras_chave,
  ordem = EXCLUDED.ordem,
  ativo = true,
  deleted_at = NULL,
  updated_at = now();

-- ============================================================================
-- Funções SECURITY DEFINER (RN-BIB-01, RN-BIB-02 e Suporte Técnico)
-- ============================================================================

-- RN-BIB-01: autentica pelo e-mail único qualquer usuário ativo do Time (vendedor, promotor, supervisor,
-- gerente, assistente, analista, admin) OU superadmin da plataforma, sem código da empresa.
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

  -- 1. Superadmin / equipe da plataforma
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
      'pode_tecnico', (v_u.perfil IN ('analista', 'admin', 'administrador', 'superadmin'))
    );
  END IF;

  RETURN jsonb_build_object('encontrada', false);
END;
$$;

-- RN-BIB-02: lista manuais filtrando grupo = 'tecnico' ANTES de devolver.
CREATE OR REPLACE FUNCTION plataforma.biblioteca_listar_manuais(
  p_pode_tecnico boolean,
  p_categoria text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'slug', m.slug,
        'grupo', m.grupo,
        'categoria', m.categoria,
        'titulo', m.titulo,
        'resumo', m.resumo,
        'ordem', m.ordem,
        'updated_at', m.updated_at
      )
      ORDER BY CASE WHEN m.grupo = 'sistemas' THEN 0 ELSE 1 END, m.ordem, m.titulo
    ),
    '[]'::jsonb
  )
  FROM plataforma.biblioteca_manual m
  WHERE m.ativo = true
    AND m.deleted_at IS NULL
    AND (p_pode_tecnico = true OR m.grupo = 'sistemas')
    AND (
      p_categoria IS NULL
      OR btrim(p_categoria) = ''
      OR lower(btrim(p_categoria)) = 'todos'
      OR lower(m.categoria) = lower(btrim(p_categoria))
      OR (lower(btrim(p_categoria)) = 'tecnico' AND m.grupo = 'tecnico')
    );
$$;

-- RN-BIB-02: leitura direta de manual por slug — devolve status 'proibido' sem vazar título nem conteúdo.
CREATE OR REPLACE FUNCTION plataforma.biblioteca_obter_manual(
  p_slug text,
  p_pode_tecnico boolean
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_m plataforma.biblioteca_manual%ROWTYPE;
BEGIN
  SELECT *
    INTO v_m
    FROM plataforma.biblioteca_manual
   WHERE slug = lower(btrim(coalesce(p_slug, '')))
     AND ativo = true
     AND deleted_at IS NULL
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'nao_encontrado');
  END IF;

  IF v_m.grupo = 'tecnico' AND NOT coalesce(p_pode_tecnico, false) THEN
    RETURN jsonb_build_object('status', 'proibido');
  END IF;

  RETURN jsonb_build_object(
    'status', 'ok',
    'manual', jsonb_build_object(
      'id', v_m.id,
      'slug', v_m.slug,
      'grupo', v_m.grupo,
      'categoria', v_m.categoria,
      'titulo', v_m.titulo,
      'resumo', v_m.resumo,
      'conteudo', v_m.conteudo,
      'palavras_chave', v_m.palavras_chave,
      'ordem', v_m.ordem,
      'updated_at', v_m.updated_at
    )
  );
END;
$$;

-- RN-BIB-02: busca em linguagem natural (FTS pt-BR + fallback por termos) filtrando grupo = 'tecnico' ANTES do ranking.
CREATE OR REPLACE FUNCTION plataforma.biblioteca_pesquisar_manuais(
  p_consulta text,
  p_pode_tecnico boolean,
  p_limite integer DEFAULT 8
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_q text := btrim(coalesce(p_consulta, ''));
  v_lim integer := greatest(1, least(coalesce(p_limite, 8), 20));
  v_tsq tsquery;
  v_res jsonb;
BEGIN
  IF v_q = '' THEN
    RETURN '[]'::jsonb;
  END IF;

  v_tsq := websearch_to_tsquery('portuguese', v_q);

  WITH elegiveis AS (
    SELECT m.*
      FROM plataforma.biblioteca_manual m
     WHERE m.ativo = true
       AND m.deleted_at IS NULL
       AND (coalesce(p_pode_tecnico, false) = true OR m.grupo = 'sistemas')
  ),
  ranqueados AS (
    SELECT
      e.id,
      e.slug,
      e.grupo,
      e.categoria,
      e.titulo,
      e.resumo,
      e.conteudo,
      e.ordem,
      (
        coalesce(ts_rank_cd(e.vetor_fts, v_tsq), 0) * 10
        + CASE WHEN lower(e.titulo) LIKE '%' || lower(v_q) || '%' THEN 5 ELSE 0 END
        + CASE WHEN lower(e.resumo) LIKE '%' || lower(v_q) || '%' THEN 2.5 ELSE 0 END
        + CASE WHEN lower(e.palavras_chave) LIKE '%' || lower(v_q) || '%' THEN 2 ELSE 0 END
        + CASE WHEN lower(e.conteudo) LIKE '%' || lower(v_q) || '%' THEN 1 ELSE 0 END
      )::double precision AS pontuacao
    FROM elegiveis e
    WHERE (e.vetor_fts @@ v_tsq)
       OR lower(e.titulo) LIKE '%' || lower(v_q) || '%'
       OR lower(e.resumo) LIKE '%' || lower(v_q) || '%'
       OR lower(e.palavras_chave) LIKE '%' || lower(v_q) || '%'
       OR lower(e.conteudo) LIKE '%' || lower(v_q) || '%'
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'slug', r.slug,
        'grupo', r.grupo,
        'categoria', r.categoria,
        'titulo', r.titulo,
        'resumo', r.resumo,
        'conteudo', r.conteudo,
        'pontuacao', round(r.pontuacao::numeric, 4)
      )
      ORDER BY r.pontuacao DESC, r.ordem ASC, r.titulo ASC
    ),
    '[]'::jsonb
  )
  INTO v_res
  FROM (
    SELECT * FROM ranqueados ORDER BY pontuacao DESC, ordem ASC, titulo ASC LIMIT v_lim
  ) r;

  RETURN v_res;
END;
$$;

-- Registro de chamado de Suporte Técnico (enviado para suporte@macuxifdv.com.br)
CREATE OR REPLACE FUNCTION plataforma.suporte_registrar_chamado(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_protocolo text := 'SUP-' || to_char(now() AT TIME ZONE 'America/Manaus', 'YYYYMMDD') || '-' || upper(substring(replace(v_id::text, '-', ''), 1, 6));
  v_row plataforma.suporte_chamado%ROWTYPE;
BEGIN
  INSERT INTO plataforma.suporte_chamado (
    id, protocolo, usuario_email, usuario_nome, empresa_nome, perfil,
    sistema, categoria, urgencia, assunto, descricao, email_destino, status_envio
  )
  VALUES (
    v_id,
    v_protocolo,
    lower(btrim(coalesce(p->>'usuario_email', ''))),
    btrim(coalesce(p->>'usuario_nome', '')),
    btrim(coalesce(p->>'empresa_nome', '')),
    btrim(coalesce(p->>'perfil', '')),
    coalesce(nullif(btrim(p->>'sistema'), ''), 'FDV'),
    btrim(coalesce(p->>'categoria', 'Dúvida operacional')),
    coalesce(nullif(lower(btrim(p->>'urgencia')), ''), 'normal'),
    btrim(coalesce(p->>'assunto', '')),
    btrim(coalesce(p->>'descricao', '')),
    'suporte@macuxifdv.com.br',
    coalesce(nullif(lower(btrim(p->>'status_envio')), ''), 'enviado')
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'protocolo', v_row.protocolo,
    'email_destino', v_row.email_destino,
    'status_envio', v_row.status_envio,
    'created_at', v_row.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION plataforma.biblioteca_autenticar_por_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION plataforma.biblioteca_listar_manuais(boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION plataforma.biblioteca_obter_manual(text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION plataforma.biblioteca_pesquisar_manuais(text, boolean, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION plataforma.suporte_registrar_chamado(jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION plataforma.biblioteca_autenticar_por_email(text) TO macuxi_app, macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.biblioteca_listar_manuais(boolean, text) TO macuxi_app, macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.biblioteca_obter_manual(text, boolean) TO macuxi_app, macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.biblioteca_pesquisar_manuais(text, boolean, integer) TO macuxi_app, macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.suporte_registrar_chamado(jsonb) TO macuxi_app, macuxi_portal;
