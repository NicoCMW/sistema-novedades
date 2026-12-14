import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import { veredictoSchema, type Novedad, type Veredicto } from '../../modules/novedades/contracts.ts';

/**
 * La IA que trabaja sin ti. Aquí es Claude Code, que usa tu plan de Claude (o tu clave de API).
 * Si un día quieres otra IA, se cambia este archivo: el resto del sistema solo conoce `FiltroIA`.
 */
export type FiltroIA = {
  filtrar(entrada: { criterios: string; novedades: Pick<Novedad, 'id' | 'titulo' | 'fuente' | 'resumen'>[] }): Promise<Veredicto[]>;
};

const INSTRUCCIONES = [
  'Filtras novedades para una persona según sus criterios.',
  'Para cada novedad decide si pasa, es decir, si de verdad le sirve según lo que ha escrito.',
  'Sé exigente: si dudas, no pasa.',
  'En motivo, explica en una frase corta en español de España, tuteando, por qué pasa o por qué no.',
  'Devuelve un veredicto por cada id que recibas.',
].join(' ');

const respuestaSchema = z.object({ veredictos: z.array(veredictoSchema) });
const { $schema: _, ...esquema } = z.toJSONSchema(respuestaSchema);
const ESQUEMA_JSON = JSON.stringify(esquema);

export function crearFiltroClaude(opciones: { modelo: string; ejecutable?: string; esperaMaximaMs?: number }): FiltroIA {
  return {
    async filtrar({ criterios, novedades }) {
      if (novedades.length === 0) return [];
      const mensaje = `## Mis criterios\n\n${criterios}\n\n## Novedades\n\n${JSON.stringify(novedades, null, 1)}`;
      const salida = await ejecutarClaude(opciones.ejecutable ?? 'claude', [
        '-p', '--output-format', 'json', '--json-schema', ESQUEMA_JSON,
        '--model', opciones.modelo, '--system-prompt', INSTRUCCIONES,
        // Sin herramientas, sin MCP y sin ajustes: solo leer y decidir. Así cada llamada gasta poco de tu plan.
        '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--setting-sources', '', '--no-session-persistence',
      ], mensaje, opciones.esperaMaximaMs ?? 5 * 60_000);
      const respuesta = JSON.parse(salida) as { is_error?: boolean; result?: string; structured_output?: unknown };
      if (respuesta.is_error) throw new Error(`Claude ha respondido con un error: ${respuesta.result}`);
      const { veredictos } = respuestaSchema.parse(respuesta.structured_output);
      const ids = new Set(novedades.map(novedad => novedad.id));
      const validos = veredictos.filter(veredicto => ids.has(veredicto.id));
      if (validos.length < ids.size) throw new Error(`Claude ha dejado ${ids.size - validos.length} novedades sin veredicto`);
      return validos;
    },
  };
}

function ejecutarClaude(ejecutable: string, argumentos: string[], entrada: string, esperaMaximaMs: number): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const proceso = spawn(ejecutable, argumentos, { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], timeout: esperaMaximaMs });
    let salida = '';
    let errores = '';
    proceso.stdout.on('data', trozo => { salida += trozo; });
    proceso.stderr.on('data', trozo => { errores += trozo; });
    proceso.on('error', error => rechazar((error as NodeJS.ErrnoException).code === 'ENOENT'
      ? new Error('No encuentro Claude Code en este servidor. Instálalo siguiendo EMPIEZA-AQUI.md')
      : error));
    proceso.on('close', codigo => {
      if (codigo === 0 || salida.trim().startsWith('{')) resolver(salida);
      else rechazar(new Error(`Claude Code ha terminado con código ${codigo}: ${(errores || salida).trim().slice(-500)}`));
    });
    proceso.stdin.end(entrada);
  });
}
