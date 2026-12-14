import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// O CI de governança roda sem pnpm install. Exercitar a configuração real do
// servidor de ensaio, substituindo só suas dependências neste módulo de teste.
const entrada = new URL('./device-farm/api-isolada.mjs', import.meta.url).href;
const dependencias = `
  export const ROTA_APP_VERSAO = '/v1/app/versao';
  export const criarPermissoes = () => ({ pode: () => false });
  export const criarModulosApi = () => [];
  export const criarBancoDeTeste = async () => ({});
  export const contaIsolada = () => ({ modulos: [] });
  export function criarModuloApiCore() {}
  export function criarBancoApp() {}
  export function carregarDoisTenants() {}
  export function garantirFilialDosUsuarios() {}
  export function prepararCenarios() {}
  export const midiasLocais = () => ({});
  export default { Pool: class {} };
  export function createApp() {
    return {
      get() {},
      addHook(nome, fn) { this[nome] = fn; },
      async ready() { Object.freeze(this); },
    };
  }
`;

test('somente a consulta de versão da API isolada evita o cache HTTP desde a abertura', async () => {
  const substituicoes = registerHooks({
    resolve(nome, contexto, continuar) {
      if (contexto.parentURL !== entrada || nome.startsWith('node:') || nome === './ia-isolada.mjs')
        return continuar(nome, contexto);
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(dependencias) };
    },
  });
  try {
    const { criarApi } = await import(entrada);
    for (const variante of ['campo', 'gestao']) {
      const { app } = await criarApi(variante);
      const rota = '/v1/app/versao';
      const original = 'public, max-age=300';
      for (const [method, url, statusCode, esperado] of [
        ['GET', rota, 200, 'no-store'],
        ['GET', '/v1/app/versao-extra', 200, original],
        ['HEAD', rota, 200, original],
        ['GET', rota, 404, original],
      ]) {
        const headers = new Headers({ 'cache-control': original });
        const req = { method, routeOptions: { url }, url: url + '?variante=' + variante + '&contrato=3' };
        const reply = { statusCode, header: (k, v) => headers.set(k, v) };
        const corpo = Buffer.from('resposta de teste');
        assert.equal(await app.onSend(req, reply, corpo), corpo);
        assert.equal(headers.get('cache-control'), esperado);
      }
    }
  } finally {
    substituicoes.deregister();
  }
});
