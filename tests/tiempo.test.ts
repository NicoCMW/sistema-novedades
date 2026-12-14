import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diaLocal, tocaCron } from '../src/runtime/tiempo.ts';
import { schedules } from '../src/schedules/registry.ts';

test('las 8:00 de Madrid son las 7:00 UTC en invierno', () => {
  assert.equal(tocaCron('0 8 * * *', new Date('2026-12-15T07:00:00Z'), 'Europe/Madrid'), true);
  assert.equal(tocaCron('0 8 * * *', new Date('2026-12-15T08:00:00Z'), 'Europe/Madrid'), false);
});

test('cada 15 minutos, rangos y días de la semana', () => {
  assert.equal(tocaCron('*/15 * * * *', new Date('2026-12-15T10:30:00Z'), 'UTC'), true);
  assert.equal(tocaCron('*/15 * * * *', new Date('2026-12-15T10:31:00Z'), 'UTC'), false);
  assert.equal(tocaCron('0 9 * * 1-5', new Date('2026-12-14T09:00:00Z'), 'UTC'), true); // lunes
  assert.equal(tocaCron('0 9 * * 1-5', new Date('2026-12-13T09:00:00Z'), 'UTC'), false); // domingo
});

test('el día del lote es el de tu zona horaria', () => {
  assert.equal(diaLocal(new Date('2026-12-14T23:30:00Z'), 'Europe/Madrid'), '2026-12-15');
});

test('la rutina de novedades acepta la hora con minutos', () => {
  const [novedades] = schedules;
  assert.equal(novedades!.configurar({ HORA_NOVEDADES: '7:30' }).cron, '30 7 * * *');
  assert.equal(novedades!.configurar({}).cron, '0 8 * * *');
  assert.throws(() => novedades!.configurar({ HORA_NOVEDADES: '25' }));
});
