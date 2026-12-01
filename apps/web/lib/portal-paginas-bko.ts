/**
 * Registro de páginas do BKO para o portal (T-0214): carregado sob demanda só para o admin do cliente (`ClienteVaiAoBko`), para
 * o portal do time Macuxi não levar as páginas dos módulos.
 */
import { MODULOS_WEB } from './modulos';
import { paginaNoRegistro } from './portal-plataforma';

export const paginaDoBkoExiste = paginaNoRegistro(MODULOS_WEB);
