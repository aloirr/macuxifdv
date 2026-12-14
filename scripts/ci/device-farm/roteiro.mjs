// Cliente W3C do Appium 3 (UiAutomator2). Só fala com o servidor do próprio host.
// Não gravar XML, texto de campos, respostas WebDriver, e-mail ou senha no relatório.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pausa } from 'node:timers/promises';

import { createHash } from 'node:crypto';
import { abrirMenu, capturarEtapa, gestos, recolherTeclado, seletor } from './gestos.mjs';
import { permissoes } from './permissoes.mjs';

const elemento = 'element-6066-11e4-a52e-4f735466cecf';

export function simularDisponibilidade(casos) {
  return Boolean(casos?.some(c => c.id === 'venda-assistente'));
}

export function appium(requisitar = fetch) {
  let sessao = '';
  async function enviar(metodo, caminho, dados) {
    const resposta = await requisitar('http://127.0.0.1:4723/session' + sessao + caminho, {
      method: metodo, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dados), redirect: 'error', signal: AbortSignal.timeout(sessao ? 15000 : 60000),
    });
    if (!resposta.ok) throw new Error('Comando do Appium recusado.');
    return (await resposta.json()).value;
  }
  const post = (caminho, dados = {}) => enviar('POST', caminho, dados);
  const mobile = nome => post('/execute/sync', { script: 'mobile: ' + nome, args: [] });
  // Em React Native o testID é um resource-id literal, sem o prefixo do pacote.
  async function procurar(id, exigirVisivel = false, area) {
    // O histórico pode manter outra ficha montada. Procure a linha no próprio elemento que receberá o gesto.
    const ficha = area?.id === 'cliente-rolagem';
    const raiz = ficha ? '.' : area ? '//*[' + seletor(area.id) + ']' : '';
    const origem = ficha ? '/element/' + encodeURIComponent(area.elementId) : '';
    const itens = await post(origem + '/elements', { using: 'xpath', value: raiz + '//*[' + seletor(id) + ']' });
    if ((ficha || id === 'cliente-rolagem') && itens.length !== 1) return;
    const alvo = itens[0]?.[elemento];
    if (!alvo || !exigirVisivel) return alvo;
    // O XPath também pode encontrar um campo montado fora da janela.
    const caminho = '/element/' + encodeURIComponent(alvo);
    if (!await enviar('GET', caminho + '/displayed')) return;
    const r = await enviar('GET', caminho + '/rect');
    if (!(r.width > 0 && r.height > 0)) return;
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const dentro = a => area?.inteiro
      ? r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height
      : x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height;
    if (!dentro(await enviar('GET', '/window/rect'))) return;
    // Um campo sob o rodapé pode estar na janela e fora da área rolável.
    if (area && !dentro(await enviar('GET', '/element/' + encodeURIComponent(area.elementId) + '/rect'))) return;
    return alvo;
  }
  async function esperar(id, limite = 10000) {
    const ate = Date.now() + limite;
    do {
      const alvo = await procurar(id);
      if (alvo) return '/element/' + encodeURIComponent(alvo);
      await pausa(350);
    } while (Date.now() < ate);
    throw new Error('Elemento esperado ausente.');
  }
  return {
    async abrir(app, udid, conceder, appId, casos = []) {
      const { sessionId } = await post('', { capabilities: { alwaysMatch: {
        platformName: 'Android', 'appium:automationName': 'UiAutomator2',
        'appium:app': app, 'appium:udid': udid, 'appium:deviceName': 'Android',
        'appium:autoGrantPermissions': conceder, 'appium:noReset': false, 'appium:enforceAppInstall': true,
        'appium:autoLaunch': conceder,
        'appium:newCommandTimeout': 90,
        // A animação de progresso pode nunca ficar ociosa antes de desaparecer.
        ...(casos.some(c => c.id === 'inicio-sync-completa') && { 'appium:settings[waitForIdleTimeout]': 300 }),
      } } });
      if (!sessionId) throw new Error('Appium sem sessão.');
      sessao = '/' + encodeURIComponent(sessionId);
      // Na primeira abertura o Android pode assumir o foco antes de a Activity
      // aparecer. Só lançar o APK após receber uma sessão que possa tratar o diálogo.
      if (!conceder) await post('/execute/sync', { script: 'mobile: activateApp', args: [{ appId }] });
    },
    ...permissoes(mobile, post),
    ...gestos(enviar, post, esperar),
    async reiniciar(appId) {
      for (const operacao of ['terminateApp', 'activateApp'])
        await post('/execute/sync', { script: 'mobile: ' + operacao, args: [{ appId }] });
    },
    async fechar() {
      if (sessao) await enviar('DELETE', '');
      sessao = '';
    },
    procurar, esperar,
    tocar: async id => post(await esperar(id) + '/click'),
    preencher: async (id, text) => post(await esperar(id) + '/value', { text }),
    tecladoVisivel: () => mobile('isKeyboardShown'),
    async ocultarTeclado() {
      if (await mobile('isKeyboardShown')) await mobile('hideKeyboard');
    },
    voltar: () => post('/back'),
    foto: async () => Buffer.from(await enviar('GET', '/screenshot'), 'base64'),
    pacote: () => mobile('getCurrentPackage'),
  };
}

