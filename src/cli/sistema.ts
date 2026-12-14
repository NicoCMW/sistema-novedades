import { resolve } from 'node:path';
import { crearMotor, type Motor } from '../runtime/engine.ts';
import type { Sistema } from '../runtime/workflow.ts';
import { zonaValida } from '../runtime/tiempo.ts';
import { workflows } from '../workflows/registry.ts';
import { crearLector } from '../integrations/fuentes/index.ts';
import { crearFiltroClaude } from '../integrations/claude/index.ts';
import { crearAvisoNtfy } from '../integrations/aviso/ntfy.ts';

/** Monta el sistema con los ajustes de .env. Lo usan el servidor y los comandos. */
export function crearSistema(env: NodeJS.ProcessEnv): { sistema: Sistema; motor: Motor } {
  const raiz = resolve(import.meta.dirname, '..', '..');
  const zona = env.ZONA_HORARIA?.trim() || 'Europe/Madrid';
  if (!zonaValida(zona)) throw new Error(`ZONA_HORARIA no es válida: ${zona}`);
  const tema = env.NTFY_TEMA?.trim();
  const sistema: Sistema = {
    raiz,
    datos: resolve(raiz, 'datos'),
    zona,
    lector: crearLector(),
    ia: crearFiltroClaude({ modelo: env.MODELO_FILTRO?.trim() || 'haiku' }),
    aviso: tema ? crearAvisoNtfy({ servidor: env.NTFY_SERVIDOR?.trim() || 'https://ntfy.sh', tema }) : null,
  };
  const motor = crearMotor({
    workflows,
    sistema,
    alFallar: ejecucion => sistema.aviso?.enviar({
      titulo: `No he podido terminar ${ejecucion.workflow}`,
      texto: `${ejecucion.error}\n\nÁbrelo con Claude y pídele que lo mire.`,
    }),
  });
  return { sistema, motor };
}
