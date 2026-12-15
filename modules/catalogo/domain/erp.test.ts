import { describe, expect, it } from 'vitest';
import { codigoDesambiguadoNo, codigoDoSegmentoArvore, decidirColisaoEscalonada, planejarCadastroCatalogoDoErp, planejarEscalonadaDoErp, planejarEstoqueDoErp, planejarNoDoErp, planejarPrecoDoErp, planejarProdutoNoDoErp, planejarSegmentosArvoreCatalogo, planejarVinculoTabelaDoErp, precoDoErpEhDaBase } from './erp';

const preco = (extra: Record<string, unknown> = {}) => ({
  external_id: 'PR-1',
  acao: 'criado' as const,
  registro: { tabela_external_id: 'T1', tabela_nome: 'Atacado', vigencia_inicio: '2026-11-01', vigencia_fim: null, produto_external_id: 'P-1', preco_cents: 1500, ...extra },
});
const estoque = (extra: Record<string, unknown> = {}) => ({
  external_id: 'ES-1',
  acao: 'atualizado' as const,
  registro: { deposito_external_id: 'D1', deposito_nome: 'Matriz', produto_external_id: 'P-1', saldo: 12.5, ...extra },
});

describe('RN-INT-02: preço do ERP vira item de tabela do Catálogo', () => {
  it('RN-INT-02: preço válido vira upsert com tabela, produto, vigência e centavos', () => {
    expect(planejarPrecoDoErp(preco())).toEqual({
      tipo: 'upsert',
      linha: { external_id: 'PR-1', tabela_external_id: 'T1', tabela_nome: 'Atacado', produto_external_id: 'P-1', preco_cents: 1500, vigencia_inicio: '2026-11-01', vigencia_fim: null, filial_external_id: null },
    });
  });
  it('RN-INT-02: ação inativado, registro inativo ou preço zerado inativam o item (nunca apagam)', () => {
    expect(planejarPrecoDoErp({ external_id: 'PR-1', acao: 'inativado' })).toEqual({ tipo: 'inativar', external_id: 'PR-1' });
    expect(planejarPrecoDoErp(preco({ ativo: false }))).toEqual({ tipo: 'inativar', external_id: 'PR-1' });
    expect(planejarPrecoDoErp(preco({ preco_cents: 0 }))).toEqual({ tipo: 'inativar', external_id: 'PR-1' });
  });
  it('RN-INT-02: evento sem registro e sem ser inativação é ignorado', () => {
    expect(planejarPrecoDoErp({ external_id: 'PR-1', acao: 'atualizado' })).toEqual({ tipo: 'ignorar' });
  });
  it('RN-INT-02: nome da tabela vazio usa o código da tabela', () => {
    const p = planejarPrecoDoErp(preco({ tabela_nome: '  ' }));
    expect(p.tipo === 'upsert' && p.linha.tabela_nome).toBe('T1');
  });
});

describe('RN-INT-02 / RF-CAT-03: saldo de estoque do ERP', () => {
  it('RF-CAT-03: saldo vira upsert por depósito e produto; nome do depósito ausente usa o código', () => {
    expect(planejarEstoqueDoErp(estoque({ deposito_nome: null }))).toEqual({
      tipo: 'upsert',
      linha: { external_id: 'ES-1', deposito_external_id: 'D1', deposito_nome: 'D1', produto_external_id: 'P-1', saldo: 12.5 },
    });
  });
  it('RN-INT-02: inativado ou registro inativo zera/inativa o saldo; sem registro é ignorado', () => {
    expect(planejarEstoqueDoErp({ external_id: 'ES-1', acao: 'inativado' })).toEqual({ tipo: 'inativar', external_id: 'ES-1' });
    expect(planejarEstoqueDoErp(estoque({ ativo: false }))).toEqual({ tipo: 'inativar', external_id: 'ES-1' });
    expect(planejarEstoqueDoErp({ external_id: 'ES-1', acao: 'criado' })).toEqual({ tipo: 'ignorar' });
  });
});

