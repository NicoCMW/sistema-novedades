import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { crearMotor } from '../src/runtime/engine.ts';
import { crearServidorHttp } from '../src/http/servidor.ts';
import { workflows } from '../src/workflows/registry.ts';
import { reciente, sistemaDePrueba } from './ayuda.ts';

test('panel: se entra con la clave del MCP y enseña novedades, fuentes y criterios', async () => {
  const { sistema } = await sistemaDePrueba({ leidas: { blog: [
    reciente('Novedad de IA <script>alert(1)</script>', 'https://blog.example.com/1'),
    reciente('Receta de lentejas', 'https://blog.example.com/2'),
  ] } });
  const motor = crearMotor({ workflows, sistema, reintentos: { veces: 1, esperaMs: 1 }, log: () => {} });
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'hoy', dia: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date()) } });
  await motor.terminar();

  const servidor = crearServidorHttp(motor, sistema, { env: { MCP_CLAVE: 'una-clave-larga-de-prueba' }, log: () => {} });
  await new Promise<void>(listo => servidor.listen(0, '127.0.0.1', listo));
  const origen = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const pedir = (ruta: string, opciones: RequestInit = {}) => fetch(`${origen}${ruta}`, { redirect: 'manual', ...opciones });
  const entrar = (clave: string) => pedir('/entrar', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ clave }) });

  try {
    // Sin sesión, a la página de la clave.
    const sinSesion = await pedir('/novedades');
    assert.equal(sinSesion.status, 303);
    assert.equal(sinSesion.headers.get('location'), '/entrar');
    assert.equal((await entrar('otra-clave-cualquiera')).status, 401);

    const dentro = await entrar('una-clave-larga-de-prueba');
    assert.equal(dentro.status, 303);
    const cookie = (dentro.headers.get('set-cookie') ?? '').split(';')[0]!;
    assert.match(cookie, /^panel=.+/);
    const conSesion = (ruta: string) => pedir(ruta, { headers: { cookie } });

    const novedades = await (await conSesion('/novedades')).text();
    assert.match(novedades, /1 de 2 han pasado tu filtro/);
    assert.match(novedades, /Novedad de IA &#60;script&#62;/, 'el título se escapa');
    assert.doesNotMatch(novedades, /<script>/);
    assert.doesNotMatch(novedades, /Receta de lentejas/, 'por defecto solo las que pasan');
    assert.match(await (await conSesion('/novedades?ver=todas')).text(), /Receta de lentejas/);
    assert.match(await (await conSesion('/fuentes')).text(), /blog\.example\.com/);
    assert.match(await (await conSesion('/criterios')).text(), /Me importa la IA/);

    // Una cookie inventada no vale.
    assert.equal((await pedir('/novedades', { headers: { cookie: 'panel=inventada' } })).status, 303);
    // El resto del servidor sigue igual.
    assert.equal((await pedir('/salud')).status, 200);
  } finally {
    servidor.close();
  }
});
