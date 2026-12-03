import { describe, expect, it } from 'vitest';
import { escopoDaEmpresa } from './escopo-empresa';

const empresa1 = 'ba671944-8576-447d-a78a-ba904e629339';
const empresa2 = '52756db6-978d-465d-9a3c-d34c4a2cfb0a';
const id = 'f1f72096-7594-4fe4-94c4-ece5494d0131';
function token(tid: string, sub: string, iat = 1) {
  return 'teste.' + btoa(JSON.stringify({ tid, sub, iat })).replace(/=+$/, '') + '.teste';
}
describe('escopo local de dados da Integração da empresa', () => {
  it('preserva o formulário quando o token gira e aceita o usuário legado sem tenant_id', () => {
    const escopo = escopoDaEmpresa({ id, tenant_id: empresa1 }, token(empresa1, id, 1));
    expect(escopo).toBe('bko:' + empresa1 + ':' + id);
    expect(escopoDaEmpresa({ id }, token(empresa1, id, 2))).toBe(escopo);
  });
  it('separa empresas e impede reutilização dos dados de outra sessão', () => {
    expect(escopoDaEmpresa({ id }, token(empresa1, id))).not.toBe(escopoDaEmpresa({ id }, token(empresa2, id)));
    expect(escopoDaEmpresa({ id, tenant_id: empresa2 }, token(empresa1, id))).toBeNull();
    expect(escopoDaEmpresa({ id }, token(empresa1, empresa2))).toBeNull();
    expect(escopoDaEmpresa({ id }, 'invalido')).toBeNull();
    expect(escopoDaEmpresa(null, token(empresa1, id))).toBeNull();
  });
});
