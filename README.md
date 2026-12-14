# Tu sistema de novedades

Cada mañana, con tu ordenador apagado, este sistema lee las fuentes que sigues (canales de YouTube, newsletters, blogs), Claude decide qué te importa según tus criterios y te llega al móvil lo que ha pasado el filtro.

Es la primera pieza de un sistema que trabaja sin ti. Las demás se montan igual.

## Cómo funciona

```
ENTRADAS                    EL SISTEMA (tu servidor)                 TÚ
rutina de las 8:00   →      recoger → Claude filtra → resumir   →    aviso en el móvil
webhook (un enlace   →      guardar → Claude filtra                  y el resumen del día,
 que te mandas)                                                      para trabajarlo con Claude
```

- **Rutina:** a una hora fija va a buscar los datos, como mirar el buzón cada mañana.
- **Webhook:** otra aplicación avisa al sistema en cuanto pasa algo, como un timbre.
- **Sin ti:** recoger y filtrar lo hace solo, mientras duermes.
- **Contigo:** el resumen queda en `datos/resumenes/`. Ábrelo con Claude y trabaja con él ("escríbeme un post con estas tres").

Tus datos son archivos normales en tu servidor. Hoy los filtra Claude. Si mañana quieres otra IA, se cambia una carpeta (`src/integrations/claude/`) y lo demás sigue igual.

## Instalarlo

Necesitas un servidor (un VPS con Ubuntu) y Claude en el escritorio. No hace falta escribir en ninguna terminal: conecta Claude a tu servidor y pégale esto:

```
Instala en este servidor el sistema de este repositorio: https://github.com/NicoCMW/sistema-novedades.
Sigue su EMPIEZA-AQUI.md paso a paso y pregúntame lo que solo pueda decidir yo.
```

Claude hace los pasos y te pregunta tus fuentes, qué te importa y a qué hora quieres el aviso.

## Usarlo

Todo se lo pides a Claude con tus palabras:

- "Añade este canal a mis fuentes".
- "Quiero que deje pasar menos cosas de programación".
- "Lánzalo ahora para ver qué sale" (`npm run ahora`).
- "Qué ha hecho esta noche?" (`npm run estado`).
- "Ábreme el resumen de hoy y escríbeme un post con las tres mejores".

## Ampliarlo

Cada tarea nueva es esta misma pieza repetida. Piensa si el dato entra por buzón (rutina) o por timbre (webhook), y si se puede hacer sin ti o tienes que decidir tú. Después pídeselo a Claude. Las reglas que sigue están en `AGENTS.md`.

## Qué hay en cada carpeta

| Carpeta | Qué hay |
| --- | --- |
| `config/` | Tus fuentes y tus criterios, en texto normal. |
| `src/schedules/` | Las rutinas (lo que se hace solo a una hora). |
| `src/webhooks/` | Los webhooks (lo que se hace cuando otra aplicación avisa). |
| `src/workflows/` | Cada automatización, en su carpeta. |
| `src/modules/`, `src/integrations/`, `src/runtime/` | Las reglas, lo que habla con fuera y el motor. |
| `datos/` | Lo que va guardando el sistema. Es tuyo y no se sube a GitHub. |

## Créditos

Es una versión pequeña del sistema que usa Nico en su negocio, con la misma estructura. Se construyó con Claude Code y pstack, las skills de ingeniería de Lauren Tan (poteto). Cómo instalarlas está al final de `AGENTS.md`.
