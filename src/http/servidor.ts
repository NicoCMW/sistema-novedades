import { createServer, type Server } from 'node:http';
import type { Motor } from '../runtime/engine.ts';
import { mensaje } from '../runtime/engine.ts';
import { webhooks } from '../webhooks/registry.ts';

/** La puerta del sistema: GET /salud para saber si está vivo y POST /webhooks/<ruta> para los timbres. */
export function crearServidorHttp(motor: Motor, opciones: { env: NodeJS.ProcessEnv; zona: string; log?: (linea: string) => void }): Server {
  const log = opciones.log ?? (linea => console.log(linea));
  return createServer(async (peticion, respuesta) => {
    const responder = (estado: number, cuerpo: unknown) => {
      respuesta.writeHead(estado, { 'content-type': 'application/json; charset=utf-8' });
      respuesta.end(JSON.stringify(cuerpo));
    };
    const ruta = new URL(peticion.url ?? '/', 'http://sistema').pathname;
    if (peticion.method === 'GET' && ruta === '/salud') return responder(200, { ok: true });

    const webhook = peticion.method === 'POST' && webhooks.find(candidato => ruta === `/webhooks/${candidato.ruta}`);
    if (!webhook) return responder(404, { error: 'No existe' });

    let cuerpo = '';
    for await (const trozo of peticion) {
      cuerpo += trozo;
      if (cuerpo.length > 100_000) return responder(413, { error: 'Demasiado grande' });
    }
    if (!webhook.verificar({ cabeceras: peticion.headers, cuerpo }, opciones.env)) return responder(401, { error: 'No autorizado' });
    try {
      const input = webhook.input(cuerpo ? JSON.parse(cuerpo) : {}, { recibido: new Date(), zona: opciones.zona });
      motor.encolar({ workflow: webhook.workflow.name, input });
      log(`🔔 webhook ${webhook.ruta}`);
      return responder(202, { recibido: true });
    } catch (error) {
      return responder(400, { error: mensaje(error) });
    }
  });
}