describe('RF-CAT-04: árvore do catálogo vinda do ERP (integracao.catalogo_no.atualizado@1)', () => {
  const no = (extra: Record<string, unknown> = {}) => ({
    external_id: 'N-2',
    acao: 'criado' as const,
    registro: { codigo: ' REF ', nome: ' Refrigerantes ', pai_external_id: 'N-1', nivel: 2, ordem: 3, ...extra },
  });
  it('RF-CAT-04: nó válido vira upsert com código e nome aparados e o pai pelo external_id', () => {
    expect(planejarNoDoErp(no())).toEqual({ tipo: 'upsert', linha: { external_id: 'N-2', codigo: 'REF', nome: 'Refrigerantes', pai_external_id: 'N-1', nivel: 2, ordem: 3 } });
  });
  it('RF-CAT-04: sem pai é raiz de nível 1', () => {
    expect(planejarNoDoErp(no({ pai_external_id: null, nivel: 1 }))).toMatchObject({ tipo: 'upsert', linha: { pai_external_id: null, nivel: 1 } });
  });
  it('RF-CAT-04: raiz com nível diferente de 1, ou filho no nível 1, é ignorado (o banco recusaria; o dado do ERP não trava a fila)', () => {
    expect(planejarNoDoErp(no({ pai_external_id: null, nivel: 2 }))).toEqual({ tipo: 'ignorar' });
    expect(planejarNoDoErp(no({ nivel: 1 }))).toEqual({ tipo: 'ignorar' });
  });
  it('RF-CAT-04: nó inativado pelo ERP some da árvore (soft delete), nunca é apagado', () => {
    expect(planejarNoDoErp({ external_id: 'N-2', acao: 'inativado' })).toEqual({ tipo: 'inativar', external_id: 'N-2' });
    expect(planejarNoDoErp(no({ ativo: false }))).toEqual({ tipo: 'inativar', external_id: 'N-2' });
  });
  it('RF-CAT-04: evento sem registro e sem ser inativação é ignorado; nome vazio também', () => {
    expect(planejarNoDoErp({ external_id: 'N-2', acao: 'atualizado' })).toEqual({ tipo: 'ignorar' });
    expect(planejarNoDoErp(no({ nome: '  ' }))).toEqual({ tipo: 'ignorar' });
  });
});

