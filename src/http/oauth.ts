import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { iguales, redireccionPermitida, type AlmacenOAuth } from '../modules/mcp-oauth/index.ts';

/**
 * La parte OAuth del MCP: lo que Claude necesita para conectarse con permiso de la persona.
 * 1. Claude descubre cómo autenticarse (/.well-known/...).
 * 2. Se registra solo (/oauth/register).
 * 3. Abre /oauth/authorize en el navegador: la persona escribe su clave (MCP_CLAVE) y autoriza.
 * 4. Cambia el código por un token (/oauth/token) y con él llama a /mcp.
 */
export type ConfigMcp = { origen: string; recurso: string; clave: string };

export function configMcp(env: NodeJS.ProcessEnv): ConfigMcp | null {
  const publica = env.MCP_URL_PUBLICA?.trim();
  const clave = env.MCP_CLAVE?.trim();
  if (!publica || !clave || clave.length < 12) return null;
  const origen = new URL(publica).origin;
  return { origen, recurso: `${origen}/mcp`, clave };
}

export const retoMcp = (config: ConfigMcp) =>
  `Bearer resource_metadata="${config.origen}/.well-known/oauth-protected-resource/mcp", scope="novedades"`;

const fallos = { veces: 0, desde: 0 };
const MAX_FALLOS = 10;
const VENTANA_FALLOS = 15 * 60_000;

