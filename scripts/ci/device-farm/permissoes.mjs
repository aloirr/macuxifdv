// Permissões pedidas na primeira abertura pelo serviço mobile. Não fechar diálogos
// desconhecidos nem tocar em controles de autorização ou em ajustes do aparelho.
const controladores = ['com.android.permissioncontroller', 'com.google.android.permissioncontroller'];
const elemento = 'element-6066-11e4-a52e-4f735466cecf';
const perguntas = {
  notificacoes: [['send you notifications'], ['envie notificações', 'envie notificações para você']],
  camera: [['take pictures and record video'], ['tire fotos e grave vídeos', 'tire fotos e grave vídeo']],
  localizacao: [
    ['access this device’s location', "access this device's location"],
    ['acesse a localização deste dispositivo', 'acesse a localização do dispositivo'],
  ],
  fotos: [
    ['access photos and videos on this device', 'access photos and videos'],
    ['acesse fotos e vídeos neste dispositivo', 'acesse fotos e vídeos no dispositivo', 'acesse fotos e vídeos'],
  ],
  arquivos: [
    ['access photos, media, and files on your device', 'access photos and media on your device'],
    ['acesse fotos, mídia e arquivos no seu dispositivo', 'acesse fotos e mídia no seu dispositivo'],
  ],
};

function seletor(controlador, nome, [ingles, portugues]) {
  // Em alguns Android o pacote é do Google, mas os recursos continuam do AOSP.
  const recurso = id => '@package="' + controlador + '" and (' +
    controladores.map(c => '@resource-id="' + c + ':id/' + id + '"').join(' or ') + ')';
  const textos = [
    ...ingles.map(acao => 'Allow ' + nome + ' to ' + acao + '?'),
    ...portugues.flatMap(acao => ['o app ', 'o ', ''].map(artigo =>
      'Permitir que ' + artigo + nome + ' ' + acao + '?')),
  ];
  // Alguns aparelhos delimitam o nome do aplicativo com marcas bidirecionais.
  const texto = 'normalize-space(translate(@text,"\u200e\u200f\u202a\u202b\u202c\u2066\u2067\u2068\u2069",""))';
  const mensagem = '//*[' + recurso('permission_message') + ']';
  const corresponde = textos.map(t => texto + '="' + t + '"').join(' or ');
  return '//*[' + recurso('permission_deny_button') + ' and @enabled="true"' +
    ' and count(' + mensagem + ')=1 and ' + mensagem + '[' + corresponde + ']]';
}

export function permissoes(mobile, post) {
  async function negar(variante, opcoes, capturar) {
    if (variante !== 'campo' && variante !== 'gestao') return false;
    const controlador = await mobile('getCurrentPackage');
    if (!controladores.includes(controlador)) return false;
    const nome = variante === 'campo' ? 'Macuxi Campo' : 'Macuxi Gestão';
    for (const slug of opcoes) {
      const value = seletor(controlador, nome, perguntas[slug]);
      const buscar = () => post('/elements', { using: 'xpath', value });
      let itens = await buscar();
      if (!itens.length) continue;
      if (itens.length !== 1 || !itens[0][elemento]) return false;
      // Manter o PNG em memória até confirmar que o diálogo continuou em foco.
      if (capturar) {
        await capturar(slug);
        if (await mobile('getCurrentPackage') !== controlador) return false;
        // O WebDriver pode renovar a referência mesmo sem mudar a janela.
        itens = await buscar();
        if (itens.length !== 1 || !itens[0][elemento]) return false;
      }
      await post('/element/' + encodeURIComponent(itens[0][elemento]) + '/click');
      return slug;
    }
    return false;
  }
  return {
    dispensarNotificacoes: async variante => Boolean(await negar(variante, ['notificacoes'])),
    dispensarPermissao: (variante, capturar) => negar(variante, Object.keys(perguntas), capturar),
  };
}