describe('RF-CAT-04: vínculo produto → nó (arvore_catalogo embutida e catalogo_no_external_id legado)', () => {
  it('RF-CAT-04: planejarSegmentosArvoreCatalogo faz trim, descarta vazios e gera código e external_id determinísticos', () => {
    const segs = planejarSegmentosArvoreCatalogo(['  Filtros ', '', '  Óleo & Lubrificantes  ', '   ', 'Linha Leve']);
    expect(segs).toEqual([
      { nivel: 1, nome: 'Filtros', codigo: 'FILTROS', external_id: 'ARV:FILTROS' },
      { nivel: 2, nome: 'Óleo & Lubrificantes', codigo: 'OLEO-LUBRIFICANTES-E4B62E85', external_id: 'ARV:FILTROS/OLEO-LUBRIFICANTES-E4B62E85' },
      { nivel: 3, nome: 'Linha Leve', codigo: 'LINHA-LEVE', external_id: 'ARV:FILTROS/OLEO-LUBRIFICANTES-E4B62E85/LINHA-LEVE' },
    ]);
    // 100% determinístico entre chamadas
    expect(planejarSegmentosArvoreCatalogo(['Filtros', 'Óleo & Lubrificantes', 'Linha Leve'])).toEqual(segs);
  });

  it('FDV-01 / RF-CAT-04: Suporte, Suporte+ e Suporte- geram códigos e ARV:* distintos e 100% idênticos ao algoritmo do ERP', () => {
    // Algoritmo de referência do Macuxi ERP (FNV-1a 32-bit em 8 hex maiúsculos sobre semAcento)
    const refErp = (nome: string): string => {
      const semAcento = nome.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ');
      let h = 0x811c9dc5;
      for (let i = 0; i < semAcento.length; i += 1) {
        h ^= semAcento.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
      }
      const hash8 = (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
      const temSimbolo = /[^A-Z0-9 ]/.test(semAcento);
      const slug = semAcento.replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      if (!temSimbolo && slug.length > 0 && slug.length <= 60) return slug;
      if (!slug) return `NO-${hash8}`;
      const prefixo = slug.slice(0, 60 - 9).replace(/-+$/, '');
      return prefixo ? `${prefixo}-${hash8}` : `NO-${hash8}`;
    };

    const codBase = codigoDoSegmentoArvore('Suporte');
    const codMais = codigoDoSegmentoArvore('Suporte+');
    const codMenos = codigoDoSegmentoArvore('Suporte-');

    expect(codBase).toBe('SUPORTE');
    expect(codMais).toBe('SUPORTE-F6FDD5E6');
    expect(codMenos).toBe('SUPORTE-F8FDD90C');
    expect(new Set([codBase, codMais, codMenos]).size).toBe(3);

    for (const amostra of ['Suporte', 'Suporte+', 'Suporte-', '  suporte+  ', 'Óleo & Lubrificantes', 'A/B', 'A+B', 'A-B', '***', '+++', 'Linha  Leve', 'A'.repeat(65)]) {
      expect(codigoDoSegmentoArvore(amostra)).toBe(refErp(amostra));
    }

    const arvBase = planejarSegmentosArvoreCatalogo(['Motores', 'Suporte'])!;
    const arvMais = planejarSegmentosArvoreCatalogo(['Motores', 'Suporte+'])!;
    const arvMenos = planejarSegmentosArvoreCatalogo(['Motores', 'Suporte-'])!;
    expect(arvBase[1]).toEqual({ nivel: 2, nome: 'Suporte', codigo: 'SUPORTE', external_id: 'ARV:MOTORES/SUPORTE' });
    expect(arvMais[1]).toEqual({ nivel: 2, nome: 'Suporte+', codigo: 'SUPORTE-F6FDD5E6', external_id: 'ARV:MOTORES/SUPORTE-F6FDD5E6' });
    expect(arvMenos[1]).toEqual({ nivel: 2, nome: 'Suporte-', codigo: 'SUPORTE-F8FDD90C', external_id: 'ARV:MOTORES/SUPORTE-F8FDD90C' });
    expect(new Set([arvBase[1]!.external_id, arvMais[1]!.external_id, arvMenos[1]!.external_id]).size).toBe(3);
  });

  it('FDV-01 / RN-CAT-18: codigoDesambiguadoNo gera códigos determinísticos <= 60 chars e distintos por external_id', () => {
    const a = codigoDesambiguadoNo('SUPORTE', 'N-SUP-MAIS');
    const b = codigoDesambiguadoNo('SUPORTE', 'N-SUP-MENOS');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^SUPORTE-[0-9A-F]{8}$/);
    expect(b).toMatch(/^SUPORTE-[0-9A-F]{8}$/);
    expect(codigoDesambiguadoNo('SUPORTE', 'N-SUP-MAIS')).toBe(a);
    const longo = codigoDesambiguadoNo('X'.repeat(60), 'N-EXT-1');
    expect(longo.length).toBeLessThanOrEqual(60);
    expect(longo).toMatch(/^X{51}-[0-9A-F]{8}$/);
  });

  describe('ERP-01 / FDV-01: regressão permanente Suporte+ vs Suporte- (ordem inversa, carga delta e reenvio isolado)', () => {
    const eventoProdutoArvore = (external_id: string, arvore: readonly string[], acao: 'criado' | 'atualizado' = 'criado') => ({
      external_id,
      acao,
      registro: { arvore_catalogo: arvore },
    });

    it('FDV-01 / ERP-01 (ordem inversa): Suporte- antes de Suporte+ produz códigos e ARV:* idênticos à ordem direta, sem colisão nem sobrescrita', () => {
      const ordemDireta = new Map([
        ['AUDSUP1', planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP1', ['Motores', 'Suporte+']))],
        ['AUDSUP2', planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP2', ['Motores', 'Suporte-']))],
      ]);
      const ordemInversa = new Map([
        ['AUDSUP2', planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP2', ['Motores', 'Suporte-']))],
        ['AUDSUP1', planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP1', ['Motores', 'Suporte+']))],
      ]);

      expect(ordemInversa.get('AUDSUP1')).toEqual(ordemDireta.get('AUDSUP1'));
      expect(ordemInversa.get('AUDSUP2')).toEqual(ordemDireta.get('AUDSUP2'));

      const planoMais = ordemInversa.get('AUDSUP1');
      const planoMenos = ordemInversa.get('AUDSUP2');
      expect(planoMais).toMatchObject({
        tipo: 'vincular_arvore',
        produto_external_id: 'AUDSUP1',
        segmentos: [
          { nivel: 1, nome: 'Motores', codigo: 'MOTORES', external_id: 'ARV:MOTORES' },
          { nivel: 2, nome: 'Suporte+', codigo: 'SUPORTE-F6FDD5E6', external_id: 'ARV:MOTORES/SUPORTE-F6FDD5E6' },
        ],
      });
      expect(planoMenos).toMatchObject({
        tipo: 'vincular_arvore',
        produto_external_id: 'AUDSUP2',
        segmentos: [
          { nivel: 1, nome: 'Motores', codigo: 'MOTORES', external_id: 'ARV:MOTORES' },
          { nivel: 2, nome: 'Suporte-', codigo: 'SUPORTE-F8FDD90C', external_id: 'ARV:MOTORES/SUPORTE-F8FDD90C' },
        ],
      });

      // Fluxo legado: ordem inversa de desambiguação por external_id mantém códigos determinísticos e distintos
      const legadoInverso = [codigoDesambiguadoNo('SUPORTE', 'N-SUP-MENOS'), codigoDesambiguadoNo('SUPORTE', 'N-SUP-MAIS')];
      const legadoDireto = [codigoDesambiguadoNo('SUPORTE', 'N-SUP-MAIS'), codigoDesambiguadoNo('SUPORTE', 'N-SUP-MENOS')];
      expect(legadoInverso[0]).toBe(legadoDireto[1]);
      expect(legadoInverso[1]).toBe(legadoDireto[0]);
      expect(legadoInverso[0]).not.toBe(legadoInverso[1]);
    });

    it('FDV-01 / ERP-01 (carga delta): atualizar Suporte+ ou Suporte- em carga incremental preserva external_id sem afetar nem duplicar o irmão', () => {
      const inicialMais = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP1', ['Motores', 'Suporte+'], 'criado'));
      const inicialMenos = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP2', ['Motores', 'Suporte-'], 'criado'));

      const deltaMais = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP1', ['Motores', '  Suporte+  '], 'atualizado'));
      const deltaMenos = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP2', ['  Motores ', 'Suporte- '], 'atualizado'));

      expect(deltaMais).toEqual(inicialMais);
      expect(deltaMenos).toEqual(inicialMenos);
      expect(deltaMais.tipo === 'vincular_arvore' && deltaMais.segmentos[1]?.external_id).toBe('ARV:MOTORES/SUPORTE-F6FDD5E6');
      expect(deltaMenos.tipo === 'vincular_arvore' && deltaMenos.segmentos[1]?.external_id).toBe('ARV:MOTORES/SUPORTE-F8FDD90C');

      // Fluxo legado: atualização delta de um nó preserva external_id e código desambiguado sem colidir com o irmão
      const noDelta = planejarNoDoErp({
        external_id: 'N-SUP-MENOS',
        acao: 'atualizado',
        registro: { codigo: 'SUPORTE', nome: 'Suporte- Delta', pai_external_id: 'N-PAI', nivel: 2, ordem: 2 },
      });
      expect(noDelta).toEqual({
        tipo: 'upsert',
        linha: { external_id: 'N-SUP-MENOS', codigo: 'SUPORTE', nome: 'Suporte- Delta', pai_external_id: 'N-PAI', nivel: 2, ordem: 2 },
      });
      expect(codigoDesambiguadoNo('SUPORTE', 'N-SUP-MENOS')).not.toBe(codigoDesambiguadoNo('SUPORTE', 'N-SUP-MAIS'));
    });

    it('FDV-01 / ERP-01 (reenvio isolado): reenviar isoladamente apenas AUDSUP2 (Suporte-) ou apenas AUDSUP1 (Suporte+) é idempotente e íntegro', () => {
      const refMais = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP1', ['Motores', 'Suporte+'], 'criado'));
      const refMenos = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP2', ['Motores', 'Suporte-'], 'criado'));

      const reenvioAudSup2Atualizado = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP2', ['Motores', 'Suporte-'], 'atualizado'));
      const reenvioAudSup2Criado = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP2', ['Motores', 'Suporte-'], 'criado'));
      expect(reenvioAudSup2Atualizado).toEqual(refMenos);
      expect(reenvioAudSup2Criado).toEqual(refMenos);

      const reenvioAudSup1Atualizado = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP1', ['Motores', 'Suporte+'], 'atualizado'));
      const reenvioAudSup1Criado = planejarProdutoNoDoErp(eventoProdutoArvore('AUDSUP1', ['Motores', 'Suporte+'], 'criado'));
      expect(reenvioAudSup1Atualizado).toEqual(refMais);
      expect(reenvioAudSup1Criado).toEqual(refMais);

      expect(refMais.tipo === 'vincular_arvore' && refMenos.tipo === 'vincular_arvore' && refMais.segmentos[1]!.external_id !== refMenos.segmentos[1]!.external_id).toBe(true);
    });
  });

  it('RF-CAT-04: segmento > 60 chars ou só símbolos recebe sufixo hash determinístico mantendo [A-Z0-9-] <= 60 chars e external_id <= 200 chars', () => {
    const longoA = `${'A'.repeat(55)} Alfa Detalhe Final`;
    const longoB = `${'A'.repeat(55)} Beta Detalhe Final`;
    const segA = planejarSegmentosArvoreCatalogo([longoA])!;
    const segB = planejarSegmentosArvoreCatalogo([longoB])!;
    expect(segA[0]!.codigo.length).toBeLessThanOrEqual(60);
    expect(segA[0]!.codigo).toMatch(/^[A-Z0-9-]+$/);
    expect(segA[0]!.codigo).not.toBe(segB[0]!.codigo);

    const simbolosA = planejarSegmentosArvoreCatalogo(['***'])!;
    const simbolosB = planejarSegmentosArvoreCatalogo(['+++'])!;
    expect(simbolosA[0]!.codigo).toMatch(/^NO-[0-9A-F]{8}$/);
    expect(simbolosA[0]!.codigo).not.toBe(simbolosB[0]!.codigo);

    const caminho8 = Array.from({ length: 8 }, (_, i) => `Nivel ${i + 1} ${'X'.repeat(45)}`);
    const segs8 = planejarSegmentosArvoreCatalogo(caminho8)!;
    expect(segs8).toHaveLength(8);
    for (const s of segs8) {
      expect(s.codigo.length).toBeLessThanOrEqual(60);
      expect(s.external_id.length).toBeLessThanOrEqual(200);
      expect(s.external_id.startsWith('ARV:')).toBe(true);
    }
    expect(planejarSegmentosArvoreCatalogo(caminho8)).toEqual(segs8);
  });

  it('RF-CAT-04: planejarSegmentosArvoreCatalogo retorna [] para vazia/só espaços e null quando viola 8 níveis ou 120 chars', () => {
    expect(planejarSegmentosArvoreCatalogo([])).toEqual([]);
    expect(planejarSegmentosArvoreCatalogo([' ', ''])).toEqual([]);
    expect(planejarSegmentosArvoreCatalogo(['1', '2', '3', '4', '5', '6', '7', '8', '9'])).toBeNull();
    expect(planejarSegmentosArvoreCatalogo(['A'.repeat(121)])).toBeNull();
    expect(planejarSegmentosArvoreCatalogo(['A'.repeat(120)])).toHaveLength(1);
  });

  it('RF-CAT-04: prioridade 1 — arvore_catalogo válida e produto ativo vira vincular_arvore com categoria_sugerida (prevalece sobre legado)', () => {
    const p = planejarProdutoNoDoErp({
      external_id: 'P-1',
      acao: 'atualizado',
      registro: { arvore_catalogo: ['Filtros', 'Óleo', 'Leve'], catalogo_no_external_id: 'N-LEGADO' },
    });
    expect(p).toEqual({
      tipo: 'vincular_arvore',
      produto_external_id: 'P-1',
      external_id: 'P-1',
      categoria_sugerida: 'Filtros',
      segmentos: [
        { nivel: 1, nome: 'Filtros', codigo: 'FILTROS', external_id: 'ARV:FILTROS' },
        { nivel: 2, nome: 'Óleo', codigo: 'OLEO', external_id: 'ARV:FILTROS/OLEO' },
        { nivel: 3, nome: 'Leve', codigo: 'LEVE', external_id: 'ARV:FILTROS/OLEO/LEVE' },
      ],
    });
  });

  it('RF-CAT-04: arvore_catalogo null, [], só espaços ou produto inativo/inativado desvincula; árvore fora do limite é ignorada', () => {
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'atualizado', registro: { arvore_catalogo: null, catalogo_no_external_id: 'N-2' } })).toEqual({ tipo: 'desvincular', produto_external_id: 'P-1' });
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'atualizado', registro: { arvore_catalogo: [], catalogo_no_external_id: 'N-2' } })).toEqual({ tipo: 'desvincular', produto_external_id: 'P-1' });
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'atualizado', registro: { arvore_catalogo: ['   '] } })).toEqual({ tipo: 'desvincular', produto_external_id: 'P-1' });
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'atualizado', registro: { arvore_catalogo: ['Filtros'], ativo: false } })).toEqual({ tipo: 'desvincular', produto_external_id: 'P-1' });
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'inativado', registro: { arvore_catalogo: ['Filtros'] } })).toEqual({ tipo: 'desvincular', produto_external_id: 'P-1' });
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'atualizado', registro: { arvore_catalogo: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] } })).toEqual({ tipo: 'ignorar' });
  });

  it('RF-CAT-04: prioridade 2 (legado) — sem arvore_catalogo, catalogo_no_external_id mantém exatamente o vínculo atual', () => {
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'atualizado', registro: { catalogo_no_external_id: 'N-2' } })).toEqual({ tipo: 'vincular', produto_external_id: 'P-1', no_external_id: 'N-2', external_id: 'P-1' });
  });
  it('RF-CAT-04: produto sem nó, ou inativado, solta o vínculo', () => {
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'atualizado', registro: { catalogo_no_external_id: null } })).toEqual({ tipo: 'desvincular', produto_external_id: 'P-1' });
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'inativado' })).toEqual({ tipo: 'desvincular', produto_external_id: 'P-1' });
  });
  it('RF-CAT-04: evento sem registro e sem ser inativação é ignorado', () => {
    expect(planejarProdutoNoDoErp({ external_id: 'P-1', acao: 'atualizado' })).toEqual({ tipo: 'ignorar' });
  });
});

