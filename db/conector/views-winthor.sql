-- =====================================================================================================================
-- Macuxi FDV — Pacote TOTVS WinThor (Oracle 12c+/19c) · 12 Views Somente Leitura
-- Dono: banco-dados · Referência: ADR 0092 (RN-INT-41) e db/conector/views-modelo.sql
--
-- COMO INSTALAR EM ~15 MINUTOS (somente leitura no Oracle WinThor)
--   1. Ajuste o fuso horário 'America/Manaus' se o banco do cliente estiver em outro fuso IANA
--      (ex.: 'America/Sao_Paulo').
--   2. Execute este arquivo no schema proprietário das tabelas PC* do WinThor.
--   3. Conceda SELECT nas 12 views vw_macuxi_* ao usuário somente leitura MACUXI_RO (bloco final).
--   4. Aponte o Conector Macuxi (db/conector) para o usuário MACUXI_RO.
--
-- REGRAS SEGUIDAS EM TODAS AS 12 VIEWS
--   - Colunas 1:1 com o contrato canônico (modules/integracao/contracts/entidades.ts — SCHEMA_REGISTRO).
--   - external_id é sempre chave interna do ERP (nunca CPF/CNPJ).
--   - alterado_em sempre em UTC (TIMESTAMP(3)), nunca nulo.
--   - Dinheiro sempre em centavos inteiros (NUMBER(19,0)); quantidades em NUMBER(13,4), nunca FLOAT/BINARY_DOUBLE.
--   - Alinhamento à migração 0127 (Caixa Master, Preço por Unidade, 3 Endereços + IBGE) e 0129 (Crédito NCC).
-- =====================================================================================================================