const paginas = [
  ['core-clientes', 'customer-search'],
  ['vendedor-pedidos', 'orders'],
  ['catalogo-catalogo', 'pagina-catalogo-catalogo'],
];

async function navegar(d, variante, registrar, relatorio) {
  const gestao = variante === 'gestao';
  const rotas = [
    [gestao ? 'core-rota-gestao' : 'core-rota', 'rota-filtro'],
    ...paginas,
    ...(gestao ? [['gestor-equipe', 'gestor-equipe'], ['gestor-aprovacoes', 'gestor-aprovacoes'], ['gestor-alertas', 'gestor-alertas']] : []),
  ];
  for (const [id, tela] of rotas) {
    relatorio.etapa = id;
    await d.tocar('tab-inicio');
    await d.esperar('abrir-perfil');
    const peloMais = await abrirMenu(d, id, registrar);
    await registrar(id, tela);
    if (id === 'core-clientes' || tela === 'rota-filtro') {
      const prefixo = id === 'core-clientes' ? 'clientes' : 'rota';
      await d.tocar(prefixo + '-filtro');
      await registrar(prefixo + '-filtros', prefixo + '-folha');
      await d.voltar();
      await d.esperar(tela);
    }
    if (peloMais) {
      await d.voltar();
      await registrar('retorno-mais-' + id, 'tela-mais', 6500, '/mais');
    } else if (!(await d.procurar('tab-inicio'))) await d.voltar();
  }
}

// Mede a conexão do runner ou do host de teste, nunca a do telefone.
export async function saude(requisitar = fetch) {
  const inicio = Date.now();
  let http = null;
  const resultado = falha => ({ http, ms: Date.now() - inicio, falha });
  try {
    const r = await requisitar('https://api-homolog.macuxifdv.com.br/v1/saude', {
      redirect: 'error', signal: AbortSignal.timeout(6000),
    });
    http = r.status;
    if (http !== 200) return resultado('HTTP ' + http);
    const dados = await r.json();
    if (dados?.ok !== true || dados.servico !== 'macuxi-api') return resultado('resposta inválida');
    return resultado(dados.dependencias?.banco === 'ok' ? null : 'banco indisponível');
  } catch (erro) {
    if (erro?.name === 'TimeoutError') return resultado('tempo esgotado');
    if (['ENOTFOUND', 'EAI_AGAIN'].includes(erro?.cause?.code)) return resultado('falha de DNS');
    return resultado(http === null ? 'sem conexão' : 'resposta inválida');
  }
}

