/** RN-CORE-82: o único erro 401 de fim de sessão (BKO e portal); o código e a mensagem saem do estado que o domain decidiu. */
import { MENSAGEM_SESSAO_INATIVA, MENSAGEM_SESSAO_TETO } from '@macuxi/platform-sdk';
import { CODIGOS_AUTH } from '../contracts/auth';
import type { EstadoDaSessaoWeb } from '../domain';
import { erroHttp } from './erros';

export type FimDaSessao = Exclude<EstadoDaSessaoWeb, 'viva'>;

export function erroDeFimDeSessao(fim: FimDaSessao) {
  return fim === 'teto' ? erroHttp(401, CODIGOS_AUTH.sessaoTeto, MENSAGEM_SESSAO_TETO) : erroHttp(401, CODIGOS_AUTH.sessaoInativa, MENSAGEM_SESSAO_INATIVA);
}