-- ---------------------------------------------------------------------------------------------------------------------
-- 1. vw_macuxi_filial (PCFILIAL)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_filial AS
SELECT
  CAST(TRIM(f.CODIGO) AS VARCHAR2(200))                                         AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(f.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN f.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  SUBSTR(TRIM(f.CODIGO), 1, 20)                                                 AS codigo,
  SUBSTR(TRIM(NVL(f.FANTASIA, f.RAZAOSOCIAL)), 1, 80)                           AS nome,
  SUBSTR(TRIM(f.CIDADE), 1, 80)                                                 AS cidade,
  UPPER(TRIM(f.UF))                                                             AS uf,
  REGEXP_REPLACE(f.CGC, '[^0-9]', '')                                           AS cnpj,
  SUBSTR(TRIM(f.ENDERECO), 1, 160)                                              AS logradouro,
  SUBSTR(TRIM(NVL(f.NUMERO, 'S/N')), 1, 20)                                     AS numero,
  CAST(NULL AS VARCHAR2(80))                                                    AS complemento,
  SUBSTR(TRIM(f.BAIRRO), 1, 80)                                                 AS bairro,
  REGEXP_REPLACE(f.CEP, '[^0-9]', '')                                           AS cep,
  SUBSTR(TRIM(f.TELEFONE), 1, 30)                                               AS telefone
FROM PCFILIAL f;


-- ---------------------------------------------------------------------------------------------------------------------
-- 2. vw_macuxi_vendedor (PCUSUARI + PCSUPERV) — hierarquia comercial (ADR 0081)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_vendedor AS
SELECT
  TO_CHAR(u.CODUSUR)                                                            AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(u.DTULTALTER, NVL(u.DTINICIO, SYSDATE)) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN NVL(u.BLOQUEIO, 'N') <> 'S' AND u.DTTERMINO IS NULL THEN 1 ELSE 0 END AS ativo,
  SUBSTR(TRIM(u.NOME), 1, 120)                                                  AS nome,
  SUBSTR(TRIM(u.EMAIL), 1, 160)                                                 AS email,
  SUBSTR(TRIM(NVL(u.TELEFONE1, u.CELULAR)), 1, 30)                              AS telefone,
  CASE WHEN u.CODFILIAL IS NOT NULL THEN TRIM(TO_CHAR(u.CODFILIAL)) END         AS filial_external_id,
  CASE WHEN u.CODSUPERVISOR IS NOT NULL THEN TO_CHAR(u.CODSUPERVISOR) END       AS supervisor_external_id,
  CASE WHEN s.CODGERENTE IS NOT NULL THEN TO_CHAR(s.CODGERENTE) END             AS gerente_external_id
FROM PCUSUARI u
LEFT JOIN PCSUPERV s ON s.CODSUPERVISOR = u.CODSUPERVISOR;


-- ---------------------------------------------------------------------------------------------------------------------
-- 3. vw_macuxi_catalogo_no (PCDEPTO / PCSECAO / PCCATEGORIA / PCSUBCATEGORIA)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_catalogo_no AS
SELECT
  'DEP:' || TO_CHAR(d.CODEPTO)                                                  AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(d.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN d.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  'DEP-' || TO_CHAR(d.CODEPTO)                                                  AS codigo,
  SUBSTR(TRIM(d.DESCRICAO), 1, 120)                                             AS nome,
  CAST(NULL AS VARCHAR2(200))                                                   AS pai_external_id,
  1                                                                             AS nivel,
  NVL(d.CODEPTO, 0)                                                             AS ordem
FROM PCDEPTO d
UNION ALL
SELECT
  'SEC:' || TO_CHAR(s.CODSEC)                                                   AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(s.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN s.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  'SEC-' || TO_CHAR(s.CODSEC)                                                   AS codigo,
  SUBSTR(TRIM(s.DESCRICAO), 1, 120)                                             AS nome,
  'DEP:' || TO_CHAR(s.CODEPTO)                                                  AS pai_external_id,
  2                                                                             AS nivel,
  NVL(s.CODSEC, 0)                                                              AS ordem
FROM PCSECAO s
UNION ALL
SELECT
  'CAT:' || TO_CHAR(c.CODCATEGORIA)                                             AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(c.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN c.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  'CAT-' || TO_CHAR(c.CODCATEGORIA)                                             AS codigo,
  SUBSTR(TRIM(c.CATEGORIA), 1, 120)                                             AS nome,
  'SEC:' || TO_CHAR(c.CODSEC)                                                   AS pai_external_id,
  3                                                                             AS nivel,
  NVL(c.CODCATEGORIA, 0)                                                        AS ordem
FROM PCCATEGORIA c
UNION ALL
SELECT
  'SUB:' || TO_CHAR(sc.CODSUBCATEGORIA)                                         AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(sc.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  1                                                                             AS ativo,
  'SUB-' || TO_CHAR(sc.CODSUBCATEGORIA)                                         AS codigo,
  SUBSTR(TRIM(sc.SUBCATEGORIA), 1, 120)                                         AS nome,
  'CAT:' || TO_CHAR(sc.CODCATEGORIA)                                            AS pai_external_id,
  4                                                                             AS nivel,
  NVL(sc.CODSUBCATEGORIA, 0)                                                    AS ordem
FROM PCSUBCATEGORIA sc;


-- ---------------------------------------------------------------------------------------------------------------------
-- 4. vw_macuxi_forma_pagamento (PCCOB)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_forma_pagamento AS
SELECT
  UPPER(TRIM(c.CODCOB))                                                         AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(c.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN c.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  UPPER(SUBSTR(TRIM(c.CODCOB), 1, 20))                                          AS codigo,
  SUBSTR(TRIM(c.COBRANCA), 1, 60)                                               AS nome,
  0                                                                             AS ordem
FROM PCCOB c;


-- ---------------------------------------------------------------------------------------------------------------------
-- 5. vw_macuxi_prazo_pagamento (PCPLPAG + PCCOB) — contrato v2 (ADR 0072)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_prazo_pagamento AS
SELECT
  UPPER(TRIM(cb.CODCOB)) || ':' || TO_CHAR(p.CODPLPAG)                          AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(p.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN p.DTEXCLUSAO IS NULL AND cb.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END    AS ativo,
  UPPER(TRIM(cb.CODCOB))                                                        AS forma_external_id,
  UPPER(SUBSTR(TRIM(cb.CODCOB) || '-' || TO_CHAR(p.CODPLPAG), 1, 20))           AS codigo,
  SUBSTR(TRIM(p.DESCRICAO), 1, 60)                                              AS descricao,
  '[' ||
    CASE
      WHEN NVL(p.NUMPR, 1) <= 1 THEN TO_CHAR(NVL(p.PRAZO1, NVL(p.NUMDIAS, 0)))
      ELSE
        TO_CHAR(NVL(p.PRAZO1, 0))
        || CASE WHEN p.NUMPR >= 2 AND p.PRAZO2 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO2) ELSE '' END
        || CASE WHEN p.NUMPR >= 3 AND p.PRAZO3 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO3) ELSE '' END
        || CASE WHEN p.NUMPR >= 4 AND p.PRAZO4 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO4) ELSE '' END
        || CASE WHEN p.NUMPR >= 5 AND p.PRAZO5 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO5) ELSE '' END
        || CASE WHEN p.NUMPR >= 6 AND p.PRAZO6 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO6) ELSE '' END
        || CASE WHEN p.NUMPR >= 7 AND p.PRAZO7 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO7) ELSE '' END
        || CASE WHEN p.NUMPR >= 8 AND p.PRAZO8 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO8) ELSE '' END
        || CASE WHEN p.NUMPR >= 9 AND p.PRAZO9 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO9) ELSE '' END
        || CASE WHEN p.NUMPR >= 10 AND p.PRAZO10 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO10) ELSE '' END
        || CASE WHEN p.NUMPR >= 11 AND p.PRAZO11 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO11) ELSE '' END
        || CASE WHEN p.NUMPR >= 12 AND p.PRAZO12 IS NOT NULL THEN ',' || TO_CHAR(p.PRAZO12) ELSE '' END
    END
  || ']'                                                                        AS parcelas_dias,
  CAST(NVL(p.NUMDIAS, NVL(p.PRAZO1, 0)) AS NUMBER(5,0))                         AS prazo_medio_dias,
  CAST(ROUND(NVL(p.PERTXVENDA, 0), 2) AS NUMBER(6,2))                           AS percentual_ajuste,
  NVL(p.CODPLPAG, 0)                                                            AS ordem
