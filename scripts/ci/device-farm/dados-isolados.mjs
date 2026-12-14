// Executar só no banco recém-criado de criarBancoDeTeste. A fixture compartilhada
// continua sem as licenças usadas no ensaio e sem contas de acesso adicionais.
import { createHash } from 'node:crypto';
import { encode } from 'jpeg-js';
import { criarRepositorioPostgres } from '@macuxi/gestor/api';
import { DOIS_TENANTS } from '@macuxi/db/teste';

const A = DOIS_TENANTS.A;
const empresa = A.tenantId;
const perfis = ['vendedor', 'promotor', 'gerente', 'supervisor'];
const perfisPorApp = { campo: perfis.slice(0, 2), gestao: perfis.slice(2) };

export function contaIsolada(variante, perfil) {
  if (!Object.hasOwn(perfisPorApp, variante) || !perfisPorApp[variante].includes(perfil))
    throw new Error('Perfil incompatível com o aplicativo.');
  const vendas = perfil === 'promotor' ? ['promotor'] : ['vendedor'];
  const modulos = ['core', 'catalogo', 'treinamento', 'pesquisa', ...vendas];
  if (variante === 'gestao') modulos.push('gestor');
  return { perfil, modulos, email: perfil + '@example.invalid' };
}

// Imagem sintética de calibração. Os quatro quadrantes permitem observar
// orientação, enquadramento e zoom sem fotos de lojas ou acesso a CDN.
function imagemDeTeste() {
  const width = 480, height = 360;
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cor = y < height / 2 ? (x < width / 2 ? 0x1b435dff : 0xe7af42ff)
        : (x < width / 2 ? 0x42877eff : 0xf4efe6ff);
      data.writeUInt32BE(cor, (y * width + x) * 4);
    }
  }
  return encode({ width, height, data }, 85).data;
}

export function midiasLocais() {
  const mapa = new Map();
  return {
    foto: imagemDeTeste(),
    arquivos: {
      gravar: async (chave, bytes) => { mapa.set(chave, bytes); },
      ler: async chave => mapa.get(chave) ?? null,
      remover: async chave => { mapa.delete(chave); },
      tamanho: async chave => mapa.get(chave)?.length ?? null,
    },
  };
}

async function prepararFotos(c, { foto, arquivos }) {
  const sha = createHash('sha256').update(foto).digest('hex');
  const pdv = await c.query(`update plataforma.arquivo
    set tamanho_bytes = $2, sha256 = $3, largura_px = 480, altura_px = 360
    where tenant_id = $1 and finalidade = 'pdv' and perfis_leitura is null and situacao = 'recebido'
    returning chave_armazenamento`, [empresa, foto.length, sha]);
  for (const linha of pdv.rows) await arquivos.gravar(linha.chave_armazenamento, foto);
  await c.query(`update catalogo.produto_midia set url = 'https://127.0.0.1:18443/amostra.jpg'
    where tenant_id = $1 and tipo = 'foto' and url is not null`, [empresa]);
}

async function trilha(c) {
  const { rows: [curso] } = await c.query(`insert into treinamento.trilha
    (tenant_id, titulo, status, publicada_em, publico_perfis)
    values ($1,'Visita ao cliente','publicada',now(),$2) returning id`, [empresa, perfis]);
  const { rows: [modulo] } = await c.query(`insert into treinamento.modulo_trilha
    (tenant_id,trilha_id,ordem,titulo) values ($1,$2,0,'Atendimento') returning id`, [empresa, curso.id]);
  const { rows: [licao] } = await c.query(`insert into treinamento.licao
    (tenant_id,trilha_id,modulo_id,ordem,titulo,texto,duracao_estimada_seg)
    values ($1,$2,$3,0,'Preparar a visita','Confira a rota e consulte a ficha do cliente antes de sair.',1)
    returning id`, [empresa, curso.id, modulo.id]);
  const { rows: [quiz] } = await c.query(`insert into treinamento.quiz
    (tenant_id,trilha_id,licao_id) values ($1,$2,$3) returning id`, [empresa, curso.id, licao.id]);
  for (const [ordem, pergunta, certa, errada] of [
    [0, 'Onde consultar as visitas de hoje?', 'Na rota', 'No catálogo'],
    [1, 'Onde conferir o endereço do cliente?', 'Na ficha do cliente', 'No ranking'],
  ]) {
    const { rows: [questao] } = await c.query(`insert into treinamento.questao
      (tenant_id,trilha_id,quiz_id,ordem,enunciado) values ($1,$2,$3,$4,$5) returning id`,
    [empresa, curso.id, quiz.id, ordem, pergunta]);
    const id = n => 'aaab0000-0000-4000-8000-00000000000' + (ordem * 2 + n);
    await c.query(`insert into treinamento.alternativa (tenant_id,trilha_id,questao_id,id,ordem,texto,correta)
      values ($1,$2,$3,$4,0,$5,true), ($1,$2,$3,$6,1,$7,false)`,
    [empresa, curso.id, questao.id, id(1), certa, id(2), errada]);
  }
}

