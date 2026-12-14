/**
 * El aviso al móvil, con ntfy: una app gratis (Android e iPhone) que recibe lo que se publica en un tema.
 * Tu tema es como una contraseña: quien lo sepa puede leer tus avisos, así que invéntalo largo.
 */
export type Aviso = {
  enviar(mensaje: { titulo: string; texto: string; enlace?: string }): Promise<void>;
};

export function crearAvisoNtfy(opciones: { servidor: string; tema: string; fetch?: typeof fetch }): Aviso {
  const pedir = opciones.fetch ?? fetch;
  return {
    async enviar({ titulo, texto, enlace }) {
      const respuesta = await pedir(opciones.servidor, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: opciones.tema, title: titulo, message: texto, tags: ['newspaper'], ...(enlace && { click: enlace }) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!respuesta.ok) throw new Error(`ntfy ha respondido ${respuesta.status}: ${await respuesta.text()}`);
    },
  };
}