// O host registra só o resultado, sem ler corpo, cabeçalhos ou credenciais.
export function observarLoginLocal(servidor, estado) {
  estado.loginLocal = false;
  servidor.on('request', (req, res) => {
    if (req.method === 'POST' && req.url === '/v1/auth/login') {
      res.once('finish', () => { if (res.statusCode === 200) estado.loginLocal = true; });
    }
  });
}

// Encerrar também nos retornos antecipados. Se ambos falharem, conservar os
// dois motivos sanitizados, sem propagar respostas do Appium ou credenciais.
export async function dirigir(d, config, gravar, relatorio) {
  let falha;
  try {
    await executarRoteiro(d, config, gravar, relatorio);
  } catch (erro) {
    falha = erro;
  }
  try {
    await d.fechar();
  } catch {
    relatorio.resultado = 'falhou';
    relatorio.falhaEncerramento = true;
    const encerramento = new Error('Appium não encerrou a sessão.');
    if (falha) throw new AggregateError([falha, encerramento], 'Falha no roteiro e no encerramento.');
    throw encerramento;
  }
  if (falha) throw falha;
}

async function executarRoteiro(d, config, gravar, relatorio) {
  const { variante, pacote, app, udid, observarPermissoes, conta } = config;
  const etapas = relatorio.etapas;
  let inicio = Date.now();
  let sensivel = false;
  function guardar(nome, bytes, rota, caso) {
    if (!/^[a-z0-9-]+$/.test(nome)) throw Error('Estado inválido.');
    const arquivo = String(etapas.length + 1).padStart(2, '0') + '-' + nome + '.png';
    gravar(arquivo, bytes);
    etapas.push({ nome, arquivo, rota, caso, ms: Date.now() - inicio,
      sha256: createHash('sha256').update(bytes).digest('hex') });
    config.salvar?.();
    inicio = Date.now();
  }
  async function registrar(nome, alvo, limite, rota, caso) {
    relatorio.etapa = nome;
    if (alvo) await d.esperar(alvo, limite);
    if (await d.pacote() !== pacote) throw new Error('Aplicativo inesperado.');
    if (config.casos) await pausa(220);
    if (caso === 'venda-assistente') {
      if (nome.endsWith('-retorno') && await d.procurar('ia-orcamento-mobile-sheet')) throw Error('Assistente aberto.');
    }
    const conferirServidor = ['login', 'login-vazio', 'retorno-login', 'perfil'].includes(nome)
      || caso === 'inicio-perfil' || (caso === 'inicio-mais' && alvo === 'perfil-rotulo')
      || (caso?.startsWith('inicio-diagnostico-') && nome.endsWith('-suporte'));
    if (conferirServidor && await d.procurar('servidor-exposto')) {
      sensivel = true;
      relatorio.servidorExposto = nome;
      relatorio.etapa = 'servidor-exposto';
      throw Error('Controle de servidor visível.');
    }
    // A caixa permanece aberta se a sincronização falhar. Só a barra
    // distingue progresso de erro. Nunca reutilizar a foto de uma transição.
    const progresso = nome === 'inicio-sync-completa-progresso';
    const sincronizacao = progresso || nome === 'inicio-sync-completa-falha';
    async function conferirSync() {
      if (Date.now() >= config.limite) throw Error('Janela encerrada.');
      const tentar = 'sync-completa-tentar';
      if (await d.procurar(progresso ? 'sync-completa-etapa' : tentar, true)) return;
      if (progresso && await d.procurar(tentar, true) && Date.now() < (config.limite ?? Infinity)) {
        // Mesmas verificações da foto de falha normal, sem repetir o gesto.
        await registrar('inicio-sync-completa-falha', tentar, 0, rota, caso);
        relatorio.etapa = nome;
      }
      throw Error('Estado da sincronização ausente.');
    }
    if (sincronizacao) await conferirSync();
    const foco = nome === 'recuperacao-foco';
    const tecladoAntes = foco && await d.tecladoVisivel() === true;
    const bytes = await capturarEtapa(d, nome, config.limite);
    if (foco) relatorio.tecladoRecuperacao = tecladoAntes && await d.tecladoVisivel() === true;
    if (await d.pacote() !== pacote || ((config.casos || foco) && alvo && !await d.procurar(alvo)))
      throw Error('A tela mudou durante a captura.');
    if (sincronizacao) await conferirSync();
    guardar(nome, bytes, rota, caso);
  }
  try {
    // Quando há dois Android, o segundo documenta a primeira abertura antes da
    // sessão com permissões pré-concedidas. Não interage com ajustes do aparelho.
    if (observarPermissoes) {
      relatorio.etapa = 'primeira-abertura';
      await d.abrir(app, udid, false, pacote);
      let observada = false, localizacao = false, concluiu = false;
      for (let i = 0; i < 16; i++) {
        let foto;
        const slug = d.dispensarPermissao
          ? await d.dispensarPermissao(variante, async () => { foto = await d.foto(); })
          : (await d.dispensarNotificacoes(variante) && 'notificacoes');
        if (slug) {
          if (foto) guardar('android-' + slug, foto);
          if (slug === 'notificacoes') relatorio.notificacoesRecusadas = true;
          observada = true;
          continue;
        }
        if (!localizacao && await d.procurar('aviso-localizacao-agora-nao')) {
          localizacao = true;
          await registrar('localizacao');
          await d.tocar('aviso-localizacao-agora-nao');
          continue;
        }
        if (await d.procurar('permissoes-botao')) {
          observada = true;
          await registrar('permissoes');
          concluiu = true;
          break;
        }
        if (await d.procurar('login.entrar')) {
          concluiu = true;
          break;
        }
        await pausa(400);
      }
      relatorio.permissoesObservadas = observada && concluiu;
      await d.fechar();
    }
    inicio = Date.now();
    relatorio.etapa = 'iniciar-appium';
    await d.abrir(app, udid, true, pacote, config.casos);
    await registrar('login', 'login.entrar', 25000, '/login');
    const alerta = () => d.procurar('texto:Servidor indisponível — tente mais tarde');
    relatorio.alertaServidor = Boolean(await alerta());
    relatorio.etapa = 'validar-login';
    await d.tocar('login.entrar');
    await registrar('login-vazio', 'texto:Informe a sua senha.');
    await d.esperar('texto:Informe o seu e-mail.');
    relatorio.etapa = 'abrir-recuperacao';
    await d.tocar('login.esqueci');
    await registrar('recuperacao', 'esqueci.email');
    // O Android pode já ter focado o campo. Outro toque abre o menu de edição.
    relatorio.etapa = 'recuperacao-verificar-foco';
    if (!await d.procurar('esqueci-email-focado')) await d.tocar('esqueci.email');
    await d.esperar('esqueci.voltar-login');
    await registrar('recuperacao-foco', 'esqueci-email-focado');
    relatorio.etapa = 'recuperacao-recolher-teclado';
    await recolherTeclado(d, pacote);
    relatorio.etapa = 'recuperacao-voltar-login';
    if (await d.pacote() !== pacote) throw Error('Aplicativo inesperado.');
    await d.tocar('esqueci.voltar-login');
    await registrar('retorno-login', 'login.email');
    relatorio.alertaServidor ||= Boolean(await alerta());
    if (relatorio.alertaServidor) {
      relatorio.etapa = 'servidor-indisponivel';
      throw new Error('Servidor indisponível no login.');
    }
    if (!conta) {
      relatorio.resultado = 'entrada-verificada-sem-autenticacao';
      return;
    }

    // Exclusivo para uma conta fictícia provisionada em homologação.
    sensivel = true;
    relatorio.etapa = 'autenticacao';
    await d.preencher('login.email', conta.email);
    await d.preencher('login.senha', conta.senha);
    await d.ocultarTeclado();
    await d.tocar('login.entrar');
    if (config.casos) {
      // A carga pode terminar entre dois comandos. Não capturar enquanto o login está visível.
      try {
        await d.esperar('tela-carga', 9000);
        if (!await d.procurar('login.senha')) await registrar('carga', 'tela-carga', 800, '/sync');
      } catch { /* A falta da imagem fica explícita abaixo. */ }
      relatorio.cargaCapturada = etapas.some(e => e.rota === '/sync');
    }
    await d.esperar('tab-inicio', 45000);
    if (config.saudeIsolada && config.saudeIsolada.loginLocal !== true) {
      relatorio.etapa = 'login-fora-do-host';
      throw Error('Login não confirmado pelo host de teste.');
    }
    sensivel = false;
    await registrar('inicio', 'abrir-perfil', 10000, '/');
    if (config.casos) {
      const { auditar } = await import('./auditar.mjs');
      await auditar(d, config, registrar, relatorio);
      if (observarPermissoes && !relatorio.permissoesObservadas) throw Error('Primeira abertura pendente.');
      relatorio.resultado = 'aguarda-revisao-visual';
      return;
    }
    await navegar(d, variante, registrar, relatorio);
    relatorio.resultado = 'consultas-verificadas';
  } catch {
    relatorio.resultado = 'falhou';
    if (!sensivel && !config.casos) {
      try {
        if (await d.pacote() === pacote) gravar('falha.png', await d.foto());
      } catch { /* A sessão pode não ter iniciado. */ }
    }
    throw new Error('Roteiro interrompido em ' + relatorio.etapa);
  }
}

