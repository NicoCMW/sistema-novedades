import { timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { z } from 'zod';
import type { WorkflowDefinition } from '../runtime/workflow.ts';
import { diaLocal } from '../runtime/tiempo.ts';
import { idDe } from '../modules/novedades/index.ts';
import guardarEnlace from '../workflows/guardar-enlace/workflow.ts';

/**
 * Los webhooks: lo que el sistema hace en cuanto otra aplicación le avisa (el timbre).
 * Cada uno tiene su dirección (POST /webhooks/<ruta>), comprueba que el aviso es de verdad y lanza su workflow.
 * Un webhook de Stripe, por ejemplo, comprobaría la firma de Stripe en `verificar`.
 */
export type Webhook = {
  ruta: string;
  workflow: WorkflowDefinition;
  verificar(peticion: { cabeceras: IncomingHttpHeaders; cuerpo: string }, env: NodeJS.ProcessEnv): boolean;
  input(cuerpo: unknown, contexto: { recibido: Date; zona: string }): unknown;
};

/** Comprueba la cabecera `Authorization: Bearer <WEBHOOK_SECRETO>`. */
export function conSecreto({ cabeceras }: { cabeceras: IncomingHttpHeaders }, env: NodeJS.ProcessEnv): boolean {
  const esperado = env.WEBHOOK_SECRETO?.trim();
  const recibido = cabeceras.authorization?.replace(/^Bearer\s+/i, '') ?? '';
  if (!esperado) return false;
  const a = Buffer.from(esperado);
  const b = Buffer.from(recibido);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const webhooks: readonly Webhook[] = [
  {
    ruta: 'guardar-enlace',
    workflow: guardarEnlace,
    verificar: conSecreto,
    input(cuerpo, { recibido, zona }) {
      const { url } = z.object({ url: z.url() }).parse(cuerpo);
      return { eventId: `guardar-enlace:${idDe(url)}`, dia: diaLocal(recibido, zona), url };
    },
  },
];
