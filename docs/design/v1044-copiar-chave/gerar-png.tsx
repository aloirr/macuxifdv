// Gera os PNGs da spec docs/design/v1044-copiar-chave.md com os componentes REAIS do kit (@macuxi/ui/web), renderizados em HTML
// estático (react-dom/server) e com o CSS do shell (apps/web/app/globals.css, Tailwind 4). Sem rede e sem servidor.
// Uso: node_modules/.bin/tsx --tsconfig packages/ui/tsconfig.web.json docs/design/v1044-copiar-chave/gerar-png.tsx   (PW_CHROMIUM=<chrome> se o do pacote não existir)
import React, { type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import { chromium } from 'playwright';

import {
  Badge,
  BotaoCopiarSegredo,
  Button,
  DialogoConfirmarSenha,
  Drawer,
  Dialog,
  estadoDoSegredo,
  Notice,
  Panel,
  POSICAO_DOS_TOASTS,
  TabelaDados,
  TEXTOS_SEGREDO,
  VistaCampoSegredo,
  type ColunaDaTabela,
} from '../../../packages/ui/src/web/index';

const raiz = path.resolve(__dirname, '../../..');
const pasta = path.join(__dirname, 'png');
const nada = () => {};

type Linha = { id: string; ativo: boolean; pedidos: boolean; saude?: string };

const colId: ColunaDaTabela<Linha> = { id: 'id', titulo: 'Identificador', celula: (c) => <span className="font-mono">{c.id}</span> };
const colPedidos: ColunaDaTabela<Linha> = { id: 'pedidos', titulo: 'Pedidos', largura: '90px', prioridade: 2, celula: (c) => (c.pedidos ? 'Sim' : 'Não') };

function Aba() {
  return (
    <div className="flex min-h-screen flex-col gap-4 bg-ground p-4 sm:p-6">
      <h1 className="m-0 text-[24px] font-bold">Integração</h1>
      <Panel title="Conectores">
        <TabelaDados
          colunas={[colId, { id: 'saude', titulo: 'Situação', largura: '150px', celula: () => <Badge tone="success">Em dia</Badge> }, colPedidos]}
          linhas={[{ id: 'erp-matriz', ativo: true, pedidos: true }]}
          chave={(c) => c.id}
          rotulo="Conectores"
          aoAbrir={nada}
          acoes={() => [{ id: 'bases', rotulo: 'Bases', aoEscolher: nada }]}
        />
      </Panel>
      <Panel title="Credenciais">
        <TabelaDados
          colunas={[colId, { id: 'situacao', titulo: 'Situação', largura: '120px', celula: () => <Badge tone="success">Ativo</Badge> }, colPedidos]}
          linhas={[{ id: 'erp-api', ativo: true, pedidos: false }]}
          chave={(c) => c.id}
          rotulo="Credenciais"
          aoAbrir={nada}
          acoes={() => [{ id: 'bases', rotulo: 'Bases', aoEscolher: nada }]}
        />
      </Panel>
    </div>
  );
}

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold text-ink">{rotulo}</span>
      <span className="text-[15px] text-ink">{children}</span>
    </div>
  );
}

type Painel = { tipo: 'api' | 'conector'; copiavel: boolean };

