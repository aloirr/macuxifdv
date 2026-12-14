// Uma falha deixa o estado pendente. Só um parecer humano pode aprovar um PNG.
import { setTimeout as pausa } from 'node:timers/promises';

import { abrirMenu, achar, recolherTeclado } from './gestos.mjs';

// No Android o Início pode reabrir já rolado até Sincronizar. Só deslizar
// depois de confirmar a tela e o aplicativo da sessão, sem refazer o login.
async function reabrirInicio(d, pacote, limite) {
  await d.reiniciar(pacote);
  await d.esperar('inicio', 16000);
  for (let i = 0; i < 3; i++) {
    if (Date.now() >= limite || await d.pacote() !== pacote || !await d.procurar('inicio'))
      throw Error('Início indisponível.');
    if (await d.procurar('abrir-perfil')) return;
    await d.rolar('cima');
    await pausa(350);
  }
  await d.esperar('abrir-perfil', 1500);
}

export async function auditar(d, config, registrar, relatorio) {
  const { pacote, casos, offline, limite, salvar } = config;
  const pendentes = relatorio.pendencias = [];
  let caso, passo, operacao, rotaObrigatoria, capturada;
  async function estabilizar() {
    // O teclado redimensiona a folha no Android. Não usar Voltar nem repetir
    // a digitação, pois a ação pode fechar o modal ou duplicar o texto.
    await pausa(300);
    if (Date.now() >= limite || await d.pacote() !== pacote) throw Error('Tela indisponível.');
  }
  async function executar(passos) {
    for (const [acao, a, b, rota] of passos) {
      passo++;
      operacao = acao;
      if (Date.now() >= limite) throw Error('Janela encerrada.');
      if (await d.pacote() !== pacote) throw Error('Foco fora do aplicativo.');
      switch (acao) {
        case 'menu': await abrirMenu(d, a); break;
        case 'rota': await d.rota(pacote, a); break;
        case 'toque': await d.tocar(a); break;
        case 'toques': await d.toques(a, b); break;
        case 'segure': await d.segure(a, b); break;
        case 'escreva':
          await estabilizar();
          await d.preencher(a, b);
          break;
        case 'teclado': await recolherTeclado(d, pacote, limite, a); break;
        case 'voltar': await d.voltar(); break;
        case 'zoom': await d.zoom(a); break;
        case 'role': await d.rolar(a); break;
        case 'horizontal': await achar(d, b, null, a); break;
        case 'ache': await achar(d, a, b, undefined, limite, pacote); break;
        case 'aguarde': await d.esperar(a, b); break;
        case 'pausa': await pausa(a); break;
        case 'sumiu': {
          const ate = Date.now() + 10000;
          while (await d.procurar(a)) {
            if (Date.now() > ate) throw Error('Espera esgotada.');
            await pausa(300);
          }
          break;
        }
        case 'ausente': if (await d.procurar(a)) throw Error('Estado inesperado.'); break;
        case 'se':
          if (await d.procurar(a)) await executar(b);
          else relatorio.condicionais.push({ caso, passo });
          break;
        case 'offline': {
          offline(a);
          if (!b) break;
          // A interface sozinha não comprova rede. Exigir novo GET interrompido ou
          // respondido pelo HTTPS da sessão antes de aceitar a respectiva imagem.
          const chave = a ? 'interrompidas' : 'respondidas';
          const antes = config.consultasVersao[chave];
          await d.tocar(b);
          const ate = Math.min(limite ?? Infinity, Date.now() + 6500);
          while (config.consultasVersao[chave] === antes) {
            if (Date.now() >= ate) throw Error('Consulta de versão não comprovada.');
            await pausa(100);
          }
          break;
        }
        case 'foto': {
          const prova = rota && rota === rotaObrigatoria;
          if (prova && capturada) throw Error('Estados incompatíveis para a mesma rota.');
          await registrar(caso + '-' + a, b, 6500, rota, caso);
          if (prova) capturada = true;
          break;
        }
        default: throw Error('Passo desconhecido.');
      }
    }
  }

  relatorio.condicionais = [];
  for (const item of casos) {
    caso = item.id;
    rotaObrigatoria = item.rotaObrigatoria;
    capturada = false;
    passo = 0;
    operacao = 'inicio';
    try {
      if (Date.now() >= limite) throw Error();
      // Reabrir o Início na mesma sessão sem limpar dados locais ou perder a autenticação.
      if (item !== casos[0]) await reabrirInicio(d, pacote, limite);
      else await d.esperar('abrir-perfil', 16000);
      await executar(item.passos);
      if (rotaObrigatoria && !capturada) {
        operacao = 'foto';
        throw Error('Sem captura da rota obrigatória.');
      }
    } catch {
      pendentes.push({ caso, passo, operacao, motivo: Date.now() >= limite ? 'tempo' : 'etapa' });
    } finally {
      offline(false);
      salvar();
    }
  }
  if (pendentes.length) throw Error('Roteiro parcial.');
}