describe('RN-CAT-11 / RN-CAT-09: cadastro do Catálogo vindo do ERP (aplicação, oferece junto, etiquetas)', () => {
  const evento = (registro: Record<string, unknown> | undefined, acao: 'criado' | 'atualizado' | 'inativado' = 'atualizado') => ({ external_id: 'P1', acao, ...(registro ? { registro } : {}) });
  const plano = (registro: Record<string, unknown> | undefined, max = 20_000, acao: 'criado' | 'atualizado' | 'inativado' = 'atualizado') => planejarCadastroCatalogoDoErp(evento(registro, acao), { aplicacaoMax: max });

  it('RN-CAT-11: campo ausente não altera nada; null ou vazio limpa a aplicação', () => {
    expect(plano({})).toEqual({});
    expect(plano({ aplicacao: null })).toEqual({ aplicacao: null });
    expect(plano({ aplicacao: '   ' })).toEqual({ aplicacao: null });
  });

  it('RN-CAT-11: corta de novo no aplicacao_max_cadastro do tenant, sem aviso', () => {
    expect(plano({ aplicacao: 'x'.repeat(300) }, 100).aplicacao).toHaveLength(100);
    const longa = 'Á'.repeat(9700) + ' Gol 2012';
    expect(plano({ aplicacao: longa }).aplicacao).toBe(longa);
    expect(plano({ aplicacao: 'x'.repeat(20_001) }).aplicacao).toHaveLength(20_000);
    expect(plano({ aplicacao: ' Fiat Uno 2010–2014 ' }).aplicacao).toBe('Fiat Uno 2010–2014');
  });

  it('RN-CAT-09: oferece junto fica nos 5 primeiros, sem repetir e sem o próprio produto', () => {
    expect(plano({ oferece_junto: ['A', 'B', 'A', 'P1', 'C', 'D', 'E', 'F', 'G'] }).ofereceJunto).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(plano({ oferece_junto: null })).toEqual({ ofereceJunto: [] });
  });

  it('RN-CAT-09: etiquetas ficam nas 4 primeiras, de até 20 caracteres', () => {
    expect(plano({ etiquetas: ['Dianteira', 'Novo', 'x'.repeat(25), 'D', 'E'] }).etiquetas).toEqual(['Dianteira', 'Novo', 'x'.repeat(20), 'D']);
  });

  it('RN-CAT-11: produto inativado ou evento sem registro não altera o cadastro', () => {
    expect(plano({ aplicacao: 'x' }, 2000, 'inativado')).toEqual({});
    expect(planejarCadastroCatalogoDoErp(evento(undefined), { aplicacaoMax: 2000 })).toEqual({});
  });
});

