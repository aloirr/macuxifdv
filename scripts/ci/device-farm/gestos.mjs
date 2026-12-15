import { setTimeout as pausa } from 'node:timers/promises';

async function capturarComProva(d, conferir) {
  await conferir();
  const foto = await d.foto();
  await conferir();
  return foto;
}

export const linhasDaFicha = {
  contatos: 'cliente-contatos-ultimo',
  performance: 'cliente-indicadores-visitas',
  fim: 'observacoes-cliente',
};

function conferirPrazo(limite) {
  if (Date.now() >= limite) throw Error('Janela encerrada.');
}

async function conferirPesquisa(d, estado) {
  const id = 'pesquisa.responder';
  const elementId = await d.procurar(id, true);
  const visivel = alvo => d.procurar(alvo, true, { id, elementId, inteiro: true });
  const erro = 'pesquisa.pergunta-1.erro';
  if (!elementId) throw Error('Pesquisa fechada.');
  if (estado === 'rodape') {
    if (!await visivel('pesquisa.pergunta-9.codigo') || !await d.procurar('pesquisa.descartar', true)
        || !await d.procurar('pesquisa.enviar', true))
      throw Error('Pesquisa fora do último campo.');
  } else if (estado === 'obrigatorias') {
    if (!await visivel('pesquisa.pergunta-1') || !await visivel(erro) || !await visivel('pesquisa.pergunta-1.sim'))
      throw Error('Pesquisa sem o primeiro cartão e seu erro visíveis.');
  } else if (!await visivel('pesquisa-sim-marcado') || await d.procurar(erro)) {
    throw Error('Pesquisa sem comprovação da resposta corrigida.');
  }
}

async function conferirDecisao(d, estado) {
  const minimo = 'texto:Mínimo de 3 caracteres.';
  if (estado === 'retorno') {
    if (await d.procurar('gestor-folha-decidir') || !await d.procurar('gestor-fila-resumo', true))
      throw Error('Decisão sem retorno à fila.');
  } else if (estado === 'motivo') {
    if (!await d.procurar(minimo, true)) throw Error('Decisão sem orientação do motivo.');
  } else if (await d.tecladoVisivel() !== false || !await d.procurar('gestor-motivo-preenchido', true)
      || !await d.procurar('gestor-decidir-confirmar', true) || !await d.procurar('gestor-folha-decidir-rodape', true)
      || await d.procurar('contem:Escreva o motivo com pelo menos') || await d.procurar(minimo)) {
    throw Error('Decisão sem comprovação do motivo corrigido.');
  }
}

// Só registrar o estado se ele permanecer durante a captura. Não rolar
// para consertar a posição, repetir o toque ou aproveitar a imagem de falha.
export async function capturarEtapa(d, nome, limite = Infinity) {
  const ficha = /^cliente-ficha-(contatos|performance|fim)$/.exec(nome);
  if (ficha) {
    let antes;
    return capturarComProva(d, async () => {
      conferirPrazo(limite);
      const id = 'cliente-rolagem';
      const elementId = await d.procurar(id, true);
      const linha = elementId && await d.procurar(linhasDaFicha[ficha[1]], true, { id, elementId, inteiro: true });
      if (!linha) throw Error('Ficha sem a linha inteira na área ativa.');
      if (antes && (antes.elementId !== elementId || antes.linha !== linha))
        throw Error('Ficha ou linha substituída durante a captura.');
      antes = { elementId, linha };
      conferirPrazo(limite);
    });
  }
  if (nome === 'cliente-historico-datas-invalidas') return capturarComProva(d, async () => {
    if (await d.tecladoVisivel() !== false || !await d.procurar('historico-de-preenchido', true)
        || !await d.procurar('historico-data-invalida', true)) throw Error('Histórico sem a data inválida e o aviso correspondente.');
  });
  const pesquisa = /^pesquisa-validacao-(rodape|obrigatorias|corrigida)$/.exec(nome);
  if (pesquisa) return capturarComProva(d, () => conferirPesquisa(d, pesquisa[1]));
  const decisao = /^gestao-(?:devolver|rejeitar)-(motivo|preenchido|retorno)$/.exec(nome);
  if (decisao) return capturarComProva(d, () => conferirDecisao(d, decisao[1]));
  const endereco = /^venda-endereco-(campo|gestao)-edicao$/.test(nome);
  return endereco || nome.endsWith('-teclado') ? capturarTeclado(d, nome, endereco) : d.foto();
}

