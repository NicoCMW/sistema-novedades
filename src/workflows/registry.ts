import recogerNovedades from './recoger-novedades/workflow.ts';
import filtrarNovedades from './filtrar-novedades/workflow.ts';
import avisarResumen from './avisar-resumen/workflow.ts';
import guardarEnlace from './guardar-enlace/workflow.ts';

/** Todas las automatizaciones del sistema. Una nueva se crea en su carpeta y se apunta aquí. */
export const workflows = [recogerNovedades, filtrarNovedades, avisarResumen, guardarEnlace];

const nombres = workflows.map(workflow => workflow.name);
if (new Set(nombres).size !== nombres.length) throw new Error('Hay dos workflows con el mismo nombre');
