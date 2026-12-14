import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buscarFeed, crearLector, leerFeed } from '../src/integrations/fuentes/index.ts';
import { idDe, leerFuentes } from '../src/modules/novedades/index.ts';

const fixture = (nombre: string) => readFile(new URL(`./fixtures/${nombre}`, import.meta.url), 'utf8');

test('lee un canal de YouTube (Atom)', async () => {
  const [video] = leerFeed(await fixture('youtube.xml'), 'https://www.youtube.com/feeds/videos.xml');
  assert.deepEqual(video, {
    titulo: 'Claude ya programa tareas solo',
    url: 'https://www.youtube.com/watch?v=abc123',
    publicada: '2026-12-13T09:00:00.000Z',
    resumen: 'Te enseño las tareas programadas & cómo usarlas.',
  });
});

test('lee un blog (RSS), resuelve enlaces relativos y limpia el HTML', async () => {
  const leidas = leerFeed(await fixture('blog.xml'), 'https://blog.example.com/feed');
  assert.equal(leidas[0]!.url, 'https://blog.example.com/precios');
  assert.equal(leidas[0]!.resumen, 'El plan Plus cambia.');
  assert.equal(leidas[1]!.publicada, null);
});

test('encuentra el feed dentro de una página normal', async () => {
  const html = '<html><head><link rel="alternate" type="application/rss+xml" title="RSS" href="/feed.xml"></head></html>';
  assert.equal(buscarFeed(html, 'https://web.example.com/blog'), 'https://web.example.com/feed.xml');
  const paginas: Record<string, Response> = {
    'https://web.example.com/blog': new Response(html, { headers: { 'content-type': 'text/html' } }),
    'https://web.example.com/feed.xml': new Response(await fixture('blog.xml'), { headers: { 'content-type': 'application/rss+xml' } }),
  };
  const lector = crearLector({ fetch: async url => paginas[String(url)]! });
  assert.equal((await lector.leer({ nombre: 'Web', url: 'https://web.example.com/blog' })).length, 2);
});

test('config/fuentes.md: una fuente por línea, con o sin nombre', async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'fuentes-'));
  await mkdir(join(raiz, 'config'));
  await writeFile(join(raiz, 'config', 'fuentes.md'), '# Mis fuentes\n\nTexto suelto.\n- Mi blog: https://blog.example.com/feed\n- https://otro.example.com/rss\n');
  assert.deepEqual(await leerFuentes(raiz), [
    { nombre: 'Mi blog', url: 'https://blog.example.com/feed' },
    { nombre: 'otro.example.com', url: 'https://otro.example.com/rss' },
  ]);
});

test('el mismo enlace desde dos fuentes es la misma novedad', () => {
  assert.equal(idDe('https://openai.com/index/meet-skydive'), idDe('https://openai.com/index/meet-skydive/?utm_source=hn#top'));
  assert.notEqual(idDe('https://openai.com/index/a'), idDe('https://openai.com/index/b'));
});
