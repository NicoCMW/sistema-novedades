import { z } from 'zod';

export const fuenteSchema = z.object({ nombre: z.string().min(1), url: z.url() });
export type Fuente = z.infer<typeof fuenteSchema>;

/** Lo que trae una fuente, antes de guardarlo. */
export const leidoSchema = z.object({
  titulo: z.string(),
  url: z.url(),
  publicada: z.iso.datetime({ offset: true }).nullable(),
  resumen: z.string(),
});
export type Leido = z.infer<typeof leidoSchema>;

export const veredictoSchema = z.object({ id: z.string(), pasa: z.boolean(), motivo: z.string() });
export type Veredicto = z.infer<typeof veredictoSchema>;

export const novedadSchema = leidoSchema.extend({
  id: z.string(),
  fuente: z.string(),
  /** El día del lote en que entró (AAAA-MM-DD). */
  dia: z.string(),
  recogida: z.iso.datetime({ offset: true }),
  veredicto: veredictoSchema.omit({ id: true }).extend({ filtrada: z.iso.datetime({ offset: true }) }).nullable(),
});
export type Novedad = z.infer<typeof novedadSchema>;
