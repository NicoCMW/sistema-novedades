import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import type { Sistema, StartRequest, WorkflowDefinition } from './workflow.ts';

/**
 * El motor: ejecuta los workflows de uno en uno y apunta cada ejecución en datos/ejecuciones/.
 * Cada ejecución se identifica por su eventId. Si llega dos veces la misma, la segunda no hace nada;
 * si una falló, al repetirla se reaprovechan los pasos que ya habían salido bien.
 */
export type Ejecucion = {
  workflow: string;
  version: number;
  eventId: string;
  input: unknown;
  estado: 'en-curso' | 'completada' | 'fallida';
  intentos: number;
  empezo: string;
  termino: string | null;
  pasos: Record<string, { resultado: unknown; termino: string }>;
  salida: unknown;
  error: string | null;
};

export type Motor = {
  /** Pone un workflow en la cola y lo empieza en cuanto le toque. */
  encolar(request: StartRequest): void;
  /** Espera a que la cola se vacíe. Devuelve las ejecuciones que se han hecho. */
  terminar(): Promise<Ejecucion[]>;
};

export function crearMotor(opciones: {
  workflows: readonly WorkflowDefinition[];
  sistema: Sistema;
  reintentos?: { veces: number; esperaMs: number };
  alFallar?: (ejecucion: Ejecucion) => Promise<void> | void;
  log?: (linea: string) => void;
}): Motor {
  const { sistema } = opciones;
  const reintentos = opciones.reintentos ?? { veces: 3, esperaMs: 5_000 };
  const log = opciones.log ?? (linea => console.log(linea));
  const porNombre = new Map(opciones.workflows.map(workflow => [workflow.name, workflow]));
  const cola: { workflow: WorkflowDefinition; input: unknown }[] = [];
  let hechas: Ejecucion[] = [];
  let vaciando: Promise<void> | null = null;

  function encolar(request: StartRequest) {
    const workflow = porNombre.get(request.workflow);
    if (!workflow) throw new Error(`No hay ningún workflow llamado ${request.workflow}`);
    cola.push({ workflow, input: workflow.parseInput(request.input) });
    vaciando ??= vaciar().finally(() => { vaciando = null; });
  }

  async function vaciar() {
    while (cola.length > 0) {
      const siguiente = cola.shift()!;
      const ejecucion = await ejecutar(siguiente.workflow, siguiente.input);
      if (ejecucion) hechas.push(ejecucion);
    }
  }

  async function ejecutar(workflow: WorkflowDefinition, input: unknown): Promise<Ejecucion | null> {
    const eventId = workflow.eventId(input);
    const archivo = rutaEjecucion(sistema.datos, workflow.name, eventId);
    const anterior = await leerEjecucion(archivo);
    if (anterior?.estado === 'completada') {
      log(`· ${workflow.name} ya estaba hecho (${eventId})`);
      return null;
    }
    const ejecucion: Ejecucion = {
      workflow: workflow.name, version: workflow.version, eventId, input,
      estado: 'en-curso', intentos: (anterior?.intentos ?? 0) + 1,
      empezo: new Date().toISOString(), termino: null,
      pasos: anterior?.pasos ?? {}, salida: null, error: null,
    };
    const guardar = () => escribirJson(archivo, ejecucion);
    await guardar();
    log(`▶ ${workflow.name} (${eventId})`);

    const step = async <T>(nombre: string, resultado: { parse(value: unknown): T }, accion: () => Promise<T> | T) => {
      const hecho = ejecucion.pasos[nombre];
      if (hecho) return resultado.parse(hecho.resultado);
      const valor = resultado.parse(await accion());
      ejecucion.pasos[nombre] = { resultado: valor, termino: new Date().toISOString() };
      await guardar();
      return valor;
    };
    const external = <T>(nombre: string, resultado: { parse(value: unknown): T }, accion: (intento: number) => Promise<T>) =>
      step(nombre, resultado, async () => {
        for (let intento = 1; ; intento++) {
          try { return await accion(intento); }
          catch (error) {
            if (intento >= reintentos.veces) throw error;
            log(`  ↻ ${nombre}: ${mensaje(error)}. Reintento ${intento + 1} de ${reintentos.veces}`);
            await esperar(reintentos.esperaMs * intento);
          }
        }
      });

    try {
      ejecucion.salida = await workflow.execute({ ...sistema, input, step, external, enqueue: encolar });
      ejecucion.estado = 'completada';
      log(`✓ ${workflow.name}`);
    } catch (error) {
      ejecucion.estado = 'fallida';
      ejecucion.error = mensaje(error);
      log(`✗ ${workflow.name}: ${ejecucion.error}`);
    }
    ejecucion.termino = new Date().toISOString();
    await guardar();
    if (ejecucion.estado === 'fallida') {
      try { await opciones.alFallar?.(ejecucion); }
      catch (error) { log(`  No he podido avisar del fallo: ${mensaje(error)}`); }
    }
    return ejecucion;
  }

  return {
    encolar,
    async terminar() {
      while (vaciando) await vaciando;
      const resultado = hechas;
      hechas = [];
      return resultado;
    },
  };
}

/** Las ejecuciones más recientes, de la última a la primera. */
export async function ultimasEjecuciones(datos: string, cuantas: number): Promise<Ejecucion[]> {
  const carpeta = join(datos, 'ejecuciones');
  const todas: Ejecucion[] = [];
  for (const workflow of await readdir(carpeta).catch(() => [])) {
    for (const archivo of await readdir(join(carpeta, workflow)).catch(() => [])) {
      const ejecucion = await leerEjecucion(join(carpeta, workflow, archivo));
      if (ejecucion) todas.push(ejecucion);
    }
  }
  return todas.sort((a, b) => b.empezo.localeCompare(a.empezo)).slice(0, cuantas);
}

function rutaEjecucion(datos: string, workflow: string, eventId: string) {
  return join(datos, 'ejecuciones', workflow, `${eventId.replace(/[^\w.-]+/g, '_')}.json`);
}

async function leerEjecucion(archivo: string): Promise<Ejecucion | null> {
  try { return JSON.parse(await readFile(archivo, 'utf8')) as Ejecucion; }
  catch { return null; }
}

/** Escribe primero en un archivo temporal y luego lo cambia de nombre: así nunca queda un JSON a medias. */
export async function escribirJson(archivo: string, valor: unknown) {
  await mkdir(join(archivo, '..'), { recursive: true });
  await writeFile(`${archivo}.tmp`, `${JSON.stringify(valor, null, 2)}\n`);
  await rename(`${archivo}.tmp`, archivo);
}

export function mensaje(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
