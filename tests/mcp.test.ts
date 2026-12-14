import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { crearMotor } from '../src/runtime/engine.ts';
import { crearServidorHttp } from '../src/http/servidor.ts';
import { workflows } from '../src/workflows/registry.ts';
import { reciente, sistemaDePrueba } from './ayuda.ts';

/** Hace lo mismo que Claude al añadir el conector: descubre, se registra, pasa por la página de la clave y usa el token. */
test('MCP con OAuth: conectar como lo hace Claude y usar las herramientas', async () => {
  const { sistema } = await sistemaDePrueba({ leidas: { blog: [reciente('Novedad de IA', 'https://blog.example.com/1')] } });
  const motor = crearMotor({ workflows, sistema, reintentos: { veces: 1, esperaMs: 1 }, log: () => {} });
  motor.encolar({ workflow: 'recoger-novedades', input: { eventId: 'hoy', dia: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date()) } });
  await motor.terminar();

  const servidor = crearServidorHttp(motor, sistema, { env: {}, log: () => {} });
  await new Promise<void>(listo => servidor.listen(0, '127.0.0.1', listo));
  const origen = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  servidor.close();
  const conMcp = crearServidorHttp(motor, sistema, { env: { MCP_URL_PUBLICA: origen, MCP_CLAVE: 'una-clave-larga-de-prueba' }, log: () => {} });
  await new Promise<void>(listo => conMcp.listen(Number(new URL(origen).port), '127.0.0.1', listo));

  try {
    // Sin token, /mcp dice dónde autenticarse.
    const sinToken = await fetch(`${origen}/mcp`, { method: 'POST' });
    assert.equal(sinToken.status, 401);
    assert.match(sinToken.headers.get('www-authenticate') ?? '', /resource_metadata=/);

    let cliente: OAuthClientInformationMixed | undefined;
    let tokens: OAuthTokens | undefined;
    let verificador = '';
    let autorizar: URL | undefined;
    const proveedor: OAuthClientProvider = {
      redirectUrl: 'http://localhost:9999/callback',
      clientMetadata: { client_name: 'Claude', redirect_uris: ['http://localhost:9999/callback'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] },
      clientInformation: () => cliente,
      saveClientInformation: informacion => { cliente = informacion; },
      tokens: () => tokens,
      saveTokens: nuevos => { tokens = nuevos; },
      redirectToAuthorization: url => { autorizar = url; },
      saveCodeVerifier: valor => { verificador = valor; },
      codeVerifier: () => verificador,
    };

    const transporte = new StreamableHTTPClientTransport(new URL(`${origen}/mcp`), { authProvider: proveedor });
    await assert.rejects(new Client({ name: 'prueba', version: '1' }).connect(transporte), UnauthorizedError);
    assert.ok(autorizar, 'Claude abriría la página de autorización');

    // La persona ve la página y escribe su clave.
    const paginaHtml = await (await fetch(autorizar)).text();
    assert.match(paginaHtml, /Conectar Claude a tu sistema/);
    const formulario = new URLSearchParams([...autorizar.searchParams, ['decision', 'autorizar']]);
    const mal = await fetch(`${origen}/oauth/authorize`, { method: 'POST', body: new URLSearchParams([...formulario, ['clave', 'otra']]), redirect: 'manual' });
    assert.equal(mal.status, 401);
    const bien = await fetch(`${origen}/oauth/authorize`, { method: 'POST', body: new URLSearchParams([...formulario, ['clave', 'una-clave-larga-de-prueba']]), redirect: 'manual' });
    assert.equal(bien.status, 302);
    const vuelta = new URL(bien.headers.get('location')!);
    assert.equal(vuelta.searchParams.get('state'), autorizar.searchParams.get('state'));
    await transporte.finishAuth(vuelta.searchParams.get('code')!);

    // Ya conectado: las herramientas.
    const mcp = new Client({ name: 'prueba', version: '1' });
    await mcp.connect(new StreamableHTTPClientTransport(new URL(`${origen}/mcp`), { authProvider: proveedor }));
    const { tools } = await mcp.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['anadir_fuente', 'buscar_novedades', 'cambiar_criterios', 'estado', 'lanzar_ahora', 'novedades', 'quitar_fuente', 'ver_criterios', 'ver_fuentes']);
    const hoy = await mcp.callTool({ name: 'novedades', arguments: {} });
    assert.match(JSON.stringify(hoy.content), /Novedad de IA/);
    await mcp.callTool({ name: 'cambiar_criterios', arguments: { texto: 'Solo IA para negocios.' } });
    assert.match(JSON.stringify((await mcp.callTool({ name: 'ver_criterios', arguments: {} })).content), /Solo IA para negocios/);
    await mcp.close();

    // El código no vale dos veces.
    const repetido = await fetch(`${origen}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: cliente!.client_id, code: vuelta.searchParams.get('code')!, redirect_uri: 'http://localhost:9999/callback', code_verifier: verificador }) });
    assert.equal(repetido.status, 400);

    // Renovar el token funciona y el de renovación viejo deja de valer.
    const renovar = (renovacion: string) => fetch(`${origen}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', client_id: cliente!.client_id, refresh_token: renovacion }) });
    assert.equal((await renovar(tokens!.refresh_token!)).status, 200);
    assert.equal((await renovar(tokens!.refresh_token!)).status, 400);

    // Una web ajena no puede registrarse con su propia dirección de vuelta.
    const ajena = await fetch(`${origen}/oauth/register`, { method: 'POST', body: JSON.stringify({ redirect_uris: ['https://malo.example.com/cb'] }) });
    assert.equal(ajena.status, 400);
  } finally {
    conMcp.close();
  }
});
