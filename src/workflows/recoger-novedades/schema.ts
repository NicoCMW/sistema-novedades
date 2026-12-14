import { z } from 'zod';

export const inputSchema = z.strictObject({
  eventId: z.string().min(1),
  /** El día del lote (AAAA-MM-DD). */
  dia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Solo entran las novedades publicadas en estas últimas horas. */
  horasAtras: z.number().int().positive().default(48),
});

export const outputSchema = z.object({
  fuentes: z.number().int(),
  nuevas: z.number().int(),
  fallidas: z.array(z.object({ fuente: z.string(), motivo: z.string() })),
});
