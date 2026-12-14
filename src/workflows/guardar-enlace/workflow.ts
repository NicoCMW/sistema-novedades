import { z } from 'zod';
import { defineWorkflow } from '../../runtime/workflow.ts';
import { guardarNuevas } from '../../modules/novedades/index.ts';
import filtrarNovedades from '../filtrar-novedades/workflow.ts';
import { inputSchema, outputSchema } from './schema.ts';

/** Lo que llega por el webhook guardar-enlace: un enlace que te mandas tú (desde el móvil, por ejemplo) y que pasa por el mismo filtro. */
export default defineWorkflow({
  name: 'guardar-enlace', version: 1, input: inputSchema, output: outputSchema,
  eventId: input => input.eventId,
  async run({ input, step, external, enqueue, datos, lector }) {
    const titulo = await external('leer-titulo', z.string(), () => lector.titulo(input.url));
    const nuevas = await step('guardar', z.array(z.string()), () => guardarNuevas(datos, [{
      fuente: 'Enlace guardado', dia: input.dia, leidas: [{ titulo, url: input.url, publicada: null, resumen: '' }],
    }]));
    if (nuevas.length) enqueue({ workflow: filtrarNovedades.name, input: { eventId: `filtrar-novedades:${input.eventId}`, dia: input.dia, avisar: false } });
    return { titulo, nueva: nuevas.length > 0 };
  },
});
