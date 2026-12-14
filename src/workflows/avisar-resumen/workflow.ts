import { z } from 'zod';
import { defineWorkflow } from '../../runtime/workflow.ts';
import { escribirResumen } from '../../modules/novedades/index.ts';
import { inputSchema, outputSchema } from './schema.ts';

/** Escribe el resumen del día y te avisa al móvil con lo que ha pasado el filtro. */
export default defineWorkflow({
  name: 'avisar-resumen', version: 1, input: inputSchema, output: outputSchema,
  eventId: input => input.eventId,
  async run({ input, step, external, datos, aviso }) {
    const resumen = await step('escribir-resumen', z.object({ ruta: z.string(), titulos: z.array(z.string()) }), async () => {
      const { ruta, pasan } = await escribirResumen(datos, input.dia);
      return { ruta, titulos: pasan.map(novedad => `• ${novedad.titulo} (${novedad.fuente})`) };
    });
    if (!aviso) return { pasan: resumen.titulos.length, resumen: resumen.ruta, aviso: 'sin-configurar' as const };

    await external('avisar-movil', z.boolean(), async () => {
      await aviso.enviar({
        titulo: resumen.titulos.length === 1 ? '1 novedad para ti' : `${resumen.titulos.length} novedades para ti`,
        texto: resumen.titulos.length ? resumen.titulos.slice(0, 10).join('\n') : 'Hoy no ha pasado nada tu filtro.',
      });
      return true;
    });
    return { pasan: resumen.titulos.length, resumen: resumen.ruta, aviso: 'enviado' as const };
  },
});
