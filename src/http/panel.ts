import { createHmac } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ultimasEjecuciones } from '../runtime/engine.ts';
import type { Sistema } from '../runtime/workflow.ts';
import { diaLocal } from '../runtime/tiempo.ts';
import { schedules } from '../schedules/registry.ts';
import { leerCriterios, leerFuentes, todas } from '../modules/novedades/index.ts';
import type { Novedad } from '../modules/novedades/contracts.ts';
import { iguales } from '../modules/mcp-oauth/index.ts';
import { escapar, leerTexto } from './oauth.ts';

/**
 * El panel: una página para ver tu sistema en el navegador (novedades, fuentes y criterios).
 * Solo enseña. Para cambiar algo se le pide a tu Claude por el MCP, que es por donde pasan los cambios.
 * Se entra con la misma clave del MCP (MCP_CLAVE).
 */
export type ConfigPanel = { clave: string; seguro: boolean; env: NodeJS.ProcessEnv };

export function configPanel(env: NodeJS.ProcessEnv): ConfigPanel | null {
  const clave = env.MCP_CLAVE?.trim();
  if (!clave || clave.length < 12) return null;
  return { clave, seguro: env.MCP_URL_PUBLICA?.trim().startsWith('https://') ?? false, env };
}

const RUTAS = new Set(['/', '/novedades', '/fuentes', '/criterios', '/entrar', '/salir']);
const COOKIE = 'panel';
const fallos = { veces: 0, desde: 0 };

/** La cookie es una firma de la clave: si cambias MCP_CLAVE, se cierran todas las sesiones. */
const firma = (clave: string) => createHmac('sha256', clave).update('panel-v1').digest('base64url');

export async function atenderPanel(peticion: IncomingMessage, respuesta: ServerResponse, sistema: Sistema, config: ConfigPanel): Promise<boolean> {
  const url = new URL(peticion.url ?? '/', 'http://sistema');
  const ruta = url.pathname;
  if (!RUTAS.has(ruta)) return false;
  const ir = (destino: string, cookie?: string) => {
    respuesta.writeHead(303, { location: destino, 'cache-control': 'no-store', ...(cookie && { 'set-cookie': cookie }) });
    respuesta.end();
    return true;
  };
  const atributos = `Path=/; HttpOnly; SameSite=Lax${config.seguro ? '; Secure' : ''}`;

  if (ruta === '/entrar') {
    if (peticion.method === 'GET') return html(respuesta, 200, 'Entrar', paginaEntrar(''));
    if (peticion.method !== 'POST') return false;
    if (Date.now() - fallos.desde > 15 * 60_000) Object.assign(fallos, { veces: 0, desde: Date.now() });
    if (fallos.veces >= 10) return html(respuesta, 429, 'Entrar', paginaEntrar('Demasiados intentos. Espera un cuarto de hora.'));
    if (!iguales(new URLSearchParams(await leerTexto(peticion)).get('clave') ?? '', config.clave)) {
      fallos.veces++;
      return html(respuesta, 401, 'Entrar', paginaEntrar('La clave no es correcta.'));
    }
    return ir('/novedades', `${COOKIE}=${firma(config.clave)}; Max-Age=${30 * 86_400}; ${atributos}`);
  }
  if (ruta === '/salir' && peticion.method === 'POST') return ir('/entrar', `${COOKIE}=; Max-Age=0; ${atributos}`);
  if (peticion.method !== 'GET') return false;

  const cookie = (peticion.headers.cookie ?? '').split(';').map(parte => parte.trim().split('=')).find(([nombre]) => nombre === COOKIE)?.[1] ?? '';
  if (!iguales(cookie, firma(config.clave))) return ir('/entrar');
  if (ruta === '/') return ir('/novedades');

  const [novedades, fuentes, ultima] = await Promise.all([todas(sistema.datos), leerFuentes(sistema.raiz), ultimasEjecuciones(sistema.datos, 1)]);
  const marco = { fuentes: fuentes.length, estado: estado(sistema, config.env, ultima[0]) };
  if (ruta === '/fuentes') return html(respuesta, 200, 'Fuentes', pagina('fuentes', marco, paginaFuentes(fuentes, novedades)));
  if (ruta === '/criterios') return html(respuesta, 200, 'Criterios', pagina('criterios', marco, paginaCriterios(await leerCriterios(sistema.raiz))));
  return html(respuesta, 200, 'Novedades', pagina('novedades', marco, paginaNovedades(sistema, novedades, url.searchParams)));
}