export async function capturarTeclado(d, nome, endereco = false) {
  const diagnostico = /^inicio-diagnostico-(campo|gestao)-teclado$/.test(nome);
  const motivo = /^gestao-(devolver|rejeitar)-teclado$/.test(nome);
  async function conferir() {
    if (await d.tecladoVisivel() !== true) throw Error('Teclado ausente.');
    if (endereco && !await d.procurar('endereco-complemento-focado', true)) throw Error('Complemento indisponível.');
    if (diagnostico && !await d.procurar('diagnostico-descricao-focada', true)) throw Error('Descrição sem foco.');
    if (motivo && !await d.procurar('gestor-motivo-focado', true)) throw Error('Motivo preenchido sem foco.');
    if (nome === 'cliente-inclusao-teclado' &&
        (!await d.procurar('novo-cliente-nome-focado', true) || !await d.procurar('novo-cliente-salvar', true)))
      throw Error('Nome ou rodapé indisponível.');
  }
  return capturarComProva(d, conferir);
}

export async function recolherTeclado(d, pacote, limite = Infinity, folha) {
  const ativa = async () => Date.now() < limite && await d.pacote() === pacote;
  // Em Modal, hideKeyboard pode acionar Voltar e descartar a folha. O ScrollView
  // com keyboardShouldPersistTaps="handled" tira o foco com um toque no texto inerte.
  if (folha) {
    if (!await ativa() || !await d.procurar(folha.ancora, true) || !await d.procurar(folha.alvo, true) || !await ativa())
      throw Error('Tela indisponível.');
    await d.toques(folha.alvo, 1);
  } else await d.ocultarTeclado();
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    await pausa(300);
    if (!await ativa()) throw Error('Tela indisponível.');
    if (await d.tecladoVisivel() !== false) continue;
    if (folha && (!await d.procurar(folha.ancora, true) || (folha.valor && !await d.procurar(folha.valor))
        || !await ativa())) throw Error('Tela indisponível.');
    return;
  }
  throw Error('Teclado aberto.');
}

// Os únicos destinos permitidos são telas conhecidas do APK da sessão.
export function destino(pacote, caminho) {
  const variante = /^br\.com\.macuxi\.(campo|gestao)$/.exec(pacote)?.[1];
  const permitidos = [
    '/', '/trocar-senha', '/esqueci-senha', '/atualizar-app', '/m/notificacoes', '/m/rascunhos',
    '/pdf?arquivo=bbbbbbbb-0003-4000-8000-000000000001', '/pdf?arquivo=bbbbbbbb-0003-4000-8000-000000000002',
  ];
  if (variante === 'campo') permitidos.push('/m/novo-cliente', '/m/metas',
    '/m/adicionar-ao-orcamento?produtoId=aaaaaaaa-0003-4000-8000-000000000001&nome=Pastilha');
  if (!variante || !permitidos.includes(caminho)) throw Error('Destino fora do roteiro.');
  return { url: 'macuxi' + variante + '://' + caminho, package: pacote };
}

// Os rótulos vêm do roteiro fechado. Jamais tocar no EditText de mesmo nome
// nem escolher o primeiro entre dois textos iguais na área da folha.
function unico(filtro) {
  return filtro + ' and count(//*[' + filtro + ']) = 1';
}

function rotuloInerte(folha, nome, { obrigatorio, grupo, campo } = {}) {
  const textos = ['@text="' + nome + '"'];
  if (obrigatorio) textos.push('@text="' + nome + '*"', '@text="' + nome + ' *"');
  if (folha !== 'rota-folha') textos.push('@content-desc="' + nome + '"');
  // O kit oculta o texto repetido do leitor de tela. A View do rótulo fica
  // imediatamente antes da entrada. Se existir, não recorrer ao texto antigo.
  const legado = '(@class="android.widget.TextView" or @class="android.view.View") and (' + textos.join(' or ') + ')';
  let alvo = legado;
  if (campo) {
    const marca = '@resource-id="' + campo + '-rotulo"';
    const caixa = '(@class="android.view.View" or @class="android.view.ViewGroup") and ' + marca
      + ' and @focusable="false" and not(.//*[@clickable="true" or @focusable="true"])'
      + ' and following-sibling::*[1][@resource-id="' + campo + '"] and count(//*[' + marca + ']) = 1';
    alvo = '(' + caixa + ') or (' + legado + ' and not(//*[' + marca + ']))';
  }
  return unico('@clickable="false" and (' + alvo + ') and ancestor::*[@resource-id="' + folha + '-rolagem"]'
    + (grupo ? ' and ancestor::*[@resource-id="' + grupo + '"]' : ''));
}