describe('RN-VEN-15 (nova): preço do ERP com unidade diferente da base não vira preço da UN', () => {
  it('RN-VEN-15: a linha com unidade segue no plano com a sigla, para o consumidor conferir com a base do produto e avisar', () => {
    const p = planejarPrecoDoErp(preco({ unidade: ' CX ' }));
    expect(p.tipo === 'upsert' && p.linha.unidade).toBe('CX');
  });
  it('RN-VEN-15: unidade vazia ou ausente = unidade base (sem o campo na linha)', () => {
    for (const u of [undefined, null, '  ']) expect(planejarPrecoDoErp(preco({ unidade: u }))).toMatchObject({ tipo: 'upsert' });
    const p = planejarPrecoDoErp(preco({ unidade: '  ' }));
    expect(p.tipo === 'upsert' && 'unidade' in p.linha).toBe(false);
  });
  it('RN-VEN-15: só vale como preço da UN a unidade igual à base do produto (sem diferenciar maiúsculas)', () => {
    expect(precoDoErpEhDaBase('UN', 'un')).toBe(true);
    expect(precoDoErpEhDaBase(undefined, 'UN')).toBe(true);
    expect(precoDoErpEhDaBase('CX', 'UN')).toBe(false);
    expect(precoDoErpEhDaBase('CX', null)).toBe(false);
  });
});

