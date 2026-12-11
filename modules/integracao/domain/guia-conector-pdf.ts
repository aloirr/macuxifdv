/**
 * Gerador puro do Guia do Conector em PDF (PDF 1.4, A4, zero dependências externas).
 * Usado pela rota pública `GET /integracao/v1/guia-conector.pdf` e pelo proxy autenticado do portal
 * (que injeta o link temporário real de download obtido de `POST /v1/integracao/conector/download`).
 *
 * Identidade visual Macuxi (docs/marca/manual.md):
 * - Faixa superior Azul noite (#1E3350) com título branco e subtítulo claro (#C9CED5)
 * - Filete Sol (#C2540A) abaixo da faixa
 * - Corpo em grafite (#16202A) e apoio (#4A5562), caixa de destaque em Pérola (#F8F6F1) com borda #DFE2E6
 * - Tipografia Helvetica / Helvetica-Bold / Courier com WinAnsiEncoding (suporte total a acentos pt-BR)
 */
import type { LinkDownloadConector } from '../contracts/conector-download';

export const NOME_ARQUIVO_GUIA_CONECTOR = 'macuxi-guia-conector-v1.pdf';

export interface OpcoesGuiaConectorPdf {
  /** Link temporário real do instalador do Conector (presign), quando gerado com sessão autenticada. */
  link?: LinkDownloadConector | null;
  /** Fuso horário IANA da empresa para exibir a validade do link (padrão: America/Manaus). */
  fuso?: string;
}

const WIN_ANSI_EXTRAS: Readonly<Record<number, number>> = {
  0x20ac: 0x80, // €
  0x2026: 0x85, // …
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
};

/** Converte texto Unicode para string PDF escapada em WinAnsiEncoding (bytes 0x20..0xFF). */
function textoPdf(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    const byte = code >= 0x20 && code <= 0xff ? code : (WIN_ANSI_EXTRAS[code] ?? 0x3f);
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      out += `\\${String.fromCharCode(byte)}`;
    } else if (byte >= 0x20 && byte <= 0x7e) {
      out += String.fromCharCode(byte);
    } else {
      out += `\\${byte.toString(8).padStart(3, '0')}`;
    }
  }
  return out;
}

/** Escapa parênteses e barras em URI PDF (ASCII). */
function uriPdf(url: string): string {
  return url
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)');
}

