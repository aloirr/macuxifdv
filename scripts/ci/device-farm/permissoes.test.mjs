import assert from 'node:assert/strict';
import { test } from 'node:test';
import { permissoes } from './permissoes.mjs';

const elemento = 'element-6066-11e4-a52e-4f735466cecf';
const android = 'com.android.permissioncontroller';
const google = 'com.google.android.permissioncontroller';

function dispositivo(mensagem, pacote = google) {
  const eventos = [];
  const estado = { pacote, mensagem, quantidade: 1, eventos, seletores: [] };
  const driver = permissoes(async comando => {
    assert.equal(comando, 'getCurrentPackage');
    return estado.pacote;
  }, async (caminho, dados) => {
    if (caminho === '/elements') {
      assert.equal(dados.using, 'xpath');
      const xpath = dados.value;
      estado.seletores.push(xpath);
      assert.ok(xpath.includes('@package="' + pacote + '"'));
      for (const controlador of [android, google]) {
        for (const id of ['permission_message', 'permission_deny_button'])
          assert.ok(xpath.includes(controlador + ':id/' + id));
      }
      assert.doesNotMatch(xpath, /contains\(|permission_allow|dont_ask_again/);
      if (!xpath.includes('="' + estado.mensagem + '"')) return [];
      return Array.from({ length: estado.quantidade }, (_, i) => ({ [elemento]: 'negar/' + i }));
    }
    assert.equal(caminho, '/element/negar%2F0/click');
    eventos.push('negou');
  });
  estado.rodar = (variante = 'campo', aoCapturar) => driver.dispensarPermissao(variante, async slug => {
    eventos.push(slug);
    await aoCapturar?.();
  });
  estado.notificacoes = driver.dispensarNotificacoes;
  return estado;
}

const camera = 'Allow Macuxi Campo to take pictures and record video?';
for (const [slug, mensagem, variante, pacote] of [
  ['camera', camera, 'campo', google],
  ['camera', 'Permitir que o app Macuxi Gestão tire fotos e grave vídeos?', 'gestao', android],
  ['notificacoes', 'Allow Macuxi Gestão to send you notifications?', 'gestao', google],
  ['localizacao', 'Permitir que o app Macuxi Campo acesse a localização deste dispositivo?', 'campo', google],
  ['fotos', 'Allow Macuxi Campo to access photos and videos on this device?', 'campo', android],
  ['arquivos', 'Allow Macuxi Campo to access photos, media, and files on your device?', 'campo', google],
]) {
  test('valida, registra e só então nega ' + slug + ' no ' + variante, async () => {
    const d = dispositivo(mensagem, pacote);
    assert.equal(await d.rodar(variante), slug);
    assert.deepEqual(d.eventos, [slug, 'negou']);
    assert.equal(d.seletores.at(-1), d.seletores.at(-2));
  });
}

test('ignora pacote estranho, variante inválida, mensagem desconhecida ou botão ambíguo', async () => {
  const ambiguo = dispositivo(camera);
  ambiguo.quantidade = 2;
  for (const [d, variante] of [
    [dispositivo(camera, google + '.falso')],
    [dispositivo(camera), 'gestao'],
    [dispositivo(camera), 'outra'],
    [dispositivo(camera.replace('Campo', 'Campo Plus'))],
    [dispositivo('Allow Macuxi Campo to access contacts?')],
    [ambiguo],
  ]) {
    assert.equal(await d.rodar(variante), false);
    assert.deepEqual(d.eventos, []);
  }
});

test('troca de foco ou de mensagem durante a foto impede o clique e o uso da foto', async () => {
  for (const mudanca of [{ pacote: 'outro' }, { mensagem: 'Allow Macuxi Campo to send you notifications?' }]) {
    const d = dispositivo(camera);
    assert.equal(await d.rodar('campo', () => Object.assign(d, mudanca)), false);
    assert.deepEqual(d.eventos, ['camera']);
  }
});

test('falha na captura nunca libera clique', async () => {
  const d = dispositivo(camera);
  await assert.rejects(d.rodar('campo', async () => { throw new Error('sem imagem'); }), /sem imagem/);
  assert.deepEqual(d.eventos, ['camera']);
});

test('o modo exclusivo de notificações nunca fecha a câmera', async () => {
  const d = dispositivo(camera);
  assert.equal(await d.notificacoes('campo'), false);
  assert.deepEqual(d.eventos, []);
  d.mensagem = 'Allow Macuxi Campo to send you notifications?';
  assert.equal(await d.notificacoes('campo'), true);
  assert.deepEqual(d.eventos, ['negou']);
});
