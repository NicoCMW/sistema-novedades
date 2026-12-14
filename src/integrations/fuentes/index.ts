import { XMLParser } from 'fast-xml-parser';
import type { Fuente, Leido } from '../../modules/novedades/contracts.ts';

/**
 * Lee tus fuentes de la web. Entiende feeds RSS y Atom (blogs, newsletters, canales de YouTube) y, si le das
 * la página normal, busca su feed dentro.
 */
export type Lector = {
  leer(fuente: Fuente): Promise<Leido[]>;
  titulo(url: string): Promise<string>;
};

const CABECERAS = { 'user-agent': 'sistema-novedades/1.0', accept: 'application/rss+xml, application/atom+xml, application/xml, text/html;q=0.9, */*;q=0.8' };

export function crearLector(opciones: { fetch?: typeof fetch; maxPorFuente?: number } = {}): Lector {
  const pedir = opciones.fetch ?? fetch;
  const max = opciones.maxPorFuente ?? 20;

  async function descargar(url: string) {
    const respuesta = await pedir(url, { headers: CABECERAS, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
    if (!respuesta.ok) throw new Error(`${url} ha respondido ${respuesta.status}`);
    return { texto: await respuesta.text(), tipo: respuesta.headers.get('content-type') ?? '', url: respuesta.url || url };
  }

  return {
    async leer(fuente) {
      let pagina = await descargar(fuente.url);
      if (!esFeed(pagina.texto, pagina.tipo)) {
        const feed = buscarFeed(pagina.texto, pagina.url);
        if (!feed) throw new Error(`No encuentro el feed de ${fuente.url}. Busca su enlace RSS y ponlo en config/fuentes.md`);
        pagina = await descargar(feed);
      }
      return leerFeed(pagina.texto, pagina.url).slice(0, max);
    },
    async titulo(url) {
      const { texto } = await descargar(url);
      const encontrado = texto.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1]
        ?? texto.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
      return encontrado ? limpiar(encontrado) : url;
    },
  };
}

export function esFeed(texto: string, tipo = '') {
  return /(rss|atom)\+xml|\/xml/.test(tipo) || /^\s*(<\?xml|<rss|<feed|<rdf:RDF)/i.test(texto);
}

export function buscarFeed(html: string, base: string): string | null {
  for (const etiqueta of html.match(/<link\b[^>]*>/gi) ?? []) {
    const atributo = (nombre: string) => etiqueta.match(new RegExp(`${nombre}=["']([^"']+)["']`, 'i'))?.[1];
    if (/alternate/i.test(atributo('rel') ?? '') && /(rss|atom)\+xml/i.test(atributo('type') ?? '')) {
      const href = atributo('href');
      if (href) return new URL(href.replace(/&amp;/g, '&'), base).toString();
    }
  }
  return null;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  isArray: nombre => ['item', 'entry', 'link'].includes(nombre),
});

export function leerFeed(xml: string, base: string): Leido[] {
  const documento = parser.parse(xml);
  const rss: any[] = documento.rss?.channel?.item ?? documento['rdf:RDF']?.item ?? [];
  const atom: any[] = documento.feed?.entry ?? [];
  const leidas = [
    ...rss.map(item => ({
      titulo: texto(item.title),
      enlace: texto(item.link) || texto(item.guid),
      fecha: texto(item.pubDate) || texto(item['dc:date']),
      resumen: texto(item.description) || texto(item['content:encoded']),
    })),
    ...atom.map(entrada => {
      const enlaces: any[] = entrada.link ?? [];
      const enlace = enlaces.find(link => !link['@_rel'] || link['@_rel'] === 'alternate') ?? enlaces[0];
      return {
        titulo: texto(entrada.title),
        enlace: enlace?.['@_href'] ?? '',
        fecha: texto(entrada.published) || texto(entrada.updated),
        resumen: texto(entrada.summary) || texto(entrada.content) || texto(entrada['media:group']?.['media:description']),
      };
    }),
  ];
  return leidas.flatMap(({ titulo, enlace, fecha, resumen }) => {
    let url: string;
    try { url = new URL(enlace, base).toString(); }
    catch { return []; }
    const publicada = fecha && !Number.isNaN(Date.parse(fecha)) ? new Date(fecha).toISOString() : null;
    return [{ titulo: limpiar(titulo) || url, url, publicada, resumen: limpiar(resumen).slice(0, 400) }];
  });
}

function texto(valor: unknown): string {
  if (valor === undefined || valor === null) return '';
  if (Array.isArray(valor)) return texto(valor[0]);
  if (typeof valor === 'object') return texto((valor as Record<string, unknown>)['#text']);
  return String(valor);
}

function limpiar(html: string) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
