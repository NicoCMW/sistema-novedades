import { z } from 'zod';
import type { WorkflowDefinition } from '../runtime/workflow.ts';
import { diaLocal, zonaValida } from '../runtime/tiempo.ts';
import recogerNovedades from '../workflows/recoger-novedades/workflow.ts';

/**
 * Las rutinas: lo que el sistema hace solo a una hora fija (el buzón que se mira cada mañana).
 * Cada una dice qué workflow lanza, cuándo (formato cron) y con qué datos.
 */
export type Schedule = {
  nombre: string;
  workflow: WorkflowDefinition;
  configurar(env: NodeJS.ProcessEnv): { cron: string; zona: string; input(ahora: Date): unknown };
};

const ajustesNovedades = z.object({
  HORA_NOVEDADES: z.string().trim().regex(/^([01]?\d|2[0-3])(:[0-5]\d)?$/, 'Pon la hora como 8 o como 7:30').default('8'),
  ZONA_HORARIA: z.string().refine(zonaValida, 'Zona horaria desconocida').default('Europe/Madrid'),
});

export const schedules: readonly Schedule[] = [
  {
    nombre: 'novedades-cada-manana',
    workflow: recogerNovedades,
    configurar(env) {
      const { HORA_NOVEDADES, ZONA_HORARIA } = ajustesNovedades.parse(env);
      const [hora, minuto = '0'] = HORA_NOVEDADES.split(':');
      return {
        cron: `${Number(minuto)} ${Number(hora)} * * *`,
        zona: ZONA_HORARIA,
        input: ahora => {
          const dia = diaLocal(ahora, ZONA_HORARIA);
          return { eventId: `recoger-novedades:${dia}`, dia };
        },
      };
    },
  },
];