FROM PCPLPAG p
JOIN PCCOB cb ON cb.CODCOB = NVL(p.CODCOB, cb.CODCOB);


-- ---------------------------------------------------------------------------------------------------------------------
-- 6. vw_macuxi_produto (PCPRODUT + PCMARCA + PCEMBALAGEM) — Caixa Master (migração 0127)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_produto AS
SELECT
  TO_CHAR(p.CODPROD)                                                            AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(p.DTULTALTER, NVL(p.DTCADASTRO, SYSDATE)) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN p.DTEXCLUSAO IS NULL AND NVL(p.REVENDA, 'S') = 'S' THEN 1 ELSE 0 END AS ativo,
  SUBSTR(TRIM(NVL(p.CODFAB, TO_CHAR(p.CODPROD))), 1, 60)                        AS sku,
  CASE WHEN REGEXP_LIKE(TRIM(TO_CHAR(p.CODAUXILIAR)), '^([0-9]{8}|[0-9]{12,14})$')
       THEN TRIM(TO_CHAR(p.CODAUXILIAR)) END                                    AS ean,
  SUBSTR(TRIM(p.DESCRICAO), 1, 200)                                             AS nome,
  SUBSTR(TRIM(m.MARCA), 1, 80)                                                  AS marca,
  CASE WHEN p.CODMARCA IS NOT NULL THEN TO_CHAR(p.CODMARCA) END                 AS marca_codigo,
  UPPER(SUBSTR(REGEXP_REPLACE(TRIM(NVL(p.UNIDADE, 'UN')), '[^A-Za-z]', ''), 1, 4)) AS unidade,
  CASE WHEN NVL(p.QTUNITCX, 1) > 1 THEN
    CASE WHEN UPPER(TRIM(NVL(p.UNIDADEMASTER, 'CX'))) <> UPPER(TRIM(NVL(p.UNIDADE, 'UN')))
         THEN UPPER(SUBSTR(REGEXP_REPLACE(TRIM(NVL(p.UNIDADEMASTER, 'CX')), '[^A-Za-z]', ''), 1, 4))
         ELSE 'CX' END
  END                                                                           AS caixa_master_unidade,
  CASE WHEN NVL(p.QTUNITCX, 1) > 1 THEN CAST(p.QTUNITCX AS NUMBER(13,4)) END    AS caixa_master_quantidade,
  CASE WHEN NVL(p.QTUNITCX, 1) > 1 AND REGEXP_LIKE(TRIM(TO_CHAR(p.CODAUXILIAR2)), '^([0-9]{8}|[0-9]{12,14})$')
       THEN TRIM(TO_CHAR(p.CODAUXILIAR2)) END                                   AS caixa_master_ean,
  CASE
    WHEN p.CODSUBCATEGORIA IS NOT NULL THEN 'SUB:' || TO_CHAR(p.CODSUBCATEGORIA)
    WHEN p.CODCATEGORIA    IS NOT NULL THEN 'CAT:' || TO_CHAR(p.CODCATEGORIA)
    WHEN p.CODSEC          IS NOT NULL THEN 'SEC:' || TO_CHAR(p.CODSEC)
    WHEN p.CODEPTO         IS NOT NULL THEN 'DEP:' || TO_CHAR(p.CODEPTO)
  END                                                                           AS catalogo_no_external_id