async function pesquisaGestao(c) {
  // A versão publicada da fixture é imutável e se destina só ao Campo.
  const { rows: [pesquisa] } = await c.query(
    'insert into pesquisa.questionario (tenant_id) values ($1) returning id', [empresa]);
  const r = await c.query(`insert into pesquisa.questionario_versao
    (tenant_id,questionario_id,numero,status,titulo,publico_alvo,vigencia_inicio,perguntas,publicada_em,publicada_por)
    select tenant_id,$2,1,status,titulo,jsonb_set(publico_alvo,'{perfis}',to_jsonb($3::text[])),
           vigencia_inicio,perguntas,now(),publicada_por
    from pesquisa.questionario_versao where tenant_id = $1 and titulo = 'Exposição na loja' and status = 'publicada'`,
  [empresa, pesquisa.id, perfisPorApp.gestao]);
  if (r.rowCount !== 1) throw new Error('Pesquisa da empresa de teste ausente.');
}

async function agenda(c, usuario) {
  await c.query(`insert into core.notificacao (id,tenant_id,usuario_id,tipo,titulo,corpo,autor_id,envio_id)
    values ('aabb1000-0000-4000-8000-000000000001',$1,$2,'recado','Reunião de equipe',
            'Traga os resultados da última visita.',$3,gen_random_uuid())`, [empresa, usuario, A.usuarios.admin]);
  await c.query(`with tarefa as (
      insert into core.tarefa (tenant_id,autor_id,titulo,prazo,tipo,alvo)
      values ($1,$3,'Conferir a vitrine',(now() at time zone 'America/Manaus')::date + 2,'simples','usuarios')
      returning id)
    insert into core.tarefa_destinatario (id,tenant_id,tarefa_id,usuario_id)
    select 'aabb1000-0000-4000-8000-000000000002',$1,id,$2 from tarefa`,
  [empresa, usuario, A.usuarios.admin]);
}

