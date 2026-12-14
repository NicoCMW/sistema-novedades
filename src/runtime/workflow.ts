import type { z } from 'zod';
import type { Lector } from '../integrations/fuentes/index.ts';
import type { FiltroIA } from '../integrations/claude/index.ts';
import type { Aviso } from '../integrations/aviso/ntfy.ts';

/** Un paso guarda su resultado: si la ejecución se repite, no se vuelve a hacer. */
export type Step = <T>(nombre: string, resultado: z.ZodType<T>, accion: () => Promise<T> | T) => Promise<T>;
/** Como un paso, pero habla con algo de fuera (una web, Claude, el móvil) y lo reintenta si falla. */
export type External = <T>(nombre: string, resultado: z.ZodType<T>, accion: (intento: number) => Promise<T>) => Promise<T>;
export type StartRequest = { workflow: string; input: unknown };

export type Sistema = {
  /** Carpeta del proyecto, donde están config/fuentes.md y config/criterios.md. */
  raiz: string;
  /** Carpeta de los datos del sistema (datos/). Es tuya: son archivos que puedes abrir. */
  datos: string;
  zona: string;
  lector: Lector;
  ia: FiltroIA;
  aviso: Aviso | null;
};

export type WorkflowContext<I> = Sistema & {
  input: I;
  step: Step;
  external: External;
  enqueue: (request: StartRequest) => void;
};

export type WorkflowDefinition = {
  name: string;
  version: number;
  parseInput: (input: unknown) => unknown;
  eventId: (input: unknown) => string;
  execute: (context: WorkflowContext<unknown>) => Promise<unknown>;
};

export function defineWorkflow<I, O>(definition: {
  name: string;
  version: number;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
  eventId: (input: I) => string;
  run: (context: WorkflowContext<I>) => Promise<O>;
}): WorkflowDefinition {
  return {
    name: definition.name,
    version: definition.version,
    parseInput: input => definition.input.parse(input),
    eventId: input => definition.eventId(definition.input.parse(input)),
    async execute(context) {
      const input = definition.input.parse(context.input);
      return definition.output.parse(await definition.run({ ...context, input }));
    },
  };
}