/** Painel da credencial (Drawer do kit): dados, a chave e a barra fixa da regra 12. */
function PainelCredencial({ tipo, copiavel }: Painel) {
  const id = tipo === 'api' ? 'erp-api' : 'erp-matriz';
  const testId = tipo === 'api' ? 'integracao.api-chave' : 'integracao.chave';
  const estado = estadoDoSegredo({ prefixo: tipo === 'api' ? 'mxc_7f3a' : 'mxc_19be', copiavel, podeCopiar: true });
  return (
    <Drawer
      open
      title={id}
      subtitle={tipo === 'api' ? 'Credencial de API' : 'Conector'}
      onClose={nada}
      rodapeInicio={BotaoCopiarSegredo({ estado, aoAbrir: nada, testId, variante: 'primary' })}
      rodape={
        <>
          <Button>Gerar nova chave</Button>
          <Button variant="danger">Desativar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Linha rotulo="Situação">
          <Badge tone="success">{tipo === 'api' ? 'Ativo' : 'Em dia'}</Badge>
        </Linha>
        <Linha rotulo="Bases">{tipo === 'api' ? 'Estoque, Preços' : 'Clientes, Produtos, Títulos'}</Linha>
        <Linha rotulo="Pedidos">{tipo === 'api' ? 'Não' : 'Sim'}</Linha>
        <VistaCampoSegredo prefixo={tipo === 'api' ? 'mxc_7f3a' : 'mxc_19be'} estado={estado} aoAbrir={nada} botaoNoCampo={false} testId={testId} />
      </div>
    </Drawer>
  );
}

type Conf = { senha: string; erro?: string; aviso?: string; travado?: boolean };

function Senha(c: Conf) {
  return DialogoConfirmarSenha({ aberto: true, idFormulario: 'copiar', senha: c.senha, visivel: false, erro: c.erro, aviso: c.aviso, travado: c.travado, aoMudar: nada, aoAlternar: nada, aoConfirmar: nada, aoFechar: nada, testId: 'integracao.api-chave.dialogo' });
}

function Toast({ texto }: { texto: string }) {
  return (
    <div className={`pointer-events-none flex flex-col items-end gap-2 ${POSICAO_DOS_TOASTS}`}>
      <div className="w-full shadow-lg">
        <Notice tone="success" onClose={nada}>
          {texto}
        </Notice>
      </div>
    </div>
  );
}

function GerarNova() {
  return (
    <Dialog
      open
      title="Gerar nova chave para erp-api?"
      onClose={nada}
      footer={
        <>
          <Button>Cancelar</Button>
          <Button variant="danger">Gerar nova chave</Button>
        </>
      }
    >
      A chave atual ainda funciona por pouco tempo. Troque a chave no sistema que chama a API.
    </Dialog>
  );
}

const TELAS: Record<string, () => ReactNode> = {
  '01-api-copiavel': () => <PainelCredencial tipo="api" copiavel />,
  '02-conector-copiavel': () => <PainelCredencial tipo="conector" copiavel />,
  '03-nao-copiavel': () => <PainelCredencial tipo="api" copiavel={false} />,
  '04-confirmar-senha': () => (
    <>
      <PainelCredencial tipo="api" copiavel />
      {Senha({ senha: 'segredo1' })}
    </>
  ),
  '05-senha-incorreta': () => (
    <>
      <PainelCredencial tipo="api" copiavel />
      {Senha({ senha: '', erro: TEXTOS_SEGREDO.senhaIncorreta })}
    </>
  ),
  '06-bloqueado': () => (
    <>
      <PainelCredencial tipo="api" copiavel />
      {Senha({ senha: '', aviso: TEXTOS_SEGREDO.bloqueado, travado: true })}
    </>
  ),
  '07-copiada': () => (
    <>
      <PainelCredencial tipo="api" copiavel />
      <Toast texto={TEXTOS_SEGREDO.copiada} />
    </>
  ),
  '08-gerar-nova-chave': () => (
    <>
      <PainelCredencial tipo="api" copiavel />
      <GerarNova />
    </>
  ),
};

async function css(html: string): Promise<string> {
  const base = path.join(raiz, 'apps/web/app');
  const fonte = readFileSync(path.join(base, 'globals.css'), 'utf8');
  const c = await compile(fonte, { base, onDependency: () => {} });
  const candidatos = new Set<string>();
  for (const m of html.matchAll(/class="([^"]*)"/g)) for (const k of m[1]!.replaceAll('&amp;', '&').split(/\s+/)) if (k) candidatos.add(k);
  return c.build([...candidatos]);
}

async function principal() {
  mkdirSync(pasta, { recursive: true });
  const paginas: Record<string, string> = {};
  for (const [nome, tela] of Object.entries(TELAS)) paginas[nome] = renderToStaticMarkup(<><Aba />{tela()}</>);
  const estilo = await css(Object.values(paginas).join('\n'));
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  for (const [largura, altura] of [[1366, 768], [390, 844]] as const) {
    const page = await browser.newPage({ viewport: { width: largura, height: altura }, deviceScaleFactor: 2 });
    for (const [nome, corpo] of Object.entries(paginas)) {
      const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>${estilo}</style></head><body>${corpo}</body></html>`;
      const arquivo = path.join(pasta, `.tmp-${nome}.html`);
      writeFileSync(arquivo, html);
      await page.goto('file://' + arquivo);
      await page.screenshot({ path: path.join(pasta, `${nome}-${largura}.png`) });
    }
    await page.close();
  }
  await browser.close();
}

void principal();