// Paradas sem visita anterior permitem abrir o check-in e a trava de visita
// em andamento sem alterar os registros que sustentam o histórico da ficha.
async function paradas(c) {
  for (const [ordem, nome] of [[0, 'Auto Peças Quatro'], [1, 'Auto Peças Cinco']]) {
    const id = 'aabb1000-0000-4000-8000-00000000000' + (ordem + 4);
    await c.query(`insert into core.cliente (tenant_id,id,razao_social,nome_fantasia,cidade,uf,external_id)
      values ($1,$2,$3,$3,'Manaus','AM',$4)`, [empresa, id, nome, 'LOJA-' + (ordem + 4)]);
    for (const [papel, usuario, rota, primeira] of [
      ['vendedor', A.usuarios.vendedor1, A.rotas.vendedor1, 3],
      ['promotor', A.usuarios.promotor, A.rotas.promotor, 2],
    ]) {
      await c.query(`insert into core.carteira (tenant_id,cliente_id,usuario_id,papel)
        values ($1,$2,$3,$4)`, [empresa, id, usuario, papel]);
      const r = await c.query(`insert into core.rota_parada (tenant_id,rota_id,usuario_id,data,cliente_id,sequencia)
        select tenant_id,id,usuario_id,data,$4,$5 from core.rota
        where tenant_id = $1 and id = $2 and usuario_id = $3`, [empresa, rota, usuario, id, primeira + ordem]);
      if (r.rowCount !== 1) throw new Error('Rota de teste ausente.');
    }
  }
  const id = 'aabb1000-0000-4000-8000-000000000006';
  await c.query(`insert into core.cliente (id,tenant_id,razao_social,nome_fantasia,cidade,uf,origem_cadastro,
      status_cadastro,revisao_cadastro,motivo_recusa)
    values ($1,$2,'Auto Peças Seis','Auto Peças Seis','Manaus','AM','campo','recusado',1,'Confira o endereço.')`,
  [id, empresa]);
  await c.query(`insert into core.cliente_pre_cadastro_tentativa (tenant_id,cliente_id,revisao,origem,
      corrigido_por,corrigido_por_perfil,enviado_em,resultado,respondido_em,motivo)
    values ($1,$2,1,'campo',$3,'vendedor',now() - interval '1 hour','recusado',now(),'Confira o endereço.')`,
  [empresa, id, A.usuarios.vendedor1]);
  await c.query(`insert into core.carteira (tenant_id,cliente_id,usuario_id,papel)
    values ($1,$2,$3,'vendedor')`, [empresa, id, A.usuarios.vendedor1]);
}

async function orcamento(c) {
  const r = await c.query(`with novo as (
    insert into vendedor.pedido (id,tenant_id,cliente_id,vendedor_id,autor_id,tipo,status,recebido_em,
      orcamento_validade,cliente_nome,cliente_resumo,vendedor_nome,tabela_preco_id,
      condicao_pagamento_id,condicao_pagamento_descricao,total_tabela_cents,total_cents)
    select 'aabb1000-0000-4000-8000-000000000003',tenant_id,cliente_id,vendedor_id,autor_id,'orcamento','received',
      now() - interval '1 day', (now() at time zone 'America/Manaus')::date + 7,cliente_nome,cliente_resumo,
      vendedor_nome,tabela_preco_id,condicao_pagamento_id,condicao_pagamento_descricao,100000,100000
    from vendedor.pedido where tenant_id = $1 and id = $2 returning id,tenant_id)
    insert into vendedor.pedido_item (id,tenant_id,pedido_id,sequencia,produto_id,quantidade,preco_tabela_cents,
      preco_unitario_cents,total_cents,produto_sku,produto_nome,unidade)
    select gen_random_uuid(),novo.tenant_id,novo.id,1,p.id,1,100000,100000,100000,p.sku,p.nome,p.unidade
    from novo join core.produto p on p.tenant_id = novo.tenant_id and p.sku = 'ALFA-001'`, [empresa, A.pedidos.p1]);
  if (r.rowCount !== 1) throw new Error('Orçamento de teste incompleto.');
}

// RN-CAT-19 reconhece o modelo a partir de três produtos. Não mudar ALFA-001,
// nem cadastrar preço ou saldo para ALFA-002, usado na verificação de estoque zero.
async function catalogoVisual(c, perfil, usuario) {
  const aplicacoes = 'Fiat Uno 1.0 2019 a 2021; Fiat Palio 1.0 2019 a 2021; Ford Fiesta 1.0 2019 a 2021';
  const r = await c.query(`with novos as (
    insert into core.produto (tenant_id,sku,nome,marca,categoria,unidade,ativo)
    select $1,'ZZ-00'||n,'Vedação de teste '||n,'Teste','Vedações','PC',true
    from generate_series(1,3) n returning tenant_id,id,sku,nome,marca,categoria),
    busca as (
      insert into catalogo.produto_busca (tenant_id,produto_id,sku,nome,marca,categoria,ativo,aplicacao)
      select tenant_id,id,sku,nome,marca,categoria,true,$2 from novos)
    insert into catalogo.produto_conteudo (tenant_id,produto_id,aplicacoes)
    select tenant_id,id,$2 from novos`, [empresa, aplicacoes]);
  if (r.rowCount !== 3) throw Error('Catálogo de veículos incompleto.');
  // Em cada variante, um perfil consulta duas filiais e o outro mantém só a padrão.
  if (perfil === 'vendedor') {
    await c.query(`insert into core.usuario_filial (tenant_id,usuario_id,filial_id)
      select tenant_id,$2,id from core.filial
      where tenant_id = $1 and codigo = '0002' and ativo and deleted_at is null`, [empresa, usuario]);
  }
  const filiais = await c.query(`select filial_id from core.usuario_filial
    where tenant_id = $1 and usuario_id = $2 and deleted_at is null`, [empresa, usuario]);
  if (filiais.rowCount !== (['vendedor', 'supervisor'].includes(perfil) ? 2 : 1))
    throw Error('Filiais de venda incompatíveis com o perfil de teste.');
}

