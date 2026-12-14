import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { escribirJson } from '../../runtime/engine.ts';
import { fuenteSchema, novedadSchema, type Fuente, type Leido, type Novedad, type Veredicto } from './contracts.ts';

/**
 * Novedades: tus fuentes, tus criterios y las novedades guardadas.
 * Todo son archivos: config/ lo escribes tú (o Claude por ti); datos/ lo escribe el sistema.
 */

const DIAS_GUARDADAS = 60;

export async function leerFuentes(raiz: string): Promise<Fuente[]> {
  const texto = await readFile(join(raiz, 'config', 'fuentes.md'), 'utf8');
  return texto.split('\n').flatMap(linea => {
    const encontrada = linea.match(/^\s*[-*]\s+(?:(.+?):\s+)?(https?:\/\/\S+)\s*$/);
    if (!encontrada) return [];
    const url = encontrada[2]!;
    return [fuenteSchema.parse({ nombre: encontrada[1]?.trim() || new URL(url).hostname, url })];
  });
}

export async function leerCriterios(raiz: string): Promise<string> {
  const texto = (await readFile(join(raiz, 'config', 'criterios.md'), 'utf8')).trim();
  if (!texto) throw new Error('config/criterios.md está vacío: escribe qué te importa');
  return texto;
}

/** Un enlace se reconoce aunque venga con barra final, #ancla o parámetros utm_ de otra fuente. */
export function idDe(url: string) {
  const enlace = new URL(url.trim());
  enlace.hash = '';
  for (const clave of [...enlace.searchParams.keys()]) if (clave.startsWith('utm_')) enlace.searchParams.delete(clave);
  const limpio = enlace.toString().replace(/\/(?=$|\?)/, '');
  return createHash('sha256').update(limpio).digest('hex').slice(0, 16);
}

export async function todas(datos: string): Promise<Novedad[]> {
  try { return z.array(novedadSchema).parse(JSON.parse(await readFile(archivo(datos), 'utf8'))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** Guarda las que no estaban y devuelve sus ids. Una novedad se reconoce por su enlace. */
export async function guardarNuevas(datos: string, lote: { fuente: string; dia: string; leidas: Leido[] }[]): Promise<string[]> {
  const guardadas = await todas(datos);
  const vistas = new Set(guardadas.map(novedad => novedad.id));
  const ahora = new Date().toISOString();
  const nuevas: Novedad[] = [];
  for (const { fuente, dia, leidas } of lote) {
    for (const leida of leidas) {
      const id = idDe(leida.url);
      if (vistas.has(id)) continue;
      vistas.add(id);
      nuevas.push({ ...leida, id, fuente, dia, recogida: ahora, veredicto: null });
    }
  }
  const limite = Date.now() - DIAS_GUARDADAS * 86_400_000;
  await escribirJson(archivo(datos), [...guardadas.filter(novedad => Date.parse(novedad.recogida) >= limite), ...nuevas]);
  return nuevas.map(novedad => novedad.id);
}

/** Guarda lo que ha decidido la IA. Cada novedad pasa al resumen del día en que se decide. */
export async function guardarVeredictos(datos: string, veredictos: Veredicto[], dia: string): Promise<number> {
  const porId = new Map(veredictos.map(veredicto => [veredicto.id, veredicto]));
  const filtrada = new Date().toISOString();
  const guardadas = (await todas(datos)).map(novedad => {
    const veredicto = porId.get(novedad.id);
    return veredicto ? { ...novedad, dia, veredicto: { pasa: veredicto.pasa, motivo: veredicto.motivo, filtrada } } : novedad;
  });
  await escribirJson(archivo(datos), guardadas);
  return porId.size;
}

/** El resumen del día en Markdown, en datos/resumenes/. Es lo que lees tú y lo que le pasas a Claude para trabajar con él. */
export async function escribirResumen(datos: string, dia: string): Promise<{ ruta: string; pasan: Novedad[] }> {
  const delDia = (await todas(datos)).filter(novedad => novedad.dia === dia && novedad.veredicto);
  const pasan = delDia.filter(novedad => novedad.veredicto!.pasa);
  const lineas = [
    `# Novedades del ${dia}`,
    '',
    `${pasan.length} de ${delDia.length} han pasado tu filtro.`,
    '',
    ...pasan.flatMap(novedad => [
      `## ${novedad.titulo}`,
      `${novedad.fuente} · ${novedad.url}`,
      '',
      `Por qué: ${novedad.veredicto!.motivo}`,
      '',
    ]),
  ];
  const carpeta = join(datos, 'resumenes');
  await mkdir(carpeta, { recursive: true });
  const ruta = join(carpeta, `${dia}.md`);
  await writeFile(ruta, `${lineas.join('\n').trim()}\n`);
  return { ruta, pasan };
}

function archivo(datos: string) {
  return join(datos, 'novedades.json');
}

/** Añade una fuente al final de config/fuentes.md. */
export async function anadirFuente(raiz: string, fuente: Fuente): Promise<void> {
  const ruta = join(raiz, 'config', 'fuentes.md');
  const texto = await readFile(ruta, 'utf8');
  if ((await leerFuentes(raiz)).some(guardada => guardada.url === fuente.url)) return;
  await writeFile(ruta, `${texto.trimEnd()}\n- ${fuente.nombre.replace(/:/g, ' ')}: ${fuente.url}\n`);
}

/** Quita de config/fuentes.md la línea con ese enlace. Devuelve si estaba. */
export async function quitarFuente(raiz: string, url: string): Promise<boolean> {
  const ruta = join(raiz, 'config', 'fuentes.md');
  const lineas = (await readFile(ruta, 'utf8')).split('\n');
  const quedan = lineas.filter(linea => !(/^\s*[-*]\s+/.test(linea) && linea.trim().endsWith(url.trim())));
  if (quedan.length === lineas.length) return false;
  await writeFile(ruta, quedan.join('\n'));
  return true;
}

export async function escribirCriterios(raiz: string, texto: string): Promise<void> {
  if (!texto.trim()) throw new Error('Los criterios no pueden quedar vacíos');
  await writeFile(join(raiz, 'config', 'criterios.md'), `${texto.trim()}\n`);
}
