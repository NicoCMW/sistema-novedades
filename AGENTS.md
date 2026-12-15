# Cómo se trabaja en este sistema

Lee esto antes de cambiar nada. Vale para Claude, para Codex o para cualquier IA que trabaje aquí.

Es un sistema que trabaja sin su dueño. Cada mañana recoge las novedades de sus fuentes, Claude las filtra con sus criterios y le avisa al móvil. Lo que hace solo es leer, filtrar y preparar. Enviar, publicar o cobrar siempre se le pregunta.

## El mapa

```
ENTRADAS                      EL SISTEMA (este servidor)                  TÚ
rutinas  (src/schedules/)  →  workflows (src/workflows/)               →  el aviso al móvil
webhooks (src/webhooks/)   →    usan modules/ e integrations/          ←→ Claude, por el MCP (src/http/mcp.ts)
                              y dejan todo en datos/
```

Hay dos Claude. El de dentro del servidor trabaja sin la persona: filtra cada mañana (`src/integrations/claude/`). El de fuera es el Claude normal de la persona (web, escritorio o móvil): habla con el sistema por el MCP para ver las novedades, buscarlas o cambiar fuentes y criterios.

| Carpeta | Qué hay |
| --- | --- |
| `config/` | Lo que decide la persona: `fuentes.md` (qué lee) y `criterios.md` (qué le importa). Son texto normal. |
| `src/schedules/registry.ts` | Las rutinas: qué workflow se lanza solo y cuándo (formato cron). |
| `src/webhooks/registry.ts` | Los webhooks: qué workflow se lanza cuando otra aplicación avisa, y cómo se comprueba que el aviso es de verdad. |
| `src/workflows/` | Una carpeta por automatización, con `schema.ts` (qué recibe y qué devuelve) y `workflow.ts` (los pasos en orden). Si un paso se complica, va a `steps.ts`. Todas se apuntan en `src/workflows/registry.ts`. |
| `src/modules/` | Las reglas y los datos de cada tema. `novedades/` guarda, deduplica y resume. |
| `src/integrations/` | Lo de fuera: `fuentes/` (feeds), `claude/` (la IA que filtra), `aviso/` (el móvil). Si un día se cambia de IA, se cambia `claude/` y nada más. |
| `src/runtime/` | El motor: ejecuta los workflows de uno en uno, apunta cada ejecución y reintenta lo que habla con fuera. |
| `src/http/` | El servidor: `/salud`, los webhooks, el MCP (`mcp.ts`, con sus herramientas), su OAuth (`oauth.ts`) y el panel (`panel.ts`), una página para ver novedades, fuentes y criterios en el navegador. El panel solo enseña: los cambios se piden a Claude por el MCP. |
| `src/modules/mcp-oauth/` | Las conexiones autorizadas al MCP. Solo guarda huellas de los tokens. |
| `src/cli/` | Los comandos `npm start`, `npm run ahora` y `npm run estado`. |
| `datos/` | Lo que escribe el sistema. Son de la persona: `novedades.json`, `resumenes/AAAA-MM-DD.md`, `ejecuciones/` y `oauth.json`. No va a GitHub. |
| `tests/` | Las pruebas. Usan una web, un Claude y un móvil de mentira. |

## Reglas

- **Cada workflow tiene un eventId.** Si llega dos veces el mismo, la segunda no hace nada. Si falló, al repetirlo se reaprovechan los pasos que salieron bien.
- **`step` para lo de dentro y `external` para lo de fuera.** Todo lo que lee o escribe archivos va en un `step`. Todo lo que habla con una web, con Claude o con el móvil va en un `external`, que reintenta si falla. Así una ejecución se puede repetir sin hacer dos veces lo mismo.
- **Los workflows no llaman a otros: los encolan** con `enqueue`. La cadena de cada mañana es `recoger-novedades → filtrar-novedades → avisar-resumen`.
- **Una fuente caída no para las demás**, y lo que no se filtra un día se filtra en la vuelta siguiente.
- **Lo que sale del sistema hacia otra persona (un correo, una publicación, un cobro) nunca sale solo.** Se prepara, se avisa y se espera el sí del dueño.
- **Los datos se guardan en archivos que se pueden abrir.** Nada de formatos cerrados.

## Añadir algo

**Una rutina nueva** (algo que se hace solo a una hora):
1. Crea su workflow en `src/workflows/<nombre>/` con `schema.ts` y `workflow.ts`, copiando la forma de `recoger-novedades`.
2. Apúntalo en `src/workflows/registry.ts`.
3. Apunta la rutina en `src/schedules/registry.ts` con su cron y un eventId que no se repita en cada vuelta (por ejemplo, con el día).

**Un webhook nuevo** (algo que pasa cuando otra aplicación avisa, como un pago de Stripe):
1. Crea su workflow igual que arriba.
2. Apúntalo en `src/webhooks/registry.ts` con su `ruta`, su `verificar` (Stripe, por ejemplo, firma cada aviso y esa firma es la que se comprueba) y un eventId sacado del propio aviso, para que si llega dos veces no se procese dos veces.
3. Para que una aplicación de fuera llegue al webhook hace falta un dominio con HTTPS delante (Caddy lo pone solo). Mientras no lo haya, el servidor solo escucha dentro de la máquina (`HTTP_HOST=127.0.0.1`).

**Una herramienta nueva en el MCP** (algo más que la persona pueda pedir desde Claude): se añade en `src/http/mcp.ts` con `registerTool`, llamando a una operación de `src/modules/`, nunca escribiendo archivos desde ahí. Marca si solo lee (`soloLectura`) o cambia algo (`escritura`). Nada que envíe, publique o cobre sin una confirmación de la persona.

**Una integración nueva** (otra aplicación): va en `src/integrations/<nombre>/`, con un tipo que diga qué hace (como `FiltroIA` o `Aviso`), y se monta en `src/cli/sistema.ts`.

## Comprobar

Antes de dar algo por terminado:

```bash
npm run typecheck
npm test
npm run ahora
```

`npm test` incluye una conexión al MCP hecha igual que la hace Claude (registro, página de la clave, token y herramientas). `npm run ahora` lanza la rutina entera de verdad. `npm run estado` enseña qué se ha ejecutado y a qué hora. En el servidor, `systemctl status sistema-novedades` dice si está encendido y `journalctl -u sistema-novedades -n 50` enseña lo último que ha hecho.

## Cómo se construyó

Este sistema es una versión pequeña del que usa Nico en su negocio, con la misma estructura de carpetas. Se escribió con Claude Code siguiendo **pstack**, las skills de ingeniería de Lauren Tan (poteto): primero se decide la forma de los datos, después el código más pequeño que funcione, y nada se da por bueno sin probarlo.

Para ampliarlo igual, instala pstack en Claude Code:

```
/plugin marketplace add cursor/plugins
/plugin install pstack@cursor-plugins
```

y empieza cada cambio con `/pstack:poteto-mode`. Más información en github.com/cursor/plugins (carpeta `pstack`).
