import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { crearMotor } from '../src/runtime/engine.ts';
import { crearServidorHttp } from '../src/http/servidor.ts';
import { workflows } from '../src/workflows/registry.ts';
import { todas } from '../src/modules/novedades/index.ts';
import { sistemaDePrueba } from './ayuda.ts';

test('el webhook guardar-enlace pide la clave, guarda el enlace y lo filtra', async () => {
  const { sistema } = await sistemaDePrueba({ leidas: {} });
  const motor = crearMotor({ workflows, sistema, reintentos: { veces: 1, esperaMs: 1 }, log: () => {} });
  const servidor = crearServidorHttp(motor, { env: { WEBHOOK_SECRETO: 'clave' }, zona: sistema.zona, log: () => {} });
  await new Promise<void>(listo => servidor.listen(0, '127.0.0.1', listo));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const enviar = (clave: string) => fetch(`${base}/webhooks/guardar-enlace`, {
    method: 'POST', headers: { authorization: `Bearer ${clave}` }, body: JSON.stringify({ url: 'https://example.com/ia' }),
  });

  assert.equal((await enviar('otra')).status, 401);
  assert.equal((await enviar('clave')).status, 202);
  await motor.terminar();
  servidor.close();

  const [guardada] = await todas(sistema.datos);
  assert.equal(guardada!.titulo, 'Título de https://example.com/ia');
  assert.notEqual(guardada!.veredicto, null);
});
