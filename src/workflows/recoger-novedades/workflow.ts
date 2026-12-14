import { z } from 'zod';
import { defineWorkflow } from '../../runtime/workflow.ts';
import { mensaje } from '../../runtime/engine.ts';
import { fuenteSchema, leidoSchema, type Leido } from '../../modules/novedades/contracts.ts';
import { guardarNuevas, leerFuentes } from '../../modules/novedades/index.ts';
import filtrarNovedades from '../filtrar-novedades/workflow.ts';
import { inputSchema, outputSchema } from './schema.ts';

/** La rutina de cada mañana: lee tus fuentes, guarda lo nuevo y se lo pasa al filtro. */
export default defineWorkflow({
  name: 'recoger-novedades', version: 1, input: inputSchema, output: outputSchema,
  eventId: input => input.eventId,
  async run({ input, step, external, enqueue, raiz, datos, lector }) {
    const fuentes = await step('leer-fuentes', z.array(fuenteSchema), () => leerFuentes(raiz));
    const desde = Date.now() - input.horasAtras * 3_600_000;
    const lote: { fuente: string; dia: string; leidas: Leido[] }[] = [];
    const fallidas: { fuente: string; motivo: string }[] = [];

    for (const fuente of fuentes) {
      try {
        const leidas = await external(`leer:${fuente.nombre}`, z.array(leidoSchema), () => lector.leer(fuente));
        lote.push({ fuente: fuente.nombre, dia: input.dia, leidas: leidas.filter(leida => !leida.publicada || Date.parse(leida.publicada) >= desde) });
      } catch (error) {
        // Una fuente caída no para las demás: se apunta y se sigue.
        fallidas.push({ fuente: fuente.nombre, motivo: mensaje(error) });
      }
    }

    const nuevas = await step('guardar-nuevas', z.array(z.string()), () => guardarNuevas(datos, lote));
    enqueue({ workflow: filtrarNovedades.name, input: { eventId: `filtrar-novedades:${input.eventId}`, dia: input.dia, avisar: true } });
    return { fuentes: fuentes.length, nuevas: nuevas.length, fallidas };
  },
});
