import { crearSistema } from './sistema.ts';
import { diaLocal } from '../runtime/tiempo.ts';

/** npm run ahora: lanza ya la rutina de novedades entera (recoger, filtrar y avisar), sin esperar a su hora. */
const { motor, sistema } = crearSistema(process.env);
const ahora = new Date();
const dia = diaLocal(ahora, sistema.zona);
motor.encolar({ workflow: 'recoger-novedades', input: { eventId: `recoger-novedades:a-mano:${ahora.toISOString()}`, dia } });

const hechas = await motor.terminar();
for (const ejecucion of hechas) console.log(`\n${ejecucion.workflow}: ${ejecucion.estado}\n${JSON.stringify(ejecucion.salida ?? ejecucion.error, null, 2)}`);
process.exitCode = hechas.some(ejecucion => ejecucion.estado === 'fallida') ? 1 : 0;
