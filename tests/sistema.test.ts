import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crearMotor } from '../src/runtime/engine.ts';
import { workflows } from '../src/workflows/registry.ts';
import { todas } from '../src/modules/novedades/index.ts';
import { reciente, sistemaDePrueba } from './ayuda.ts';

const rapido = { veces: 2, esperaMs: 1 };
const silencio = () => {};

test('la rutina entera: recoge, Claude filtra, escribe el resumen y avisa al móvil', async () => {
  const { sistema, llamadas } = await sistemaDePrueba({ leidas: {
    blog: [reciente('Novedad de IA', 'https://blog.example.com/1'), reciente('Receta de lentejas', 'https://blog.example.com/2'),
      { titulo: 'Vieja', url: 'https://blog.example.com/vieja', publicada: '2020-01-01T00:00:00.000Z', resumen: '' }],
  } });
  const motor = crearMotor({ workflows, sistema, reintentos: rapido, log: silencio });
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'recoger-novedades:2026-12-15', dia: '2026-12-15' } });
  const hechas = await motor.terminar();

  assert.deepEqual(hechas.map(ejecucion => [ejecucion.workflow, ejecucion.estado]), [
    ['recoger-novedades', 'completada'], ['filtrar-novedades', 'completada'], ['avisar-resumen', 'completada'],
  ]);
  assert.equal((await todas(sistema.datos)).length, 2, 'la vieja no entra');
  assert.deepEqual(llamadas.avisos, [{ titulo: '1 novedad para ti', texto: '• Novedad de IA (blog)' }]);
  assert.match(await readFile(join(sistema.datos, 'resumenes', '2026-12-15.md'), 'utf8'), /1 de 2 han pasado tu filtro/);
});

test('la misma rutina dos veces no repite nada, y lo ya visto no vuelve a entrar', async () => {
  const { sistema, llamadas } = await sistemaDePrueba({ leidas: { blog: [reciente('IA', 'https://blog.example.com/1')] } });
  const motor = crearMotor({ workflows, sistema, reintentos: rapido, log: silencio });
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'dia-1', dia: '2026-12-15' } });
  await motor.terminar();
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'dia-1', dia: '2026-12-15' } });
  assert.equal((await motor.terminar()).length, 0);
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'dia-2', dia: '2026-12-16' } });
  await motor.terminar();
  assert.equal(llamadas.claude, 1, 'el segundo día no hay nada nuevo que filtrar');
});

test('si una fuente cae, las demás siguen', async () => {
  const { sistema } = await sistemaDePrueba({ leidas: { blog: [reciente('IA', 'https://blog.example.com/1')] } });
  await import('node:fs/promises').then(fs => fs.appendFile(join(sistema.raiz, 'config', 'fuentes.md'), '\n- caida: https://caida.example.com/feed'));
  const motor = crearMotor({ workflows, sistema, reintentos: rapido, log: silencio });
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'x', dia: '2026-12-15' } });
  const [recoger] = await motor.terminar();
  assert.deepEqual(recoger!.salida, { fuentes: 2, nuevas: 1, fallidas: [{ fuente: 'caida', motivo: 'caída' }] });
});

test('si Claude falla, avisa del fallo, y lo pendiente se filtra en la vuelta siguiente sin volver a leerlo', async () => {
  let falla = true;
  const { sistema, llamadas } = await sistemaDePrueba({ leidas: { blog: [reciente('IA', 'https://blog.example.com/1')] }, fallaClaude: () => falla });
  const fallos: string[] = [];
  const motor = crearMotor({ workflows, sistema, reintentos: rapido, log: silencio, alFallar: ejecucion => { fallos.push(ejecucion.workflow); } });
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'x', dia: '2026-12-15' } });
  await motor.terminar();
  assert.deepEqual(fallos, ['filtrar-novedades']);
  assert.equal(llamadas.claude, 2, 'lo ha reintentado');

  falla = false;
  await import('node:fs/promises').then(fs => fs.writeFile(join(sistema.raiz, 'config', 'fuentes.md'), ''));
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'y', dia: '2026-12-16' } });
  const hechas = await motor.terminar();
  assert.deepEqual(hechas.map(ejecucion => ejecucion.estado), ['completada', 'completada', 'completada']);
  assert.deepEqual(llamadas.avisos.at(-1), { titulo: '1 novedad para ti', texto: '• IA (blog)' });
  assert.equal(llamadas.lector, 1);
});
