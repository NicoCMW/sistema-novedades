import { crearSistema } from './sistema.ts';
import { ultimasEjecuciones } from '../runtime/engine.ts';

/** npm run estado: qué ha hecho el sistema últimamente, con su hora. */
const { sistema } = crearSistema(process.env);
const hora = new Intl.DateTimeFormat('es-ES', { timeZone: sistema.zona, dateStyle: 'short', timeStyle: 'short' });
const ejecuciones = await ultimasEjecuciones(sistema.datos, 15);
if (ejecuciones.length === 0) console.log('Todavía no se ha ejecutado nada. Prueba con: npm run ahora');
for (const ejecucion of ejecuciones) {
  const marca = { completada: '✓', fallida: '✗', 'en-curso': '…' }[ejecucion.estado];
  console.log(`${marca} ${hora.format(new Date(ejecucion.empezo))}  ${ejecucion.workflow}  ${ejecucion.error ?? JSON.stringify(ejecucion.salida)}`);
}
