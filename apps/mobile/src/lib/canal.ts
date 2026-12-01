/** Canal e pacote do build em execução (T-0221; `extra.canal` e `android.package` de app.config.ts). */
import Constants from 'expo-constants';

import { canalDaConfig, pacoteDoApp, type CanalBuild } from './canal-loja';
import { varianteAtual } from './variante';

export function canalAtual(): CanalBuild {
  return canalDaConfig(Constants.expoConfig?.extra);
}

export function pacoteAtual(): string {
  return pacoteDoApp(Constants.expoConfig?.android?.package, varianteAtual());
}