export async function iniciar(e, consulta = saude(), plano = {}) {
  const { pacote, variante } = JSON.parse(readFileSync(new URL('app.json', import.meta.url), 'utf8'));
  const dir = join(e.DEVICEFARM_LOG_DIR, 'fdv');
  mkdirSync(dir, { recursive: true });
  const relatorio = { variante, etapas: [], resultado: 'falhou', ...plano.identificacao };
  if (simularDisponibilidade(plano.casos)) relatorio.iaSimulada = true;
  const salvar = () => writeFileSync(join(dir, 'etapas.json'), JSON.stringify(relatorio, null, 2), { mode: 0o600 });
  const gravar = (nome, dados) => {
    writeFileSync(join(dir, nome), dados, { mode: 0o600 });
    if (e.DEVICEFARM_SCREENSHOT_PATH) {
      mkdirSync(e.DEVICEFARM_SCREENSHOT_PATH, { recursive: true });
      writeFileSync(join(e.DEVICEFARM_SCREENSHOT_PATH, nome), dados, { mode: 0o600 });
    }
  };
  try {
    const email = e.FDV_E2E_EMAIL, senha = e.FDV_E2E_SENHA;
    if ((email || senha) && (!senha || !/^[a-z0-9._+-]+@example[.]invalid$/i.test(email ?? '')))
      throw new Error('Conta fictícia incompleta.');
    if (!e.DEVICEFARM_APP_PATH || !e.DEVICEFARM_DEVICE_UDID) throw new Error('APK ou aparelho ausente.');
    await dirigir(appium(), {
      pacote, variante, app: e.DEVICEFARM_APP_PATH, udid: e.DEVICEFARM_DEVICE_UDID,
      ...plano, salvar, saudeIsolada: plano.identificacao ? consulta : null,
      observarPermissoes: e.DEVICEFARM_JOB_NUMBER === '1' && (!plano.casos || plano.identificacao.lote === '1'),
      conta: email ? { email, senha } : null,
    }, gravar, relatorio);
  } finally {
    relatorio.saudeHost = await consulta;
    salvar();
  }
}

if (import.meta.main) iniciar(process.env).catch(() => {
  console.error('Roteiro incompleto. Consulte etapas.json no pacote de evidências.');
  process.exitCode = 1;
});
