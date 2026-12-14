import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { escribirJson } from '../../runtime/engine.ts';

/**
 * Las conexiones al MCP con OAuth. Claude se registra solo, la persona lo autoriza con su clave
 * y recibe un token. Solo se guardan huellas (hashes) de los tokens, nunca los tokens.
 * Todo vive en datos/oauth.json.
 */

const VIDA_CODIGO = 5 * 60_000;
const VIDA_ACCESO = 60 * 60_000;
const VIDA_RENOVACION = 30 * 24 * 60 * 60_000;

const almacenSchema = z.object({
  clientes: z.array(z.object({
    id: z.string(), secreto: z.string().nullable(), nombre: z.string(), redirecciones: z.array(z.string()), creado: z.string(),
  })),
  codigos: z.array(z.object({
    huella: z.string(), cliente: z.string(), redireccion: z.string(), reto: z.string(), caduca: z.number(),
  })),
  tokens: z.array(z.object({
    acceso: z.string(), renovacion: z.string(), cliente: z.string(), caducaAcceso: z.number(), caducaRenovacion: z.number(),
  })),
});
type Almacen = z.infer<typeof almacenSchema>;
export type Cliente = Almacen['clientes'][number];

const aleatorio = () => randomBytes(32).toString('base64url');
const huella = (valor: string) => createHash('sha256').update(valor).digest('base64url');

export function iguales(a: string, b: string) {
  const izquierda = Buffer.from(a);
  const derecha = Buffer.from(b);
  return izquierda.length === derecha.length && timingSafeEqual(izquierda, derecha);
}

/** Desde dónde puede volver una autorización: Claude (web, escritorio y móvil), ChatGPT y programas en este mismo ordenador. */
export function redireccionPermitida(url: string) {
  try {
    const destino = new URL(url);
    if (['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback', 'https://chatgpt.com/connector_platform_oauth_redirect']
      .includes(destino.origin + destino.pathname)) return true;
    return destino.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(destino.hostname);
  } catch { return false; }
}

export function crearAlmacenOAuth(datos: string) {
  const archivo = join(datos, 'oauth.json');
  let cola: Promise<unknown> = Promise.resolve();

  async function leer(): Promise<Almacen> {
    try { return almacenSchema.parse(JSON.parse(await readFile(archivo, 'utf8'))); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { clientes: [], codigos: [], tokens: [] };
      throw error;
    }
  }

  /** Lee, cambia y guarda de una en una, para que dos peticiones a la vez no se pisen. */
  function cambiar<T>(accion: (almacen: Almacen, ahora: number) => T): Promise<T> {
    const siguiente = cola.then(async () => {
      const almacen = await leer();
      const ahora = Date.now();
      almacen.codigos = almacen.codigos.filter(codigo => codigo.caduca > ahora);
      almacen.tokens = almacen.tokens.filter(token => token.caducaRenovacion > ahora);
      const resultado = accion(almacen, ahora);
      await escribirJson(archivo, almacen);
      return resultado;
    });
    cola = siguiente.catch(() => {});
    return siguiente;
  }

  function emitir(almacen: Almacen, cliente: string, ahora: number) {
    const acceso = aleatorio();
    const renovacion = aleatorio();
    almacen.tokens.push({ acceso: huella(acceso), renovacion: huella(renovacion), cliente, caducaAcceso: ahora + VIDA_ACCESO, caducaRenovacion: ahora + VIDA_RENOVACION });
    return { access_token: acceso, token_type: 'Bearer', expires_in: VIDA_ACCESO / 1000, refresh_token: renovacion, scope: 'novedades' };
  }

  return {
    async cliente(id: string): Promise<Cliente | null> {
      return (await leer()).clientes.find(cliente => cliente.id === id) ?? null;
    },

    /** Registro automático de un cliente (lo hace Claude al añadir el conector). */
    registrar(entrada: { nombre: string; redirecciones: string[]; conSecreto: boolean }) {
      return cambiar(almacen => {
        const id = aleatorio();
        const secreto = entrada.conSecreto ? aleatorio() : null;
        almacen.clientes.push({ id, secreto: secreto && huella(secreto), nombre: entrada.nombre, redirecciones: entrada.redirecciones, creado: new Date().toISOString() });
        return { id, secreto };
      });
    },

    autenticaCliente(cliente: Cliente, secreto: string | null) {
      return cliente.secreto === null || (secreto !== null && iguales(huella(secreto), cliente.secreto));
    },

    crearCodigo(entrada: { cliente: string; redireccion: string; reto: string }) {
      return cambiar((almacen, ahora) => {
        const codigo = aleatorio();
        almacen.codigos.push({ huella: huella(codigo), cliente: entrada.cliente, redireccion: entrada.redireccion, reto: entrada.reto, caduca: ahora + VIDA_CODIGO });
        return codigo;
      });
    },

    /** Cambia un código por tokens. El código solo vale una vez y solo con el verificador PKCE que corresponde a su reto. */
    canjearCodigo(entrada: { cliente: string; codigo: string; redireccion: string; verificador: string }) {
      return cambiar((almacen, ahora) => {
        const indice = almacen.codigos.findIndex(codigo => codigo.huella === huella(entrada.codigo));
        if (indice === -1) return null;
        const [codigo] = almacen.codigos.splice(indice, 1);
        if (codigo!.cliente !== entrada.cliente || codigo!.redireccion !== entrada.redireccion || huella(entrada.verificador) !== codigo!.reto) return null;
        return emitir(almacen, entrada.cliente, ahora);
      });
    },

    /** Renueva los tokens. El de renovación antiguo deja de valer. */
    renovar(entrada: { cliente: string; renovacion: string }) {
      return cambiar((almacen, ahora) => {
        const indice = almacen.tokens.findIndex(token => token.renovacion === huella(entrada.renovacion) && token.cliente === entrada.cliente);
        if (indice === -1) return null;
        almacen.tokens.splice(indice, 1);
        return emitir(almacen, entrada.cliente, ahora);
      });
    },

    async accesoValido(token: string): Promise<boolean> {
      const ahora = Date.now();
      return (await leer()).tokens.some(guardado => guardado.acceso === huella(token) && guardado.caducaAcceso > ahora);
    },
  };
}

export type AlmacenOAuth = ReturnType<typeof crearAlmacenOAuth>;