// ——— Páginas ———

type Seccion = 'novedades' | 'fuentes' | 'criterios';

function pagina(activa: Seccion, marco: { fuentes: number; estado: string }, contenido: string) {
  const pestana = (id: Seccion, texto: string, cuenta?: number) =>
    `<a href="/${id}"${id === activa ? ' aria-current="page"' : ''}>${texto}${cuenta === undefined ? '' : `<span>${cuenta}</span>`}</a>`;
  return `<header class="top"><span class="marca"><i></i>Mi sistema</span>
<form method="post" action="/salir"><button class="enlace">Salir</button></form></header>
<main class="pagina">
<h1>${{ novedades: 'Novedades', fuentes: 'Fuentes', criterios: 'Criterios' }[activa]}</h1>
<p class="estado">${marco.estado}</p>
<nav class="tabs" aria-label="Secciones">${pestana('novedades', 'Novedades')}${pestana('fuentes', 'Fuentes', marco.fuentes)}${pestana('criterios', 'Criterios')}</nav>
${contenido}
</main>`;
}

function paginaNovedades(sistema: Sistema, novedades: Novedad[], parametros: URLSearchParams) {
  const dias = [...new Set(novedades.map(novedad => novedad.dia))].sort().reverse();
  const hoy = diaLocal(new Date(), sistema.zona);
  const pedido = parametros.get('dia') ?? '';
  const dia = dias.includes(pedido) ? pedido : dias.includes(hoy) ? hoy : dias[0] ?? hoy;
  const ver = ['pasan', 'no-pasan', 'todas'].includes(parametros.get('ver') ?? '') ? parametros.get('ver')! : 'pasan';

  const delDia = novedades.filter(novedad => novedad.dia === dia);
  const pasan = delDia.filter(novedad => novedad.veredicto?.pasa);
  const noPasan = delDia.filter(novedad => novedad.veredicto && !novedad.veredicto.pasa);
  const mostradas = (ver === 'pasan' ? pasan : ver === 'no-pasan' ? noPasan : delDia)
    .toSorted((a, b) => Number(Boolean(b.veredicto?.pasa)) - Number(Boolean(a.veredicto?.pasa)) || (b.publicada ?? '').localeCompare(a.publicada ?? ''));

  const enlace = (cambios: Record<string, string>) => `/novedades?${new URLSearchParams({ dia, ver, ...cambios })}`;
  const posicion = dias.indexOf(dia);
  const anterior = dias[posicion + 1];
  const siguiente = posicion > 0 ? dias[posicion - 1] : undefined;
  const segmento = (id: string, texto: string, cuenta: number) =>
    `<a href="${escapar(enlace({ ver: id }))}"${id === ver ? ' aria-current="true"' : ''}>${texto}<span>${cuenta}</span></a>`;
  const fecha = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${dia}T12:00:00Z`));

  return `<div class="barra">
<div class="dia">${anterior ? `<a href="${escapar(enlace({ dia: anterior }))}" aria-label="Día anterior">‹</a>` : '<span>‹</span>'}
<strong>${dia === hoy ? 'Hoy, ' : ''}${escapar(fecha)}</strong>
${siguiente ? `<a href="${escapar(enlace({ dia: siguiente }))}" aria-label="Día siguiente">›</a>` : '<span>›</span>'}</div>
<nav class="segmentos" aria-label="Qué novedades ver">${segmento('pasan', 'Pasan', pasan.length)}${segmento('no-pasan', 'No pasan', noPasan.length)}${segmento('todas', 'Todas', delDia.length)}</nav>
</div>
${delDia.length === 0 ? '<div class="vacio"><h2>Todavía no hay novedades de este día</h2><p>Llegan cuando pasa la rutina. Si no quieres esperar, pídele a tu Claude «lánzalo ahora».</p></div>'
    : `<p class="cuenta">${pasan.length} de ${delDia.length} han pasado tu filtro.</p>
${mostradas.length ? `<ul class="mosaico">${mostradas.map(novedad => ficha(novedad, sistema.zona)).join('')}</ul>` : '<div class="vacio"><p>Nada en este apartado.</p></div>'}`}`;
}

function ficha(novedad: Novedad, zona: string) {
  const video = idVideo(novedad.url);
  const estado = !novedad.veredicto ? '<span class="pastilla">Sin filtrar</span>'
    : novedad.veredicto.pasa ? '<span class="pastilla" data-tono="bien">Pasa</span>' : '<span class="pastilla">No pasa</span>';
  const cuando = novedad.publicada
    ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zona }).format(new Date(novedad.publicada))
    : '';
  // Sin enlaces ni la mecánica de algunos feeds (Hacker News manda «Article URL: … Comments URL: …»).
  const resumen = novedad.resumen.replace(/https?:\/\/\S+/g, '').replace(/\b(Article URL|Comments URL|Points|# Comments):/g, '').replace(/\s+/g, ' ').trim();
  return `<li class="ficha"${novedad.veredicto?.pasa ? ' data-pasa' : ''}><a href="${escapar(enlaceSeguro(novedad.url))}" target="_blank" rel="noopener noreferrer">
${video ? `<img src="https://i.ytimg.com/vi/${video}/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
${fuente(novedad.fuente, [tipo(novedad.url), cuando].filter(Boolean).join(' · '))}
<p class="titulo">${escapar(novedad.titulo)}</p>
${resumen.length > 20 && !video ? `<p class="extracto">${escapar(resumen.slice(0, 280))}</p>` : ''}
<div class="pie">${estado}</div>
${novedad.veredicto ? `<p class="motivo">${escapar(novedad.veredicto.motivo)}</p>` : ''}
</a></li>`;
}

function paginaFuentes(fuentes: { nombre: string; url: string }[], novedades: Novedad[]) {
  const desde = Date.now() - 7 * 86_400_000;
  const recientes = novedades.filter(novedad => Date.parse(novedad.recogida) >= desde);
  return `<ul class="fuentes">${fuentes.map(({ nombre, url }) => {
    const suyas = recientes.filter(novedad => novedad.fuente === nombre);
    const pasan = suyas.filter(novedad => novedad.veredicto?.pasa).length;
    return `<li><a href="${escapar(enlaceSeguro(url))}" target="_blank" rel="noopener noreferrer">
${fuente(nombre, tipo(url))}
<p>${suyas.length ? `${suyas.length} ${suyas.length === 1 ? 'novedad' : 'novedades'} en 7 días · <b>${pasan} ${pasan === 1 ? 'pasa' : 'pasan'}</b>` : 'Nada nuevo en 7 días'}</p>
</a></li>`;
  }).join('')}</ul>
<p class="nota">Para añadir o quitar una fuente, díselo a tu Claude: «añade este canal a mis fuentes».</p>`;
}

function paginaCriterios(texto: string) {
  const bloques: string[] = [];
  let lista: string[] = [];
  const cerrar = () => { if (lista.length) bloques.push(`<ul>${lista.join('')}</ul>`); lista = []; };
  for (const linea of texto.split('\n').map(linea => linea.trim())) {
    const punto = /^[-*]\s+(.*)$/.exec(linea);
    if (punto) { lista.push(`<li>${escapar(punto[1]!)}</li>`); continue; }
    cerrar();
    if (!linea) continue;
    const titulo = /^(#{1,3})\s+(.*)$/.exec(linea);
    bloques.push(titulo ? `<h${titulo[1]!.length + 1}>${escapar(titulo[2]!)}</h${titulo[1]!.length + 1}>` : `<p>${escapar(linea)}</p>`);
  }
  cerrar();
  return `<article class="criterios">${bloques.join('\n')}</article>
<p class="nota">Claude lee esto cada mañana para decidir qué pasa. Para cambiarlo, díselo a tu Claude: «quiero que deje pasar menos cosas de programación».</p>`;
}

function paginaEntrar(error: string) {
  return `<main class="entrar"><span class="marca"><i></i>Mi sistema</span>
<h1>Entra en tu sistema</h1>
<p>Es la misma clave que escribiste al conectar tu Claude.</p>
${error ? `<p class="error" role="alert">${escapar(error)}</p>` : ''}
<form method="post" action="/entrar"><label>Tu clave<input type="password" name="clave" autocomplete="current-password" required autofocus></label>
<button>Entrar</button></form></main>`;
}

// ——— Piezas ———

function estado(sistema: Sistema, env: NodeJS.ProcessEnv, ultima?: { empezo: string; estado: string }) {
  const hora = (cron: string) => { const [minuto, horas] = cron.split(' '); return `${horas}:${minuto!.padStart(2, '0')}`; };
  let rutina = '';
  try { rutina = `La rutina pasa cada día a las ${hora(schedules[0]!.configurar(env).cron)}.`; } catch { /* sin hora válida no se dice */ }
  if (!ultima) return `${rutina} Todavía no ha pasado ninguna vez.`;
  const cuando = new Intl.DateTimeFormat('es-ES', { timeZone: sistema.zona, weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(ultima.empezo));
  const como = ultima.estado === 'completada' ? '' : ` (${escapar(ultima.estado)})`;
  return `${rutina} La última vuelta fue el ${cuando}${como}.`;
}

/** Quién lo publica: una inicial con un color fijo por fuente, sin pedir nada a webs de fuera. */
function fuente(nombre: string, detalle: string) {
  let semilla = 0;
  for (const letra of nombre) semilla = (semilla * 31 + letra.charCodeAt(0)) % 360;
  return `<span class="fuente"><span class="cara" style="--tono:${semilla}">${escapar(nombre.trim().charAt(0).toUpperCase() || '·')}</span>
<span><b>${escapar(nombre)}</b><small>${escapar(detalle)}</small></span></span>`;
}

function tipo(url: string) {
  const { hostname } = new URL(url);
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(hostname)) return 'YouTube';
  return hostname.replace(/^www\./, '');
}

function idVideo(url: string) {
  return /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{6,20})/.exec(url)?.[1] ?? null;
}

const enlaceSeguro = (url: string) => /^https?:\/\//i.test(url) ? url : '#';

function html(respuesta: ServerResponse, estado: number, titulo: string, cuerpo: string) {
  respuesta.writeHead(estado, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https://i.ytimg.com; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  });
  respuesta.end(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapar(titulo)} · Mi sistema</title><style>${ESTILO}</style>${cuerpo}</html>`);
  return true;
}

const ESTILO = `
:root{--fondo:#f8f8f6;--panel:#efefec;--texto:#1d1d1b;--suave:#5f5f5a;--tenue:#8a8a83;--linea:#e4e4df;--bien:#2f8a63;--bien-fondo:#e6f2eb;--bien-texto:#275c45;--error:#b42318}
*{box-sizing:border-box}body{margin:0;background:var(--fondo);color:var(--texto);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}h1,h2,h3,h4,p{margin:0}
.marca{display:inline-flex;align-items:center;gap:9px;font-weight:600;letter-spacing:-.01em}.marca i{width:10px;height:10px;border-radius:50%;background:var(--bien);box-shadow:0 0 0 4px var(--bien-fondo)}
.top{display:flex;align-items:center;justify-content:space-between;padding:14px 28px;border-bottom:1px solid var(--linea);background:#fff}
.enlace{border:0;background:none;color:var(--suave);font:inherit;font-size:13.5px;cursor:pointer}.enlace:hover{color:var(--texto)}
.pagina{max-width:1240px;margin:0 auto;padding:30px 28px 60px}
.pagina h1{font-size:26px;font-weight:620;letter-spacing:-.03em;line-height:1.15}
.estado{margin-top:6px;color:var(--suave);font-size:13.5px}
.tabs{display:flex;gap:22px;margin:18px 0 22px;border-bottom:1px solid var(--linea)}
.tabs a{display:inline-flex;gap:7px;align-items:center;padding:10px 0 12px;color:var(--suave);font-size:14px;border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs a:hover{color:var(--texto)}.tabs a[aria-current]{color:var(--texto);font-weight:560;border-color:var(--texto)}
.tabs span,.segmentos span{color:var(--tenue);font-size:12px;font-variant-numeric:tabular-nums}
.barra{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:14px}
.dia{display:flex;align-items:center;gap:10px}.dia strong{font-size:15px;font-weight:580;text-transform:none}
.dia a,.dia span{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;font-size:18px;color:var(--suave)}.dia span{opacity:.35}.dia a:hover{background:var(--panel);color:var(--texto)}
.segmentos{display:flex;padding:3px;border-radius:10px;background:var(--panel)}
.segmentos a{display:inline-flex;gap:7px;align-items:center;padding:5px 12px;border-radius:7px;font-size:13px;color:var(--suave)}
.segmentos a[aria-current]{background:#fff;color:var(--texto);font-weight:550;box-shadow:0 1px 2px rgb(0 0 0/9%),0 0 0 1px rgb(0 0 0/3%)}
.cuenta{margin-bottom:16px;color:var(--suave);font-size:13.5px}
.mosaico{columns:280px 4;column-gap:12px;margin:0;padding:0;list-style:none}
.ficha{break-inside:avoid;margin-bottom:12px;border-radius:16px;background:#fff;box-shadow:0 0 0 1px rgb(0 0 0/5%);overflow:hidden;transition:box-shadow .24s,transform .24s cubic-bezier(.2,.8,.2,1)}
.ficha:hover{box-shadow:0 0 0 1px rgb(0 0 0/7%),0 14px 34px rgb(0 0 0/9%);transform:translateY(-2px)}
.ficha>a{display:block;padding-bottom:14px}.ficha img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#ececea}
.fuente{display:flex;align-items:center;gap:10px;padding:14px 16px 0}.fuente b{display:block;font-size:13.5px;font-weight:600;line-height:1.25}.fuente small{display:block;color:var(--tenue);font-size:12px}
.cara{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:50%;background:hsl(var(--tono) 32% 90%);color:hsl(var(--tono) 35% 30%);font-weight:650;font-size:14px}
.titulo{padding:12px 16px 0;font-size:15px;font-weight:580;line-height:1.38;letter-spacing:-.01em;overflow-wrap:anywhere}
.extracto{padding:6px 16px 0;color:var(--suave);font-size:13px;line-height:1.45;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.pie{padding:12px 16px 0}
.pastilla{display:inline-flex;align-items:center;gap:6px;padding:2px 9px 2px 8px;border-radius:999px;background:var(--panel);color:var(--suave);font-size:12px;font-weight:520}
.pastilla::before{content:"";width:6px;height:6px;border-radius:50%;background:#b3b3ae}.pastilla[data-tono=bien]{background:var(--bien-fondo);color:var(--bien-texto)}.pastilla[data-tono=bien]::before{background:var(--bien)}
.motivo{padding:8px 16px 0;color:var(--suave);font-size:13px;line-height:1.45}
.vacio{padding:56px 20px;border-radius:16px;background:#fff;box-shadow:0 0 0 1px rgb(0 0 0/5%);text-align:center;color:var(--suave)}.vacio h2{margin-bottom:6px;color:var(--texto);font-size:17px;font-weight:600}
.fuentes{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin:0;padding:0;list-style:none}
.fuentes li{border-radius:16px;background:#fff;box-shadow:0 0 0 1px rgb(0 0 0/5%);transition:box-shadow .24s}.fuentes li:hover{box-shadow:0 0 0 1px rgb(0 0 0/7%),0 10px 26px rgb(0 0 0/7%)}
.fuentes a{display:block;padding-bottom:16px}.fuentes p{padding:12px 16px 0;color:var(--suave);font-size:13px}.fuentes p b{color:var(--bien-texto);font-weight:560}
.criterios{max-width:680px;padding:26px 30px;border-radius:16px;background:#fff;box-shadow:0 0 0 1px rgb(0 0 0/5%)}
.criterios h2{font-size:19px;font-weight:620;letter-spacing:-.02em;margin-bottom:8px}.criterios h3{margin:22px 0 6px;font-size:15px;font-weight:620}
.criterios p{color:var(--suave);margin:6px 0}.criterios ul{margin:6px 0;padding-left:20px}.criterios li{margin:4px 0}
.nota{margin-top:18px;color:var(--tenue);font-size:13px}
.entrar{max-width:380px;margin:12vh auto;padding:0 20px}.entrar h1{margin:28px 0 6px;font-size:24px;font-weight:620;letter-spacing:-.03em}.entrar>p{color:var(--suave)}
.entrar label{display:block;margin:22px 0 14px;font-size:13.5px;font-weight:550}
.entrar input{display:block;width:100%;margin-top:7px;padding:11px 13px;border:0;border-radius:11px;background:#fff;box-shadow:0 0 0 1px rgb(0 0 0/12%);font:inherit;outline:none}
.entrar input:focus{box-shadow:0 0 0 2px var(--texto)}
.entrar button{width:100%;padding:11px;border:0;border-radius:11px;background:var(--texto);color:#fff;font:inherit;font-weight:560;cursor:pointer}
.error{margin-top:14px;padding:10px 13px;border-radius:11px;background:#fdecea;color:var(--error);font-size:13.5px}
@media (max-width:640px){.top,.pagina{padding-inline:16px}.barra{align-items:flex-start;flex-direction:column}}
`;
