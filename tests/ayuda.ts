import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Leido, Veredicto } from '../src/modules/novedades/contracts.ts';
import type { Sistema } from '../src/runtime/workflow.ts';

/** Un sistema de prueba en una carpeta temporal, con la web, Claude y el móvil de mentira. */
export async function sistemaDePrueba(opciones: { leidas: Record<string, Leido[]>; fallaClaude?: () => boolean }) {
  const raiz = await mkdtemp(join(tmpdir(), 'sistema-'));
  await mkdir(join(raiz, 'config'));
  await writeFile(join(raiz, 'config', 'fuentes.md'), Object.keys(opciones.leidas).map(nombre => `- ${nombre}: https://${nombre}.example.com/feed`).join('\n'));
  await writeFile(join(raiz, 'config', 'criterios.md'), 'Me importa la IA.');
  const llamadas = { lector: 0, claude: 0, avisos: [] as { titulo: string; texto: string }[] };
  const sistema: Sistema = {
    raiz,
    datos: join(raiz, 'datos'),
    zona: 'Europe/Madrid',
    lector: {
      async leer(fuente) {
        llamadas.lector++;
        const leidas = opciones.leidas[fuente.nombre];
        if (!leidas) throw new Error('caída');
        return leidas;
      },
      async titulo(url) { return `Título de ${url}`; },
    },
    ia: {
      async filtrar({ novedades }) {
        llamadas.claude++;
        if (opciones.fallaClaude?.()) throw new Error('Claude no responde');
        return novedades.map((novedad): Veredicto => ({ id: novedad.id, pasa: /IA/.test(novedad.titulo), motivo: 'prueba' }));
      },
    },
    aviso: { async enviar(mensaje) { llamadas.avisos.push(mensaje); } },
  };
  return { sistema, llamadas };
}

export const reciente = (titulo: string, url: string): Leido => ({ titulo, url, publicada: new Date().toISOString(), resumen: '' });
