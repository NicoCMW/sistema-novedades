import { z } from 'zod';
import { defineWorkflow } from '../../runtime/workflow.ts';
import { novedadSchema, veredictoSchema } from '../../modules/novedades/contracts.ts';
import { guardarVeredictos, leerCriterios, todas } from '../../modules/novedades/index.ts';
import avisarResumen from '../avisar-resumen/workflow.ts';
import { inputSchema, outputSchema } from './schema.ts';

const POR_LOTE = 20;

/**
 * Claude lee tus criterios y decide, novedad por novedad, cuál te importa. Trabaja sin ti.
 * Filtra todo lo que esté pendiente: si un día falla, lo de ese día se filtra en la siguiente vuelta.
 */
export default defineWorkflow({
  name: 'filtrar-novedades', version: 1, input: inputSchema, output: outputSchema,
  eventId: input => input.eventId,
  async run({ input, step, external, enqueue, raiz, datos, ia }) {
    const criterios = await step('leer-criterios', z.string(), () => leerCriterios(raiz));
    const pendientes = await step('preparar', z.array(novedadSchema), async () => (await todas(datos)).filter(novedad => !novedad.veredicto));

    let pasan = 0;
    for (let inicio = 0; inicio < pendientes.length; inicio += POR_LOTE) {
      const numero = inicio / POR_LOTE + 1;
      const lote = pendientes.slice(inicio, inicio + POR_LOTE).map(({ id, titulo, fuente, resumen }) => ({ id, titulo, fuente, resumen }));
      const veredictos = await external(`claude:lote-${numero}`, z.array(veredictoSchema), () => ia.filtrar({ criterios, novedades: lote }));
      await step(`guardar:lote-${numero}`, z.number(), () => guardarVeredictos(datos, veredictos, input.dia));
      pasan += veredictos.filter(veredicto => veredicto.pasa).length;
    }

    if (input.avisar) enqueue({ workflow: avisarResumen.name, input: { eventId: `avisar-resumen:${input.eventId}`, dia: input.dia } });
    return { revisadas: pendientes.length, pasan };
  },
});