const escalonada = (extra: Record<string, unknown> = {}) => ({
  external_id: 'ESC-1',
  acao: 'criado' as const,
  registro: { produto_external_id: 'P-1', medida: 'FD', quantidade_minima: 10, preco_unidade_cents: 900, vigencia_inicio: '2026-11-01', vigencia_fim: null, tabela_external_id: null, ...extra },
});

describe('RN-VEN-23: tabela escalonada do ERP vira faixa do Catálogo', () => {
  it('RN-VEN-23: faixa válida vira upsert com produto, medida, mínimo, preço da unidade base, vigência e tabela', () => {
    expect(planejarEscalonadaDoErp(escalonada({ tabela_external_id: 'T1' }))).toEqual({
      tipo: 'upsert',
      linha: { external_id: 'ESC-1', produto_external_id: 'P-1', medida: 'FD', quantidade_minima: 10, preco_unidade_cents: 900, vigencia_inicio: '2026-11-01', vigencia_fim: null, tabela_external_id: 'T1', filial_external_id: null },
    });
  });
  it('RN-VEN-23: medida e tabela ausentes = unidade base e todas as tabelas', () => {
    const p = planejarEscalonadaDoErp(escalonada({ medida: undefined, tabela_external_id: undefined }));
    expect(p.tipo === 'upsert' && [p.linha.medida, p.linha.tabela_external_id]).toEqual([null, null]);
  });
  it('RN-VEN-23: ação inativado ou registro inativo inativam a faixa (nunca apagam)', () => {
    expect(planejarEscalonadaDoErp({ external_id: 'ESC-1', acao: 'inativado' })).toEqual({ tipo: 'inativar', external_id: 'ESC-1' });
    expect(planejarEscalonadaDoErp(escalonada({ ativo: false }))).toEqual({ tipo: 'inativar', external_id: 'ESC-1' });
  });
  it('RN-VEN-23: faixa inválida para o Catálogo (preço zero, fim antes do início) inativa em vez de gravar', () => {
    expect(planejarEscalonadaDoErp(escalonada({ preco_unidade_cents: 0 }))).toEqual({ tipo: 'inativar', external_id: 'ESC-1' });
    expect(planejarEscalonadaDoErp(escalonada({ vigencia_fim: '2026-10-31' }))).toEqual({ tipo: 'inativar', external_id: 'ESC-1' });
  });
  it('RN-VEN-23: evento sem registro e sem ser inativação é ignorado', () => {
    expect(planejarEscalonadaDoErp({ external_id: 'ESC-1', acao: 'atualizado' })).toEqual({ tipo: 'ignorar' });
  });
});

