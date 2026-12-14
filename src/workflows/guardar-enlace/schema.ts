import { z } from 'zod';

export const inputSchema = z.strictObject({ eventId: z.string().min(1), dia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), url: z.url() });
export const outputSchema = z.object({ titulo: z.string(), nueva: z.boolean() });