export async function atenderOAuth(peticion: IncomingMessage, respuesta: ServerResponse, almacen: AlmacenOAuth, config: ConfigMcp): Promise<boolean> {
  const url = new URL(peticion.url ?? '/', config.origen);
  const ruta = url.pathname;
  const json = (estado: number, cuerpo: unknown) => {
    respuesta.writeHead(estado, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    respuesta.end(JSON.stringify(cuerpo));
    return true;
  };

  if (ruta === '/.well-known/oauth-protected-resource' || ruta === '/.well-known/oauth-protected-resource/mcp') {
    return json(200, { resource: config.recurso, authorization_servers: [config.origen], scopes_supported: ['novedades'], bearer_methods_supported: ['header'] });
  }
  if (['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp', '/.well-known/openid-configuration'].includes(ruta)) {
    return json(200, {
      issuer: config.origen,
      authorization_endpoint: `${config.origen}/oauth/authorize`,
      token_endpoint: `${config.origen}/oauth/token`,
      registration_endpoint: `${config.origen}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: ['novedades'],
    });
  }
  if (peticion.method === 'OPTIONS' && ruta.startsWith('/oauth/')) {
    respuesta.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, GET' });
    respuesta.end();
    return true;
  }

  if (ruta === '/oauth/register' && peticion.method === 'POST') {
    const cuerpo = z.object({
      client_name: z.string().max(200).optional(),
      redirect_uris: z.array(z.string()).min(1).max(10),
      token_endpoint_auth_method: z.enum(['none', 'client_secret_post', 'client_secret_basic']).optional(),
    }).safeParse(await leerJson(peticion));
    if (!cuerpo.success) return json(400, { error: 'invalid_client_metadata' });
    if (!cuerpo.data.redirect_uris.every(redireccionPermitida)) return json(400, { error: 'invalid_redirect_uri', error_description: 'Solo se aceptan las direcciones de vuelta de Claude, de ChatGPT o de este ordenador' });
    const metodo = cuerpo.data.token_endpoint_auth_method ?? 'client_secret_basic';
    const { id, secreto } = await almacen.registrar({ nombre: cuerpo.data.client_name ?? 'Cliente MCP', redirecciones: cuerpo.data.redirect_uris, conSecreto: metodo !== 'none' });
    return json(201, {
      client_id: id, ...(secreto && { client_secret: secreto, client_secret_expires_at: 0 }),
      client_id_issued_at: Math.floor(Date.now() / 1000), client_name: cuerpo.data.client_name ?? 'Cliente MCP',
      redirect_uris: cuerpo.data.redirect_uris, token_endpoint_auth_method: metodo,
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    });
  }

  if (ruta === '/oauth/authorize') {
    const campos = peticion.method === 'POST' ? new URLSearchParams(await leerTexto(peticion)) : url.searchParams;
    const solicitud = {
      cliente: campos.get('client_id') ?? '', redireccion: campos.get('redirect_uri') ?? '', estado: campos.get('state') ?? '',
      reto: campos.get('code_challenge') ?? '', metodo: campos.get('code_challenge_method') ?? '', recurso: campos.get('resource'),
    };
    const cliente = await almacen.cliente(solicitud.cliente);
    if (!cliente || !cliente.redirecciones.includes(solicitud.redireccion)) return pagina(respuesta, 400, '<h1>Esta conexión no es válida</h1><p>Vuelve a añadir el conector desde Claude.</p>');
    const volver = (parametros: Record<string, string>) => {
      const destino = new URL(solicitud.redireccion);
      for (const [clave, valor] of Object.entries({ ...parametros, ...(solicitud.estado && { state: solicitud.estado }), iss: config.origen })) destino.searchParams.set(clave, valor);
      respuesta.writeHead(302, { location: destino.toString(), 'cache-control': 'no-store' });
      respuesta.end();
      return true;
    };
    if (campos.get('response_type') !== 'code' || solicitud.metodo !== 'S256' || !/^[\w-]{43}$/.test(solicitud.reto)
      || (solicitud.recurso && solicitud.recurso.replace(/\/$/, '') !== config.recurso)) return volver({ error: 'invalid_request' });

    if (peticion.method === 'GET') return paginaConsentimiento(respuesta, cliente.nombre, campos, '');
    if (campos.get('decision') !== 'autorizar') return volver({ error: 'access_denied' });
    if (Date.now() - fallos.desde > VENTANA_FALLOS) Object.assign(fallos, { veces: 0, desde: Date.now() });
    if (fallos.veces >= MAX_FALLOS) return paginaConsentimiento(respuesta, cliente.nombre, campos, 'Demasiados intentos. Espera un cuarto de hora.');
    if (!iguales(campos.get('clave') ?? '', config.clave)) {
      fallos.veces++;
      return paginaConsentimiento(respuesta, cliente.nombre, campos, 'La clave no es correcta.');
    }
    return volver({ code: await almacen.crearCodigo({ cliente: cliente.id, redireccion: solicitud.redireccion, reto: solicitud.reto }) });
  }

  if (ruta === '/oauth/token' && peticion.method === 'POST') {
    const campos = new URLSearchParams(await leerTexto(peticion));
    const basica = /^Basic (.+)$/i.exec(peticion.headers.authorization ?? '')?.[1];
    const [idBasica, secretoBasica] = basica ? Buffer.from(basica, 'base64').toString().split(':').map(decodeURIComponent) : [];
    const id = idBasica ?? campos.get('client_id') ?? '';
    const cliente = await almacen.cliente(id);
    if (!cliente || !almacen.autenticaCliente(cliente, secretoBasica ?? campos.get('client_secret'))) return json(401, { error: 'invalid_client' });
    const recurso = campos.get('resource');
    if (recurso && recurso.replace(/\/$/, '') !== config.recurso) return json(400, { error: 'invalid_target' });

    const tokens = campos.get('grant_type') === 'authorization_code'
      ? await almacen.canjearCodigo({ cliente: id, codigo: campos.get('code') ?? '', redireccion: campos.get('redirect_uri') ?? '', verificador: campos.get('code_verifier') ?? '' })
      : campos.get('grant_type') === 'refresh_token'
        ? await almacen.renovar({ cliente: id, renovacion: campos.get('refresh_token') ?? '' })
        : undefined;
    if (tokens === undefined) return json(400, { error: 'unsupported_grant_type' });
    return tokens ? json(200, tokens) : json(400, { error: 'invalid_grant' });
  }
  return false;
}

function paginaConsentimiento(respuesta: ServerResponse, nombre: string, campos: URLSearchParams, error: string) {
  const ocultos = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'resource', 'scope', 'response_type']
    .map(campo => `<input type="hidden" name="${campo}" value="${escapar(campos.get(campo) ?? '')}">`).join('');
  return pagina(respuesta, error ? 401 : 200, `<h1>Conectar ${escapar(nombre)} a tu sistema</h1>
<p>Podrá leer tus novedades, cambiar tus fuentes y tus criterios y lanzar la rutina.</p>
${error ? `<p class="error">${escapar(error)}</p>` : ''}
<form method="post" action="/oauth/authorize">${ocultos}
<label>Tu clave del MCP<input type="password" name="clave" autocomplete="current-password" autofocus></label>
<button name="decision" value="autorizar">Autorizar</button>
<button name="decision" value="rechazar" class="secundario">Rechazar</button></form>`);
}

function pagina(respuesta: ServerResponse, estado: number, cuerpo: string) {
  respuesta.writeHead(estado, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'",
  });
  respuesta.end(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tu sistema</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem;line-height:1.5}label{display:block;margin:1.5rem 0}input{display:block;width:100%;padding:.6rem;margin-top:.4rem;font-size:1rem}button{padding:.6rem 1.2rem;font-size:1rem;margin-right:.5rem}.secundario{background:none;border:none;text-decoration:underline}.error{color:#b00020}</style>
${cuerpo}</html>`);
  return true;
}

export function escapar(texto: string) {
  return texto.replace(/[&<>"']/g, caracter => `&#${caracter.charCodeAt(0)};`);
}

export async function leerTexto(peticion: IncomingMessage) {
  let cuerpo = '';
  for await (const trozo of peticion) {
    cuerpo += trozo;
    if (cuerpo.length > 16_000) throw new Error('Demasiado grande');
  }
  return cuerpo;
}

async function leerJson(peticion: IncomingMessage): Promise<unknown> {
  try { return JSON.parse(await leerTexto(peticion)); }
  catch { return null; }
}