describe('RN-VEN-23: colisão da faixa do ERP na chave do índice único', () => {
  it('RN-VEN-23: sem colisão ou a mesma linha = nenhuma ação', () => {
    expect(decidirColisaoEscalonada(null, 'ESC-1', false)).toBe('nenhuma');
    expect(decidirColisaoEscalonada('ESC-1', 'ESC-1', true)).toBe('nenhuma');
  });
  it('RN-VEN-23: faixa manual na mesma chave é adotada pelo ERP', () => {
    expect(decidirColisaoEscalonada(null, 'ESC-1', true)).toBe('adotar');
  });
  it('RN-VEN-23: faixa de outro registro do ERP na mesma chave é substituída pela nova (nunca recusa nem repete)', () => {
    expect(decidirColisaoEscalonada('ESC-0', 'ESC-1', true)).toBe('substituir');
  });
});

describe('RN-CAT-06: vínculo cliente -> tabela de preço vindo do ERP (T-0120)', () => {
  const cli = (registro: Record<string, unknown> | undefined, acao: 'criado' | 'atualizado' | 'inativado' = 'atualizado') => ({ external_id: 'C-1', acao, ...(registro ? { registro } : {}) });
  it('RN-CAT-06: campo com a chave da tabela vira vínculo do cliente', () => {
    expect(planejarVinculoTabelaDoErp(cli({ tabela_preco_external_id: ' TAB-A ' }))).toEqual({ tipo: 'vincular', cliente_external_id: 'C-1', tabela_external_id: 'TAB-A' });
  });
  it('RN-CAT-06: null desvincula (volta à tabela padrão)', () => {
    expect(planejarVinculoTabelaDoErp(cli({ tabela_preco_external_id: null }))).toEqual({ tipo: 'desvincular', cliente_external_id: 'C-1' });
  });
  it('RN-CAT-06: campo ausente não altera o vínculo', () => {
    expect(planejarVinculoTabelaDoErp(cli({}))).toEqual({ tipo: 'ignorar' });
    expect(planejarVinculoTabelaDoErp(cli(undefined))).toEqual({ tipo: 'ignorar' });
  });
  it('RN-CAT-06: cliente inativado no ERP ou chave vazia não mexem no vínculo', () => {
    expect(planejarVinculoTabelaDoErp(cli({ tabela_preco_external_id: 'TAB-A' }, 'inativado'))).toEqual({ tipo: 'ignorar' });
    expect(planejarVinculoTabelaDoErp(cli({ tabela_preco_external_id: '   ' }))).toEqual({ tipo: 'ignorar' });
  });
});