FROM PCPRODUT p
LEFT JOIN PCMARCA m ON m.CODMARCA = p.CODMARCA;


-- ---------------------------------------------------------------------------------------------------------------------
-- 7. vw_macuxi_preco (PCTABPR + PCREGIAO + PCPRODUT + PCEMBALAGEM) — Preço por Unidade (migração 0127)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_preco AS
SELECT
  'REG:' || TO_CHAR(tp.NUMREGIAO) || ':' || TO_CHAR(tp.CODPROD) || ':' ||
    UPPER(SUBSTR(REGEXP_REPLACE(TRIM(NVL(p.UNIDADE, 'UN')), '[^A-Za-z]', ''), 1, 4)) AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(tp.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN NVL(tp.PVENDA, 0) > 0 THEN 1 ELSE 0 END                             AS ativo,
  'REG:' || TO_CHAR(tp.NUMREGIAO)                                               AS tabela_external_id,
  SUBSTR(TRIM(NVL(r.REGIAO, 'Regiao ' || TO_CHAR(tp.NUMREGIAO))), 1, 120)       AS tabela_nome,
  TO_CHAR(NVL(tp.DTINICIOVIG, TRUNC(SYSDATE)), 'YYYY-MM-DD')                    AS vigencia_inicio,
  CASE WHEN tp.DTFIMVIG IS NOT NULL THEN TO_CHAR(tp.DTFIMVIG, 'YYYY-MM-DD') END AS vigencia_fim,
  TO_CHAR(tp.CODPROD)                                                           AS produto_external_id,
  CAST(ROUND(NVL(tp.PVENDA, 0) * 100, 0) AS NUMBER(19,0))                       AS preco_cents,
  UPPER(SUBSTR(REGEXP_REPLACE(TRIM(NVL(p.UNIDADE, 'UN')), '[^A-Za-z]', ''), 1, 4)) AS unidade,
  CASE WHEN r.CODFILIAL IS NOT NULL THEN TRIM(TO_CHAR(r.CODFILIAL)) END         AS filial_external_id
FROM PCTABPR tp
JOIN PCPRODUT p ON p.CODPROD = tp.CODPROD
LEFT JOIN PCREGIAO r ON r.NUMREGIAO = tp.NUMREGIAO
WHERE NVL(tp.PVENDA, 0) > 0
UNION ALL
SELECT
  'EMB:' || TRIM(TO_CHAR(e.CODFILIAL)) || ':' || TO_CHAR(e.CODPROD) || ':' ||
    UPPER(SUBSTR(REGEXP_REPLACE(TRIM(NVL(e.UNIDADE, 'CX')), '[^A-Za-z]', ''), 1, 4)) AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(e.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN e.DTINATIVO IS NULL AND NVL(e.PVENDA, 0) > 0 THEN 1 ELSE 0 END      AS ativo,
  'EMB:' || TRIM(TO_CHAR(e.CODFILIAL))                                          AS tabela_external_id,
  SUBSTR('Embalagem Filial ' || TRIM(TO_CHAR(e.CODFILIAL)), 1, 120)             AS tabela_nome,
  TO_CHAR(TRUNC(SYSDATE), 'YYYY-MM-DD')                                         AS vigencia_inicio,
  CAST(NULL AS VARCHAR2(10))                                                    AS vigencia_fim,
  TO_CHAR(e.CODPROD)                                                            AS produto_external_id,
  CAST(ROUND(NVL(e.PVENDA, 0) * 100, 0) AS NUMBER(19,0))                        AS preco_cents,
  UPPER(SUBSTR(REGEXP_REPLACE(TRIM(NVL(e.UNIDADE, 'CX')), '[^A-Za-z]', ''), 1, 4)) AS unidade,
  TRIM(TO_CHAR(e.CODFILIAL))                                                    AS filial_external_id
FROM PCEMBALAGEM e
WHERE NVL(e.QTUNIT, 1) > 1
  AND NVL(e.PVENDA, 0) > 0;


-- ---------------------------------------------------------------------------------------------------------------------
-- 8. vw_macuxi_estoque (PCEST) — saldo disponível sem FLOAT
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_estoque AS
SELECT
  TRIM(TO_CHAR(e.CODFILIAL)) || ':' || TO_CHAR(e.CODPROD)                       AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(e.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  1                                                                             AS ativo,
  'FILIAL-' || TRIM(TO_CHAR(e.CODFILIAL))                                       AS deposito_external_id,
  SUBSTR('Filial ' || TRIM(TO_CHAR(e.CODFILIAL)), 1, 120)                       AS deposito_nome,
  TO_CHAR(e.CODPROD)                                                            AS produto_external_id,
  CAST(GREATEST(0, NVL(e.QTESTGER, 0) - NVL(e.QTRESERV, 0) - NVL(e.QTBLOQUEADA, 0) - NVL(e.QTINDENIZ, 0)) AS NUMBER(13,4)) AS saldo,
  TRIM(TO_CHAR(e.CODFILIAL))                                                    AS filial_external_id
FROM PCEST e;


-- ---------------------------------------------------------------------------------------------------------------------
-- 9. vw_macuxi_cliente (PCCLIENT + PCPRACA + PCCIDADE) — 3 Endereços + IBGE (0127) + Crédito NCC (0129)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_cliente AS
SELECT
  TO_CHAR(c.CODCLI)                                                             AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(c.DTULTALTER, NVL(c.DTCADASTRO, SYSDATE)) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN c.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  SUBSTR(TRIM(c.CLIENTE), 1, 160)                                               AS razao_social,
  SUBSTR(TRIM(c.FANTASIA), 1, 160)                                              AS nome_fantasia,
  REGEXP_REPLACE(c.CGCENT, '[^0-9]', '')                                        AS documento,
  CASE WHEN c.CODUSUR1 IS NOT NULL THEN TO_CHAR(c.CODUSUR1) END                 AS vendedor_external_id,
  SUBSTR(TRIM(NVL(c.ENDERCOM, c.ENDERENT)), 1, 160)                             AS endereco_principal_logradouro,
  SUBSTR(TRIM(NVL(c.NUMEROCOM, c.NUMEROENT)), 1, 20)                            AS endereco_principal_numero,
  SUBSTR(TRIM(NVL(c.COMPLEMENTOCOM, c.COMPLEMENTOENT)), 1, 80)                  AS endereco_principal_complemento,
  SUBSTR(TRIM(NVL(c.BAIRROCOM, c.BAIRROENT)), 1, 80)                            AS endereco_principal_bairro,
  SUBSTR(TRIM(NVL(c.MUNICCOM, c.MUNICENT)), 1, 80)                              AS endereco_principal_cidade,
  UPPER(TRIM(NVL(c.ESTCOM, c.ESTENT)))                                          AS endereco_principal_uf,
  CASE WHEN cid.CODIBGE IS NOT NULL THEN SUBSTR(LPAD(TO_CHAR(cid.CODIBGE), 7, '0'), 1, 2) END AS endereco_principal_codigo_uf,
  CASE WHEN cid.CODIBGE IS NOT NULL THEN LPAD(TO_CHAR(cid.CODIBGE), 7, '0') END AS endereco_principal_codigo_municipio,
  REGEXP_REPLACE(NVL(c.CEPCOM, c.CEPENT), '[^0-9]', '')                         AS endereco_principal_cep,
  SUBSTR(TRIM(NVL(c.ENDERCOB, c.ENDERENT)), 1, 160)                             AS endereco_cobranca_logradouro,
  SUBSTR(TRIM(NVL(c.NUMEROCOB, c.NUMEROENT)), 1, 20)                            AS endereco_cobranca_numero,
  SUBSTR(TRIM(NVL(c.COMPLEMENTOCOB, c.COMPLEMENTOENT)), 1, 80)                  AS endereco_cobranca_complemento,
  SUBSTR(TRIM(NVL(c.BAIRROCOB, c.BAIRROENT)), 1, 80)                            AS endereco_cobranca_bairro,
  SUBSTR(TRIM(NVL(c.MUNICCOB, c.MUNICENT)), 1, 80)                              AS endereco_cobranca_cidade,
  UPPER(TRIM(NVL(c.ESTCOB, c.ESTENT)))                                          AS endereco_cobranca_uf,
  CASE WHEN cid.CODIBGE IS NOT NULL THEN SUBSTR(LPAD(TO_CHAR(cid.CODIBGE), 7, '0'), 1, 2) END AS endereco_cobranca_codigo_uf,
  CASE WHEN cid.CODIBGE IS NOT NULL THEN LPAD(TO_CHAR(cid.CODIBGE), 7, '0') END AS endereco_cobranca_codigo_municipio,
  REGEXP_REPLACE(NVL(c.CEPCOB, c.CEPENT), '[^0-9]', '')                         AS endereco_cobranca_cep,
  SUBSTR(TRIM(c.ENDERENT), 1, 160)                                              AS endereco_entrega_logradouro,
  SUBSTR(TRIM(c.NUMEROENT), 1, 20)                                              AS endereco_entrega_numero,
  SUBSTR(TRIM(c.COMPLEMENTOENT), 1, 80)                                         AS endereco_entrega_complemento,
  SUBSTR(TRIM(c.BAIRROENT), 1, 80)                                              AS endereco_entrega_bairro,
  SUBSTR(TRIM(c.MUNICENT), 1, 80)                                               AS endereco_entrega_cidade,
  UPPER(TRIM(c.ESTENT))                                                         AS endereco_entrega_uf,
  CASE WHEN cid.CODIBGE IS NOT NULL THEN SUBSTR(LPAD(TO_CHAR(cid.CODIBGE), 7, '0'), 1, 2) END AS endereco_entrega_codigo_uf,
  CASE WHEN cid.CODIBGE IS NOT NULL THEN LPAD(TO_CHAR(cid.CODIBGE), 7, '0') END AS endereco_entrega_codigo_municipio,
  REGEXP_REPLACE(c.CEPENT, '[^0-9]', '')                                        AS endereco_entrega_cep,
  SUBSTR(TRIM(c.TELENT), 1, 30)                                                 AS telefone,
  SUBSTR(TRIM(c.EMAIL), 1, 160)                                                 AS email,
  CAST(ROUND(GREATEST(0, NVL(c.LIMCRED, 0)) * 100, 0) AS NUMBER(19,0))          AS limite_credito_cents,
  CAST(ROUND(GREATEST(0, NVL(c.VLCREDITO, 0)) * 100, 0) AS NUMBER(19,0))        AS credito_devolucao_cents,
  SUBSTR(TRIM(c.IEENT), 1, 20)                                                  AS inscricao_estadual,
  SUBSTR(TRIM(c.OBS), 1, 1000)                                                  AS observacao,
  CASE WHEN NVL(c.BLOQUEIO, 'N') = 'S' THEN 1 ELSE 0 END                        AS bloqueado,
  CASE WHEN pr.NUMREGIAO IS NOT NULL THEN 'REG:' || TO_CHAR(pr.NUMREGIAO) END   AS tabela_preco_external_id,
  CASE WHEN c.CODFILIALNF IS NOT NULL THEN TRIM(TO_CHAR(c.CODFILIALNF)) END     AS filial_external_id
FROM PCCLIENT c
LEFT JOIN PCPRACA pr   ON pr.CODPRACA = c.CODPRACA
LEFT JOIN PCCIDADE cid ON cid.CODCIDADE = c.CODCIDADE;


-- ---------------------------------------------------------------------------------------------------------------------
-- 10. vw_macuxi_titulo (PCPREST) — títulos a receber em centavos inteiros
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_titulo AS
SELECT
  TO_CHAR(t.NUMTRANSVENDA) || ':' || TO_CHAR(t.DUPLIC) || ':' || TRIM(TO_CHAR(t.PREST)) AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(t.DTULTALTER, NVL(t.DTPAG, t.DTEMISSAO)) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN NVL(t.STATUS, 'A') = 'C' THEN 0 ELSE 1 END                          AS ativo,
  TO_CHAR(t.CODCLI)                                                             AS cliente_external_id,
  SUBSTR(TO_CHAR(t.DUPLIC), 1, 40)                                              AS numero,
  CASE WHEN REGEXP_LIKE(TRIM(TO_CHAR(t.PREST)), '^[0-9]+$') AND TO_NUMBER(TRIM(TO_CHAR(t.PREST))) > 0
       THEN TO_NUMBER(TRIM(TO_CHAR(t.PREST))) END                               AS parcela,
  CASE WHEN t.DTEMISSAO IS NOT NULL THEN TO_CHAR(t.DTEMISSAO, 'YYYY-MM-DD') END AS emissao,
  TO_CHAR(t.DTVENC, 'YYYY-MM-DD')                                               AS vencimento,
  CAST(ROUND(GREATEST(0, NVL(t.VALOR, 0)) * 100, 0) AS NUMBER(19,0))            AS valor_cents,
  CAST(ROUND(GREATEST(0, NVL(t.VALOR, 0) - NVL(t.VPAGO, 0)) * 100, 0) AS NUMBER(19,0)) AS saldo_cents,
  CASE
    WHEN NVL(t.STATUS, 'A') = 'C' THEN 'cancelado'
    WHEN t.DTPAG IS NOT NULL OR GREATEST(0, NVL(t.VALOR, 0) - NVL(t.VPAGO, 0)) = 0 THEN 'baixado'
    ELSE 'aberto'
  END                                                                           AS situacao,
  CASE WHEN t.DTPAG IS NOT NULL
       THEN CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(t.DTPAG AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) END AS baixado_em,
  SUBSTR(TO_CHAR(t.DUPLIC), 1, 40)                                              AS nf_numero,
  CAST(NULL AS VARCHAR2(10))                                                    AS nf_serie,
  SUBSTR(TRIM(t.CODCOB), 1, 120)                                                AS forma_pagamento
FROM PCPREST t;


-- ---------------------------------------------------------------------------------------------------------------------
-- 11. vw_macuxi_nota (PCNFSAID faturamento + PCNFENT devolução)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_nota AS
SELECT
  'SAI:' || TO_CHAR(n.NUMTRANSVENDA)                                            AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(n.DTULTALTER, NVL(n.DTCANCEL, n.DTSAIDA)) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN n.DTCANCEL IS NULL THEN 1 ELSE 0 END                                AS ativo,
  TO_CHAR(n.CODCLI)                                                             AS cliente_external_id,
  CASE WHEN n.CODUSUR IS NOT NULL THEN TO_CHAR(n.CODUSUR) END                   AS vendedor_external_id,
  'faturamento'                                                                 AS tipo,
  SUBSTR(TO_CHAR(n.NUMNOTA), 1, 40)                                             AS numero,
  SUBSTR(TRIM(n.SERIE), 1, 10)                                                  AS serie,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(n.DTSAIDA AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS emitida_em,
  CAST(ROUND(NVL(n.VLTOTAL, 0) * 100, 0) AS NUMBER(19,0))                       AS total_cents,
  CAST(NVL(n.NUMITENS, 0) AS NUMBER(10,0))                                      AS quantidade_itens,
  CASE WHEN n.DTCANCEL IS NOT NULL THEN 1 ELSE 0 END                            AS cancelada,
  SUBSTR(TRIM(n.CODCOB), 1, 120)                                                AS forma_pagamento,
  CAST(NULL AS VARCHAR2(40))                                                    AS nf_origem_numero,
  CAST(NULL AS VARCHAR2(10))                                                    AS nf_origem_serie
FROM PCNFSAID n
UNION ALL
SELECT
  'ENT:' || TO_CHAR(d.NUMTRANSENT)                                              AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(d.DTULTALTER, d.DTENT) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN d.DTCANCEL IS NULL THEN 1 ELSE 0 END                                AS ativo,
  TO_CHAR(d.CODCLI)                                                             AS cliente_external_id,
  CASE WHEN d.CODUSUR IS NOT NULL THEN TO_CHAR(d.CODUSUR) END                   AS vendedor_external_id,
  'devolucao'                                                                   AS tipo,
  SUBSTR(TO_CHAR(d.NUMNOTA), 1, 40)                                             AS numero,
  SUBSTR(TRIM(d.SERIE), 1, 10)                                                  AS serie,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(d.DTENT AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS emitida_em,
  CAST(ROUND(NVL(d.VLTOTAL, 0) * 100, 0) AS NUMBER(19,0))                       AS total_cents,
  CAST(NVL(d.NUMITENS, 0) AS NUMBER(10,0))                                      AS quantidade_itens,
  CASE WHEN d.DTCANCEL IS NOT NULL THEN 1 ELSE 0 END                            AS cancelada,
  CAST(NULL AS VARCHAR2(120))                                                   AS forma_pagamento,
  SUBSTR(TO_CHAR(d.NUMNOTADEVOL), 1, 40)                                        AS nf_origem_numero,
  SUBSTR(TRIM(d.SERIEDEVOL), 1, 10)                                             AS nf_origem_serie
FROM PCNFENT d
WHERE d.CODCLI IS NOT NULL;


-- ---------------------------------------------------------------------------------------------------------------------
-- 12. vw_macuxi_transportadora (PCFORNEC)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_macuxi_transportadora AS
SELECT
  TO_CHAR(f.CODFORNEC)                                                          AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(f.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN f.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  SUBSTR(TRIM(f.FORNECEDOR), 1, 120)                                            AS nome,
  CASE WHEN LENGTH(REGEXP_REPLACE(f.CGC, '[^0-9]', '')) = 14
       THEN REGEXP_REPLACE(f.CGC, '[^0-9]', '') END                             AS documento,
  SUBSTR(TRIM(f.IE), 1, 20)                                                     AS inscricao_estadual,
  SUBSTR(TRIM(f.TELFAB), 1, 30)                                                 AS telefone
FROM PCFORNEC f
WHERE NVL(f.REVENDA, 'N') = 'T' OR NVL(f.TIPOFORNEC, 'N') = 'T';


-- ---------------------------------------------------------------------------------------------------------------------
-- Concessão somente leitura para o usuário do Conector Macuxi (MACUXI_RO)
-- ---------------------------------------------------------------------------------------------------------------------
-- GRANT SELECT ON vw_macuxi_filial          TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_vendedor        TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_catalogo_no     TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_forma_pagamento TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_prazo_pagamento TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_produto         TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_preco           TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_estoque         TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_cliente         TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_titulo          TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_nota            TO MACUXI_RO;
-- GRANT SELECT ON vw_macuxi_transportadora  TO MACUXI_RO;