export function seletor(id) {
  if (id === 'cliente-rolagem') return '@resource-id="cliente-rolagem" and @class="android.widget.ScrollView" and @displayed="true"';
  if (id === 'pesquisa-sim-marcado') return '@resource-id="pesquisa.pergunta-1.sim" and @checked="true"';
  if (id === 'rota-rotulo-cliente') return rotuloInerte('rota-folha', 'Cliente');
  if (id === 'novo-cliente-rotulo-nome') return rotuloInerte('folha-novo-cliente', 'Nome', {
    obrigatorio: true, campo: 'novo-cliente-razao_social',
  });
  if (id === 'historico-rotulo-de') return rotuloInerte('folha-filtrar-notas', 'De', {
    grupo: 'filtro-datas', campo: 'filtro-datas-de',
  });
  if (id === 'diagnostico-rotulo-descricao') return rotuloInerte('diagnostico-folha', 'O que aconteceu?');
  if (id === 'diagnostico-descricao-focada') return unico('@class="android.widget.EditText" and @resource-id="diagnostico-descricao"'
    + ' and @focused="true" and ancestor::*[@resource-id="diagnostico-folha-rolagem"]');
  if (id === 'gestor-rotulo-motivo') return rotuloInerte('gestor-folha-decidir', 'Motivo', {
    obrigatorio: true, campo: 'gestor-decidir-motivo',
  });
  if (id === 'endereco-rotulo-complemento') return rotuloInerte('folha-endereco-pedido', 'Complemento', {
    campo: 'endereco-complemento',
  });
  if (id === 'endereco-complemento-preenchido') return unico('@class="android.widget.EditText" and @resource-id="endereco-complemento"'
    + ' and @text="Sala de teste" and ancestor::*[@resource-id="folha-endereco-pedido-rolagem"]');
  if (id === 'endereco-complemento-focado') return seletor('endereco-complemento-preenchido') + ' and @focused="true"';
  if (id === 'campo:De') return unico('@class="android.widget.EditText" and @content-desc="De"'
    + ' and (@resource-id="filtro-datas-de" or (not(@resource-id) or @resource-id="")'
    + ' and not(//*[@resource-id="filtro-datas-de" or @resource-id="filtro-datas-de-rotulo"]))'
    + ' and ancestor::*[@resource-id="filtro-datas"] and ancestor::*[@resource-id="folha-filtrar-notas-rolagem"]');
  if (id === 'historico-de-preenchido') return seletor('campo:De') + ' and @text="31/02/2026"';
  if (id === 'historico-data-invalida') return '@resource-id="filtro-datas-erro" and @text="Data inicial inválida. Confira dia, mês e ano."'
    + ' and ancestor::*[@resource-id="folha-filtrar-notas-rolagem"]';
  if (id === 'gestor-motivo-preenchido') return unico('@class="android.widget.EditText" and @resource-id="gestor-decidir-motivo"'
    + ' and @text="Revisar quantidade de teste" and ancestor::*[@resource-id="gestor-folha-decidir-rolagem"]');
  if (id === 'gestor-motivo-focado') return seletor('gestor-motivo-preenchido') + ' and @focused="true"';
  if (id === 'rota-busca-preenchida') return '@resource-id="rota-filtro-cliente" and @text="SemVisitaXYZ"';
  if (id === 'novo-cliente-nome-preenchido') return '@resource-id="novo-cliente-razao_social" and @text="Loja Teste FDV"';
  if (id === 'novo-cliente-nome-focado') return seletor('novo-cliente-nome-preenchido') + ' and @focused="true"';
  if (id === 'esqueci-email-focado') return '@resource-id="esqueci.email" and @focused="true"';
  // Uma consulta à árvore visível. Não ler o valor dos campos nem clicar no controle.
  if (id === 'servidor-exposto') return [
    '@resource-id="login.alterar-servidor"', 'starts-with(@resource-id,"login.servidor-")',
    'starts-with(@resource-id,"profile-server")', 'starts-with(@text,"Alterar servidor")',
    'starts-with(@content-desc,"Alterar servidor")', '@text="Testar e salvar"',
    'starts-with(@text,"https://")', 'starts-with(@text,"http://")',
  ].join(' or ');
  // No Início o shell pode receber o sino do provedor de cabeçalho.
  if (id === 'sino-inicio') return '@resource-id="inicio-sino" or @resource-id="sino"';
  // O chip provisório de carga tem o mesmo ID. Só verificar ausência do botão após o saldo.
  if (id === 'catalogo-estoque-ALFA-001')
    return '@resource-id="catalogo-estoque-ALFA-001" and (@content-desc="Estoque 15" or @content-desc="Em estoque")';
  if (id === 'estoque-duas-filiais')
    return '@resource-id="estoque-folha" and count(.//*[starts-with(@resource-id,"estoque-folha-linha-")]) = 2';
  if (id === 'estoque-zerado')
    return '@resource-id="produto-estoque" and (@content-desc="Estoque 0" or @content-desc="Sem estoque")';
  const texto = id.slice(id.indexOf(':') + 1);
  if (!texto || /["\r\n]/.test(texto)) throw Error('Seletor inválido.');
  if (id.startsWith('campo:')) return '@class="android.widget.EditText" and @content-desc="' + texto + '"';
  if (id.startsWith('texto:')) return '@text="' + texto + '"';
  if (id.startsWith('descricao:')) return '@content-desc="' + texto + '"';
  if (id.startsWith('prefixo:')) return 'starts-with(@resource-id,"' + texto + '")';
  if (id.startsWith('contem:')) return 'contains(@text,"' + texto + '")';
  return '@resource-id="' + id + '"';
}

export function gestos(enviar, post, esperar) {
  const comando = (nome, args) => post('/execute/sync', { script: 'mobile: ' + nome, args: [args] });
  const elemento = async id => decodeURIComponent((await esperar(id)).slice('/element/'.length));
  const retangulo = async id => enviar('GET', (id ? await esperar(id) : '/window') + '/rect');
  async function pressionar(id, n, duracao, intervalo = 0) {
    const r = await retangulo(id);
    if (!(r.width > 0 && r.height > 0)) throw Error('Controle sem área de toque.');
    const actions = [{ type: 'pointerMove', duration: 0, x: Math.floor(r.x + r.width / 2), y: Math.floor(r.y + r.height / 2) }];
    for (let i = 0; i < n; i++) {
      actions.push({ type: 'pointerDown', button: 0 }, { type: 'pause', duration: duracao }, { type: 'pointerUp', button: 0 });
      if (intervalo) actions.push({ type: 'pause', duration: intervalo });
    }
    await post('/actions', { actions: [{ type: 'pointer', id: 'dedo', parameters: { pointerType: 'touch' }, actions }] });
  }
  return {
    rota: (pacote, caminho) => comando('deepLink', destino(pacote, caminho)),
    zoom: async id => comando('pinchOpenGesture', { elementId: await elemento(id), percent: 0.55 }),
    // Um único ponteiro, com a duração do roteiro. Não repetir se a resposta se perder.
    segure: (id, duracao) => pressionar(id, 1, duracao),
    toques: (id, n) => pressionar(id, n, 50, 95),
    async rolar(sentido, ancora, busca, limite = Infinity) {
      const r = await retangulo();
      conferirPrazo(limite);
      if (busca?.elementId) return comando('scrollGesture', {
        elementId: busca.elementId, direction: 'down', percent: 0.65, speed: r.height,
      });
      // A busca parte acima do rodapé fixo e evita lançar a lista além da pergunta seguinte.
      // scrollGesture recebe o sentido da lista, inverso ao do dedo em swipeGesture.
      if (busca && !ancora) return comando('scrollGesture', {
        left: Math.floor(r.width * 0.1), width: Math.floor(r.width * 0.8),
        top: Math.floor(r.height * 0.22), height: Math.floor(r.height * 0.46),
        direction: sentido === 'cima' ? 'up' : 'down', percent: 0.9, speed: r.height,
      });
      const faixa = ancora ? await retangulo(ancora) : r;
      return comando('swipeGesture', {
        left: Math.floor(r.width * 0.1), width: Math.floor(r.width * 0.8),
        top: Math.floor(faixa.y + faixa.height * 0.19), height: Math.floor(faixa.height * 0.62),
        direction: ancora ? 'left' : sentido === 'cima' ? 'down' : 'up', percent: 0.75,
      });
    },
  };
}

export async function achar(d, id, sentido, ancora, limite = Infinity, pacote) {
  const vertical = sentido?.vertical;
  if (sentido && typeof sentido === 'object' && !['new-order', 'popup-item-rolagem', 'periodo-rolagem', 'pesquisa.responder', 'cliente-rolagem'].includes(vertical))
    throw Error('Área de rolagem inválida.');
  for (let i = 0; i < 6; i++) {
    conferirPrazo(limite);
    const area = vertical && { id: vertical, elementId: await d.procurar(vertical, true) };
    if (area && !area.elementId) throw Error('Área de rolagem ausente.');
    if (vertical === 'pesquisa.responder' || vertical === 'cliente-rolagem') area.inteiro = true;
    if (await d.procurar(id, true, area)) return;
    if (i === 5) break;
    conferirPrazo(limite);
    if (vertical === 'cliente-rolagem' && pacote && await d.pacote() !== pacote) throw Error('Ficha fora do aplicativo.');
    conferirPrazo(limite);
    await d.rolar(sentido, ancora, area ?? {}, limite);
  }
  throw Error('Opção ausente.');
}

// O menu comum é obrigatório quando a aba não cabe. Não contornar licença ou
// perfil tentando outros destinos. O retorno indica se a origem foi Mais.
export async function abrirMenu(d, id, registrar) {
  if (await d.procurar('tab-' + id)) {
    await d.tocar('tab-' + id);
    return false;
  }
  await d.tocar('tab-mais');
  await d.esperar('tela-mais');
  const opcao = 'mais-' + id;
  await achar(d, opcao);
  if (registrar) await registrar(opcao, opcao, 6500, '/mais');
  await d.tocar(opcao);
  return true;
}