describe('RN-CORE-39: filial_external_id no preço, no estoque e na escalonada do ERP (T-0149)', () => {
  const preco = { tabela_external_id: 'TAB-A', tabela_nome: 'Atacado', vigencia_inicio: '2026-11-01', produto_external_id: 'P-1', preco_cents: 1000 };
  const linhaPreco = (registro: Record<string, unknown>) => {
    const p = planejarPrecoDoErp({ external_id: 'PR-1', acao: 'criado', registro: { ...preco, ...registro } });
    return p.tipo === 'upsert' ? p.linha.filial_external_id : 'nao-upsert';
  };
  it('RN-CORE-39: preço com filial_external_id leva a chave da filial; ausente ou nulo = filial padrão (null no plano)', () => {
    expect(linhaPreco({ filial_external_id: ' FIL-2 ' })).toBe('FIL-2');
    expect(linhaPreco({})).toBeNull();
    expect(linhaPreco({ filial_external_id: null })).toBeNull();
  });
  const est = { deposito_external_id: 'DEP-1', produto_external_id: 'P-1', saldo: 5 };
  const filialEstoque = (registro: Record<string, unknown>) => {
    const p = planejarEstoqueDoErp({ external_id: 'E-1', acao: 'criado', registro: { ...est, ...registro } });
    return p.tipo === 'upsert' ? p.linha.filial_external_id : 'nao-upsert';
  };
  it('RN-CORE-39: estoque distingue filial ausente (depósito conhecido não muda) de nula (padrão) e informada', () => {
    expect(filialEstoque({})).toBeUndefined();
    expect(filialEstoque({ filial_external_id: null })).toBeNull();
    expect(filialEstoque({ filial_external_id: 'FIL-2' })).toBe('FIL-2');
  });
  const esc = { produto_external_id: 'P-1', quantidade_minima: 10, preco_unidade_cents: 900, vigencia_inicio: '2026-11-01' };
  const filialEsc = (registro: Record<string, unknown>) => {
    const p = planejarEscalonadaDoErp({ external_id: 'ESC-1', acao: 'criado', registro: { ...esc, ...registro } });
    return p.tipo === 'upsert' ? p.linha.filial_external_id : 'nao-upsert';
  };
  it('RN-CORE-39: escalonada sem filial vale para todas (null); com filial leva a chave', () => {
    expect(filialEsc({})).toBeNull();
    expect(filialEsc({ filial_external_id: 'FIL-2' })).toBe('FIL-2');
  });
});
