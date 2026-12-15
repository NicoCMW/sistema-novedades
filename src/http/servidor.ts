import { createServer, type Server } from 'node:http';
import type { Motor } from '../runtime/engine.ts';
import { mensaje } from '../runtime/engine.ts';
import type { Sistema } from '../runtime/workflow.ts';
import { webhooks } from '../webhooks/registry.ts';
import { crearAlmacenOAuth } from '../modules/mcp-oauth/index.ts';
import { atenderOAuth, configMcp } from './oauth.ts';
import { atenderMcp } from './mcp.ts';
import { atenderPanel, configPanel } from './panel.ts';

/**
 * La puerta del sistema:
 * - GET /salud: para saber si está vivo.
 * - POST /webhooks/<ruta>: los timbres.
 * - /mcp y /oauth/...: para hablar con el sistema desde Claude (si MCP_URL_PUBLICA y MCP_CLAVE están puestas).
 * - /novedades, /fuentes y /criterios: el panel para verlo en el navegador, con la misma clave (si MCP_CLAVE está puesta).
 */
export function crearServidorHttp(motor: Motor, sistema: Sistema, opciones: { env: NodeJS.ProcessEnv; log?: (linea: string) => void }): Server {
  const log = opciones.log ?? (linea => console.log(linea));
  const config = configMcp(opciones.env);
  const panel = configPanel(opciones.env);
  const almacen = crearAlmacenOAuth(sistema.datos);
  return createServer(async (peticion, respuesta) => {
    const responder = (estado: number, cuerpo: unknown) => {
      respuesta.writeHead(estado, { 'content-type': 'application/json; charset=utf-8' });
      respuesta.end(JSON.stringify(cuerpo));
    };
    const ruta = new URL(peticion.url ?? '/', 'http://sistema').pathname;
    if (peticion.method === 'GET' && ruta === '/salud') return responder(200, { ok: true, mcp: config !== null });
    try {
      if (panel && await atenderPanel(peticion, respuesta, sistema, panel)) return;
      if (config && (await atenderOAuth(peticion, respuesta, almacen, config) || await atenderMcp(peticion, respuesta, { sistema, motor, almacen, config }))) return;
    } catch (error) {
      if (!respuesta.headersSent) return responder(400, { error: mensaje(error) });
      return;
    }

    const webhook = peticion.method === 'POST' && webhooks.find(candidato => ruta === `/webhooks/${candidato.ruta}`);
    if (!webhook) return responder(404, { error: 'No existe' });

    let cuerpo = '';
    for await (const trozo of peticion) {
      cuerpo += trozo;
      if (cuerpo.length > 100_000) return responder(413, { error: 'Demasiado grande' });
    }
    if (!webhook.verificar({ cabeceras: peticion.headers, cuerpo }, opciones.env)) return responder(401, { error: 'No autorizado' });
    try {
      const input = webhook.input(cuerpo ? JSON.parse(cuerpo) : {}, { recibido: new Date(), zona: sistema.zona });
      motor.encolar({ workflow: webhook.workflow.name, input });
      log(`🔔 webhook ${webhook.ruta}`);
      return responder(202, { recibido: true });
    } catch (error) {
      return responder(400, { error: mensaje(error) });
    }
  });
}
