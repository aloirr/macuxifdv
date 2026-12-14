import { setTimeout as pausa } from 'node:timers/promises';

export async function capturarTeclado(d, nome) {
  async function conferir() {
    if (await d.tecladoVisivel() !== true) throw Error('Teclado ausente.');
    if (nome === 'cliente-inclusao-teclado' &&
        (!await d.procurar('novo-cliente-nome-focado', true) || !await d.procurar('novo-cliente-salvar', true)))
      throw Error('Nome ou rodapé indisponível.');
  }
  await conferir();
  const foto = await d.foto();
  await conferir();
  return foto;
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

export function seletor(id) {
  if (id === 'rota-rotulo-cliente' || id === 'novo-cliente-rotulo-nome') {
    const rota = id === 'rota-rotulo-cliente';
    const area = (rota ? 'rota-folha' : 'folha-novo-cliente') + '-rolagem';
    // O React Native também expõe o cabeçalho de grupo como android.view.View.
    const rotulo = '(@class="android.widget.TextView" or @class="android.view.View") and @clickable="false"'
      + (rota ? ' and @text="Cliente"' : ' and (@text="Nome" or @text="Nome*" or @text="Nome *" or @content-desc="Nome")')
      + ' and ancestor::*[@resource-id="' + area + '"]';
    return rotulo + ' and count(//*[' + rotulo + ']) = 1';
  }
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
    async rolar(sentido, ancora, busca) {
      const r = await retangulo();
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

export async function achar(d, id, sentido, ancora) {
  const vertical = sentido?.vertical;
  if (sentido && typeof sentido === 'object' && !['new-order', 'popup-item-rolagem'].includes(vertical))
    throw Error('Área de rolagem inválida.');
  for (let i = 0; i < 6; i++) {
    const area = vertical && { id: vertical, elementId: await d.procurar(vertical, true) };
    if (area && !area.elementId) throw Error('Área de rolagem ausente.');
    if (await d.procurar(id, true, area)) return;
    if (i < 5) await d.rolar(sentido, ancora, area ?? {});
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