// A fixture do Vendedor já traz o pedido pendente. O Gestor lê a projeção,
// normalmente produzida pelo worker, que não roda na API descartável.
async function aprovacaoGestao(c) {
  const { rows: [p] } = await c.query(`select p.id as pedido_id,p.vendedor_id,p.cliente_id,p.numero as pedido_numero,
      p.recebido_em,p.desconto_pct,p.total_cents,a.nivel,a.motivo
    from vendedor.pedido p join vendedor.pedido_aprovacao a on a.tenant_id = p.tenant_id and a.pedido_id = p.id
    where p.tenant_id = $1 and p.id = $2 and p.status = 'pending_approval'
      and a.estado = 'pendente' and a.motivo = 'desconto' and a.nivel = 'gerente'`, [empresa, A.pedidos.p2]);
  if (!p) throw Error('Aprovação fictícia ausente.');
  const solicitada_em = p.recebido_em.toISOString();
  const projecao = await criarRepositorioPostgres().aplicar({ db: c, tenant_id: empresa }, [{
    evento_id: 'aabb1000-0000-4000-8000-000000000004', nome: 'vendedor.pedido.aprovacao_solicitada@2',
    ocorrido_em: solicitada_em, payload: {
      pedido_id: p.pedido_id, vendedor_id: p.vendedor_id, cliente_id: p.cliente_id, pedido_numero: p.pedido_numero,
      solicitada_em, nivel: p.nivel, motivos: [p.motivo], desconto_efetivo_pct: Number(p.desconto_pct),
      total_cents: Number(p.total_cents), credito: null, historico: null, inadimplencia: null,
      aprovacoes: [{ motivo: p.motivo, nivel: p.nivel, texto: 'Desconto acima da alçada' }],
    },
  }]);
  if (projecao.contagem.aplicado !== 1) throw Error('Aprovação não projetada na Gestão.');
}

export async function prepararCenarios(c, conta, midias) {
  const { perfil, email, modulos } = conta;
  const r = await c.query(`update core.usuario set email = $1
    where tenant_id = $2 and perfil = $3 and email = $4 returning id`,
  [email, empresa, perfil, perfil + '@exemplo.com.br']);
  if (r.rowCount !== 1) throw new Error('Perfil fictício ausente.');
  await c.query(`insert into plataforma.tenant_modulo (tenant_id,modulo,plano)
    select $1,m,'piloto' from unnest($2::text[]) m on conflict (tenant_id,modulo) where deleted_at is null do nothing`,
  [empresa, modulos]);
  await c.query(`insert into plataforma.perfil_modulo (tenant_id,perfil,modulo)
    select $1,$2,m from unnest($3::text[]) m on conflict (tenant_id,perfil,modulo) where deleted_at is null do nothing`,
  [empresa, perfil, modulos]);
  await prepararFotos(c, midias);
  await agenda(c, r.rows[0].id);
  await trilha(c);
  await paradas(c);
  await catalogoVisual(c, perfil, r.rows[0].id);
  if (modulos.includes('gestor')) {
    await pesquisaGestao(c);
    await aprovacaoGestao(c);
  }
  if (modulos.includes('vendedor')) await orcamento(c);
}
