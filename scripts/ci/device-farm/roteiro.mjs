// Cliente W3C do Appium 3 (UiAutomator2). Só fala com o servidor do próprio host.
// Não gravar XML, texto de campos, respostas WebDriver, e-mail ou senha no relatório.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pausa } from 'node:timers/promises';

const elemento = 'element-6066-11e4-a52e-4f735466cecf';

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
  async function procurar(id) {
    const seletor = id.startsWith('texto:') ? `@text="${id.slice(6)}"` : `@resource-id="${id}"`;
    const itens = await post('/elements', { using: 'xpath', value: `//*[${seletor}]` });
    return itens[0]?.[elemento];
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
    async abrir(app, udid, conceder) {
      const { sessionId } = await post('', { capabilities: { alwaysMatch: {
        platformName: 'Android', 'appium:automationName': 'UiAutomator2',
        'appium:app': app, 'appium:udid': udid, 'appium:deviceName': 'Android',
        'appium:autoGrantPermissions': conceder, 'appium:noReset': false, 'appium:enforceAppInstall': true,
        'appium:newCommandTimeout': 90,
      } } });
      if (!sessionId) throw new Error('Appium sem sessão.');
      sessao = '/' + encodeURIComponent(sessionId);
    },
    async fechar() {
      if (sessao) await enviar('DELETE', '');
      sessao = '';
    },
    procurar, esperar,
    tocar: async id => post(await esperar(id) + '/click'),
    preencher: async (id, text) => post(await esperar(id) + '/value', { text }),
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
    let item = 'tab-' + id;
    if (!(await d.procurar(item))) {
      await d.tocar(gestao ? 'abrir-perfil' : 'tab-mais');
      await registrar(gestao ? 'perfil' : 'mais', gestao ? 'profile' : 'tela-mais');
      item = (gestao ? 'perfil-' : 'mais-') + id;
    }
    await d.tocar(item);
    await registrar(id, tela);
    if (id === 'core-clientes' || tela === 'rota-filtro') {
      const prefixo = id === 'core-clientes' ? 'clientes' : 'rota';
      await d.tocar(prefixo + '-filtro');
      await registrar(prefixo + '-filtros', prefixo + '-folha');
      await d.voltar();
      await d.esperar(tela);
    }
    if (!(await d.procurar('tab-inicio'))) await d.voltar();
  }
}

// Esta consulta mede somente a conectividade do host de teste, não a do telefone.
export async function saude(requisitar = fetch) {
  const inicio = Date.now();
  try {
    const r = await requisitar('https://api-homolog.macuxifdv.com.br/v1/saude', {
      redirect: 'error', signal: AbortSignal.timeout(6000),
    });
    return { http: r.status, ms: Date.now() - inicio };
  } catch {
    return { http: null, ms: Date.now() - inicio };
  }
}

export async function dirigir(d, config, gravar, relatorio) {
  const { variante, pacote, app, udid, observarPermissoes, conta } = config;
  const etapas = relatorio.etapas;
  let inicio = Date.now();
  let sensivel = false;
  async function registrar(nome, alvo, limite) {
    relatorio.etapa = nome;
    if (alvo) await d.esperar(alvo, limite);
    if (await d.pacote() !== pacote) throw new Error('Aplicativo inesperado.');
    const ms = Date.now() - inicio;
    const arquivo = String(etapas.length + 1).padStart(2, '0') + '-' + nome + '.png';
    gravar(arquivo, await d.foto());
    etapas.push({ nome, arquivo, ms });
    inicio = Date.now();
  }
  try {
    // Quando há dois Android, o segundo documenta a primeira abertura antes da
    // sessão com permissões pré-concedidas. Não interage com ajustes do aparelho.
    if (observarPermissoes) {
      relatorio.etapa = 'primeira-abertura';
      await d.abrir(app, udid, false);
      let observada = false;
      for (let i = 0; i < 15; i++) {
        if (await d.procurar('aviso-localizacao-agora-nao')) {
          observada = true;
          await registrar('localizacao');
          await d.tocar('aviso-localizacao-agora-nao');
          await registrar('permissoes', 'permissoes-botao');
          break;
        }
        if (await d.procurar('permissoes-botao')) {
          observada = true;
          await registrar('permissoes');
          break;
        }
        if (await d.procurar('login.entrar')) break;
        await pausa(400);
      }
      relatorio.permissoesObservadas = observada;
      await d.fechar();
    }
    inicio = Date.now();
    relatorio.etapa = 'iniciar-appium';
    await d.abrir(app, udid, true);
    await registrar('login', 'login.entrar', 25000);
    const alerta = () => d.procurar('texto:Servidor indisponível — tente mais tarde');
    relatorio.alertaServidor = Boolean(await alerta());
    relatorio.etapa = 'validar-login';
    await d.tocar('login.entrar');
    await registrar('login-vazio', 'texto:Informe a sua senha.');
    await d.esperar('texto:Informe o seu e-mail.');
    relatorio.etapa = 'abrir-recuperacao';
    await d.tocar('login.esqueci');
    await registrar('recuperacao', 'esqueci.email');
    await d.tocar('esqueci.email');
    await registrar('recuperacao-foco', 'esqueci.voltar-login');
    await d.ocultarTeclado();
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
    await d.esperar('tab-inicio', 45000);
    sensivel = false;
    await registrar('inicio', 'abrir-perfil');
    await navegar(d, variante, registrar, relatorio);
    relatorio.resultado = 'consultas-verificadas';
  } catch {
    relatorio.resultado = 'falhou';
    if (!sensivel) {
      try {
        if (await d.pacote() === pacote) gravar('falha.png', await d.foto());
      } catch { /* A sessão pode não ter iniciado. */ }
    }
    throw new Error('Roteiro interrompido em ' + relatorio.etapa);
  } finally {
    try {
      await d.fechar();
    } catch {
      relatorio.resultado = 'falhou';
      throw new Error('Appium não encerrou a sessão.');
    }
  }
}

async function iniciar(e) {
  const { pacote, variante } = JSON.parse(readFileSync(new URL('app.json', import.meta.url), 'utf8'));
  const dir = join(e.DEVICEFARM_LOG_DIR, 'fdv');
  mkdirSync(dir, { recursive: true });
  const relatorio = { variante, etapas: [], resultado: 'falhou' };
  const consulta = saude();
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
      observarPermissoes: e.DEVICEFARM_JOB_NUMBER === '1',
      conta: email ? { email, senha } : null,
    }, gravar, relatorio);
  } finally {
    relatorio.saudeHost = await consulta;
    writeFileSync(join(dir, 'etapas.json'), JSON.stringify(relatorio, null, 2), { mode: 0o600 });
  }
}

if (import.meta.main) iniciar(process.env).catch(() => {
  console.error('Roteiro incompleto. Consulte etapas.json no pacote de evidências.');
  process.exitCode = 1;
});