/** Quebra texto longo em linhas de até `maxChars` caracteres respeitando espaços (ou forçando corte em URLs). */
function quebrarTexto(texto: string, maxChars: number): string[] {
  const limpo = texto.trim();
  if (!limpo) return [];
  if (limpo.length <= maxChars) return [limpo];
  const palavras = limpo.split(/\s+/);
  const linhas: string[] = [];
  let atual = '';
  for (const p of palavras) {
    if (p.length > maxChars) {
      if (atual) {
        linhas.push(atual);
        atual = '';
      }
      for (let i = 0; i < p.length; i += maxChars) {
        const pedaco = p.slice(i, i + maxChars);
        if (pedaco.length === maxChars) linhas.push(pedaco);
        else atual = pedaco;
      }
      continue;
    }
    const cand = atual ? `${atual} ${p}` : p;
    if (cand.length > maxChars) {
      if (atual) linhas.push(atual);
      atual = p;
    } else {
      atual = cand;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

function formatarTamanho(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatarValidade(iso: string, fuso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: fuso,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(data);
  } catch {
    return data.toISOString();
  }
}

/** Converte string ASCII/Latin-1 (0..255) diretamente para Uint8Array 1:1. */
function paraBytes(s: string): Uint8Array {
  const buf = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) buf[i] = s.charCodeAt(i) & 0xff;
  return buf;
}

interface AnotacaoLink {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  uri: string;
}

/**
 * Monta o PDF 1.4 do Guia do Conector (A4: 595 × 842 pt), incluindo o link real de download clicável
 * (quando `opcoes.link` é fornecido) e o passo a passo de instalação no servidor do ERP.
 */
export function gerarPdfGuiaConector(opcoes: OpcoesGuiaConectorPdf = {}): Uint8Array {
  const link = opcoes.link ?? null;
  const fuso = opcoes.fuso?.trim() || 'America/Manaus';

  const largura = 595;
  const altura = 842;
  const margem = 44;
  const larguraUtil = largura - margem * 2;

  const ops: string[] = [];
  const links: AnotacaoLink[] = [];

  const escrever = (x: number, y: number, fonte: 'F1' | 'F2' | 'F3', tamanho: number, cor: string, texto: string) => {
    ops.push(`${cor} rg BT /${fonte} ${tamanho} Tf 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${textoPdf(texto)}) Tj ET`);
  };

  // Faixa superior Azul Noite (#1E3350) + filete Sol (#C2540A)
  ops.push('0.118 0.200 0.314 rg');
  ops.push(`0 ${(altura - 92).toFixed(1)} ${largura} 92 re f`);
  ops.push('0.761 0.329 0.039 rg');
  ops.push(`0 ${(altura - 96).toFixed(1)} ${largura} 4 re f`);

  escrever(margem, altura - 42, 'F2', 20, '1 1 1', 'Macuxi FDV · Guia do Conector');
  escrever(margem, altura - 66, 'F1', 11, '0.788 0.808 0.835', 'Download, instalação no servidor do ERP e ativação da credencial');

  let y = altura - 126;

  // Seção 1: Download do Conector
  escrever(margem, y, 'F2', 13, '0.118 0.200 0.314', '1. Baixar o instalador do Conector');
  y -= 14;

  if (link) {
    const linhasUrl = quebrarTexto(link.url, 72);
    const tamanho = formatarTamanho(link.tamanho_bytes);
    const resumoPacote = [
      `Arquivo: ${link.arquivo}`,
      link.versao ? `Versão ${link.versao}` : null,
      tamanho,
    ]
      .filter(Boolean)
      .join(' · ');
    const validade = `Link válido até ${formatarValidade(link.expira_em, fuso)} (${fuso}).`;
    const linhasSha = link.sha256 ? quebrarTexto(`SHA-256: ${link.sha256}`, 76) : [];
    const alturaCaixa = 22 + 18 + 16 + linhasUrl.length * 13 + 16 + (linhasSha.length > 0 ? linhasSha.length * 12 + 6 : 0) + 12;

    // Caixa Pérola (#F8F6F1) com borda #DFE2E6 e barra esquerda Sol (#C2540A)
    const yBase = y - alturaCaixa;
    ops.push('0.973 0.965 0.945 rg');
    ops.push(`${margem} ${yBase.toFixed(1)} ${larguraUtil} ${alturaCaixa.toFixed(1)} re f`);
    ops.push('0.875 0.886 0.902 RG 0.8 w');
    ops.push(`${margem} ${yBase.toFixed(1)} ${larguraUtil} ${alturaCaixa.toFixed(1)} re S`);
    ops.push('0.761 0.329 0.039 rg');
    ops.push(`${margem} ${yBase.toFixed(1)} 3.5 ${alturaCaixa.toFixed(1)} re f`);

    let cy = y - 20;
    escrever(margem + 14, cy, 'F2', 10.5, '0.086 0.125 0.165', resumoPacote);
    cy -= 17;
    escrever(margem + 14, cy, 'F1', 9.5, '0.290 0.333 0.384', 'Clique no link abaixo para baixar o instalador:');
    cy -= 15;

    const topoLink = cy + 10;
    for (const linha of linhasUrl) {
      escrever(margem + 14, cy, 'F3', 8.8, '0.118 0.200 0.314', linha);
      // Sublinhado sutil indicando link clicável
      ops.push('0.118 0.200 0.314 RG 0.5 w');
      const largLinha = Math.min(larguraUtil - 28, linha.length * 5.3);
      ops.push(`${(margem + 14).toFixed(1)} ${(cy - 2).toFixed(1)} m ${(margem + 14 + largLinha).toFixed(1)} ${(cy - 2).toFixed(1)} l S`);
      cy -= 13;
    }
    const baseLink = cy + 8;
    links.push({ x1: margem + 12, y1: baseLink, x2: margem + larguraUtil - 12, y2: topoLink, uri: link.url });

    cy -= 4;
    escrever(margem + 14, cy, 'F1', 9.5, '0.290 0.333 0.384', validade);
    if (linhasSha.length > 0) {
      cy -= 14;
      for (const l of linhasSha) {
        escrever(margem + 14, cy, 'F3', 8, '0.357 0.400 0.451', l);
        cy -= 12;
      }
    }
    y = yBase - 24;
  } else {
    const linhasAviso = [
      'O instalador do Conector ainda não foi publicado neste servidor ou este guia foi aberto sem sessão.',
      'Para obter o link direto de download, acesse Empresa > Integração no portal Macuxi FDV e clique em',
      '"Baixar o guia (PDF)" no cartão Guia da coluna Integração via Conector.',
    ];
    const alturaCaixa = 20 + linhasAviso.length * 14 + 10;
    const yBase = y - alturaCaixa;
    ops.push('0.973 0.965 0.945 rg');
    ops.push(`${margem} ${yBase.toFixed(1)} ${larguraUtil} ${alturaCaixa.toFixed(1)} re f`);
    ops.push('0.875 0.886 0.902 RG 0.8 w');
    ops.push(`${margem} ${yBase.toFixed(1)} ${larguraUtil} ${alturaCaixa.toFixed(1)} re S`);
    ops.push('0.118 0.200 0.314 rg');
    ops.push(`${margem} ${yBase.toFixed(1)} 3.5 ${alturaCaixa.toFixed(1)} re f`);

    let cy = y - 20;
    for (const l of linhasAviso) {
      escrever(margem + 14, cy, 'F1', 10, '0.290 0.333 0.384', l);
      cy -= 14;
    }
    y = yBase - 24;
  }

  // Seção 2: Passo a passo de instalação
  escrever(margem, y, 'F2', 13, '0.118 0.200 0.314', '2. Passo a passo de instalação');
  y -= 20;

  const passos: ReadonlyArray<{ titulo: string; detalhe: string }> = [
    {
      titulo: '1. Instale o Conector no servidor do ERP',
      detalhe: 'Execute o instalador no servidor onde o banco de dados do ERP está acessível na rede interna.',
    },
    {
      titulo: '2. Gere a credencial no portal Macuxi FDV',
      detalhe: 'Em Empresa > Integração, na coluna "Integração via Conector", preencha Identificador e Nome e clique em "Gerar credencial".',
    },
    {
      titulo: '3. Cole o identificador e a chave na configuração',
      detalhe: 'Informe o identificador e a chave gerada no arquivo de configuração do Conector e salve o ajuste.',
    },
    {
      titulo: '4. Inicie o serviço do Conector',
      detalhe: 'Inicie o serviço e confira na tabela Conectores do portal: assim que o primeiro sinal chegar, a situação muda para "Em dia".',
    },
  ];

  for (const passo of passos) {
    escrever(margem, y, 'F2', 10.5, '0.086 0.125 0.165', passo.titulo);
    y -= 14;
    for (const linha of quebrarTexto(passo.detalhe, 86)) {
      escrever(margem + 12, y, 'F1', 10, '0.290 0.333 0.384', linha);
      y -= 14;
    }
    y -= 8;
  }

  // Seção 3: Operação e pedidos aprovados
  y -= 6;
  escrever(margem, y, 'F2', 13, '0.118 0.200 0.314', '3. Pedidos aprovados e manutenção da credencial');
  y -= 18;

  const notas = [
    '• Pedidos aprovados: o envio de pedidos aprovados ao ERP é ativado automaticamente no Conector quando nenhuma outra integração estiver configurada para recebê-los.',
    '• Bases sincronizadas: para ajustar quais bases vêm pelo Conector, clique em "Ações" na linha do Conector e escolha "Bases".',
    '• Padrão de external_id: envie sempre a chave natural limpa do ERP (sem prefixo de empresa nem de tabela), usando hífen em chaves compostas (ex.: filial 0101001, cliente 000001-01, produto CXD13062, tabela AM1, preço 0101001-AM1-CXD13062-UN).',
    '• Chave e segurança: clique sobre o identificador na tabela Conectores para copiar a chave (mediante confirmação de senha), gerar uma nova chave ou desativar o Conector.',
  ];
  for (const nota of notas) {
    for (const linha of quebrarTexto(nota, 88)) {
      escrever(margem, y, 'F1', 9.8, '0.290 0.333 0.384', linha);
      y -= 14;
    }
    y -= 6;
  }

  // Rodapé discreto
  ops.push('0.875 0.886 0.902 RG 0.6 w');
  ops.push(`${margem} 48 m ${(largura - margem).toFixed(1)} 48 l S`);
  escrever(margem, 32, 'F1', 8.5, '0.357 0.400 0.451', 'Macuxi FDV · Guia do Conector · Hub de Integração v1');

  const stream = ops.join('\n');

  // Montagem dos objetos PDF 1.4
  // 1: Catalog, 2: Pages, 3: Page, 4: F1 Helvetica, 5: F2 Helvetica-Bold, 6: F3 Courier, 7: Contents, 8..: Link Annots
  const objetos: string[] = [];
  const idsLinks: number[] = [];
  for (let i = 0; i < links.length; i += 1) idsLinks.push(8 + i);
  const annotsRef = idsLinks.length > 0 ? ` /Annots [${idsLinks.map((id) => `${id} 0 R`).join(' ')}]` : '';

  objetos.push('<< /Type /Catalog /Pages 2 0 R >>');
  objetos.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objetos.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${largura} ${altura}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R${annotsRef} >>`,
  );
  objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
  objetos.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);

  for (const a of links) {
    objetos.push(
      `<< /Type /Annot /Subtype /Link /Rect [${a.x1.toFixed(1)} ${a.y1.toFixed(1)} ${a.x2.toFixed(1)} ${a.y2.toFixed(1)}] /Border [0 0 0] /A << /S /URI /URI (${uriPdf(a.uri)}) >> >>`,
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objetos.forEach((corpo, idx) => {
    offsets.push(pdf.length);
    pdf += `${idx + 1} 0 obj\n${corpo}\nendobj\n`;
  });
  const inicioXref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`;
  return paraBytes(pdf);
}
