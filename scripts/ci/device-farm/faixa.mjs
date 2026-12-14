import { lotes } from './plano.mjs';
import { pacoteAppium, especificacaoLote } from './pacote.mjs';

export function faixa(e, parametros) {
  const inicio = Number(/^([1-9]\d?)-22$/.exec(e.LOTE)?.[1]);
  if (!inicio || inicio > 21 || e.AMBOS !== 'true' || e.APARELHOS !== '2'
      || lotes('campo').length !== 21 || lotes('gestao').length !== 22)
    throw Error('Faixa inválida. Use os dois aplicativos, dois aparelhos e o fim do plano em 22.');
  const planos = operacao => lotes(operacao.slice(7)).slice(inicio - 1).map((_, i) =>
    parametros({ ...e, OPERACAO: operacao, AMBOS: 'false', LOTE: String(inicio + i) }));
  return { rodadas: planos(e.OPERACAO), paralelas: planos(e.OPERACAO === 'testar-campo' ? 'testar-gestao' : 'testar-campo') };
}

// A margem normal fica livre mesmo se todos os aparelhos consumirem o teto.
// Só descontamos rodadas efetivamente concluídas, nunca as que estão em fila.
export function conferirFaixa(plano, farm, projeto, validarArn, validarFranquia, proprios = new Map()) {
  const nomes = new Set([...plano.rodadas, ...plano.paralelas].map(p => p.teste));
  const { runs, nextToken } = farm('list-runs', '--arn', projeto);
  if (nextToken || !Array.isArray(runs)) throw Error('Histórico de execuções incompleto.');
  const vistos = new Map(), arns = new Set();
  let restantes = nomes.size;
  for (const r of runs) {
    if (!nomes.has(r.name)) {
      if (r.status !== 'COMPLETED') throw Error('Execução alheia à faixa em andamento.');
      continue;
    }
    validarArn(r.arn);
    const proprio = proprios.get(r.name) === r.arn;
    const limite = r.deviceSelectionResult?.maxDevices;
    if (vistos.has(r.name) || arns.has(r.arn) || ((!proprio || r.type != null) && r.type !== 'APPIUM_NODE')
        || !['PENDING', 'PENDING_CONCURRENCY', 'PENDING_DEVICE', 'PROCESSING', 'SCHEDULING', 'PREPARING', 'RUNNING', 'COMPLETED'].includes(r.status)
        || (limite != null && limite !== 2) || (!proprio && (limite ?? r.totalJobs) !== 2)
        || (r.totalJobs != null && (!Number.isInteger(r.totalJobs) || r.totalJobs < 0 || r.totalJobs > 2))
        || (r.jobTimeoutMinutes != null && r.jobTimeoutMinutes !== 5))
      throw Error('Execução duplicada ou divergente da faixa.');
    vistos.set(r.name, r.arn);
    arns.add(r.arn);
    if (r.status === 'COMPLETED') restantes--;
  }
  validarFranquia(farm('get-account-settings').accountSettings, 60 + restantes * 2 * 5);
  return vistos;
}

export async function executarFaixa(plano, pendentes, temporario, appArn, enviar, conferir, pausa, agendar, resumo) {
  const [zip] = pacoteAppium(temporario, plano.variante, true, plano);
  const testPackageArn = await enviar(zip);
  const uploads = new Set([appArn, testPackageArn]);
  if (uploads.size !== 2) throw Error('Identificadores de envio repetidos.');
  const agendados = new Map();
  for (let i = 0; i < pendentes.length; i += 3) {
    const bloco = pendentes.slice(i, i + 3);
    const specs = await Promise.all(bloco.map(p => enviar(especificacaoLote(temporario, p.lote))));
    for (const [j, p] of bloco.entries()) {
      const testSpecArn = specs[j];
      if (uploads.has(testSpecArn)) throw Error('Identificadores de envio repetidos.');
      uploads.add(testSpecArn);
      // Só repetir a leitura, nunca o ScheduleRun. ListRuns pode demorar para refletir o novo ARN.
      let vistos;
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        if (tentativa) await pausa(1500);
        vistos = conferir(agendados);
        if ([...agendados].every(([nome, arn]) => vistos.get(nome) === arn)) break;
        if (tentativa === 2) throw Error('Histórico incerto após agendamento. Não repetir.');
      }
      if (vistos.has(p.teste)) {
        resumo(p.teste + ' — Já agendado: ' + vistos.get(p.teste));
        continue;
      }
      resumo(p.teste + ' — solicitando. Sem ARN confirmado, conferir antes de qualquer novo disparo.');
      const arn = agendar(p, { type: 'APPIUM_NODE', testPackageArn, testSpecArn });
      if ([...vistos.values()].includes(arn)) throw Error('Identificador de execução repetido.');
      agendados.set(p.teste, arn);
    }
  }
}

// Fora da faixa, permanece o limite original. Só uma rodada reconhecida do outro app pode coexistir.
export function podeCompartilhar(nome, ativo) {
  const outra = nome.startsWith('Campo-') ? 'Gestao' : 'Campo';
  const variante = /^(Campo|Gestao)-Homolog-v[0-9]+\.[0-9]+\.[0-9]+-(?:build-[1-9][0-9]*(?:-appium-v[0-9]+)?|isolado-[a-f0-9]{40}(?:-l[1-9][0-9]?)?)(?:-2x)?$/.exec(ativo.name ?? '')?.[1];
  const limite = ativo.deviceSelectionResult?.maxDevices ?? ativo.totalJobs;
  return variante === outra && [1, 2].includes(limite) && (ativo.totalJobs ?? 0) <= limite;
}
