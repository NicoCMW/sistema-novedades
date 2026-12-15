# Tu sistema de novedades

Cada mañana, con tu ordenador apagado, este sistema lee las fuentes que sigues (canales de YouTube, newsletters, blogs), Claude decide qué te importa según tus criterios y te llega al móvil lo que ha pasado el filtro.

Es la primera pieza de un sistema que trabaja sin ti. Las demás se montan igual.

## Cómo funciona

```
ENTRADAS                    EL SISTEMA (tu servidor)                 TÚ
rutina de las 8:00   →      recoger → Claude filtra → resumir   →    aviso en el móvil
webhook (un enlace   →      guardar → Claude filtra             ←→   tu Claude de siempre,
 que te mandas)                                                      conectado por MCP
```

- **Rutina:** a una hora fija va a buscar los datos, como mirar el buzón cada mañana.
- **Webhook:** otra aplicación avisa al sistema en cuanto pasa algo, como un timbre.
- **Sin ti:** recoger y filtrar lo hace solo, mientras duermes.
- **Contigo:** desde tu Claude de siempre (web, escritorio o móvil), conectado al sistema por MCP, le preguntas por tus novedades y trabajas con ellas ("escríbeme un post con estas tres").

Hay dos Claude. El de dentro de tu servidor trabaja sin ti: filtra cada mañana con tu plan. El tuyo habla con el sistema cuando tú quieres.

Tus datos son archivos normales en tu servidor. Hoy los filtra Claude. Si mañana quieres otra IA, se cambia una carpeta (`src/integrations/claude/`) y lo demás sigue igual.

## Instalarlo

Necesitas un servidor (un VPS con Ubuntu) y Claude en el escritorio. No hace falta escribir en ninguna terminal: conecta Claude a tu servidor y pégale esto:

```
Instala en este servidor el sistema de este repositorio: https://github.com/NicoCMW/sistema-novedades.
Sigue su EMPIEZA-AQUI.md paso a paso y pregúntame lo que solo pueda decidir yo.
```

Claude hace los pasos y te pregunta tus fuentes, qué te importa y a qué hora quieres el aviso. Al final te da la dirección de tu MCP: la añades en Claude, en Ajustes, Conectores, Añadir conector personalizado, escribes tu clave y listo.

## Usarlo

Con el conector puesto, se lo pides a tu Claude con tus palabras:

- "Añade este canal a mis fuentes".
- "Quiero que deje pasar menos cosas de programación".
- "Qué novedades tengo hoy?"
- "Busca lo que haya salido esta semana sobre precios de ChatGPT".
- "Lánzalo ahora para ver qué sale".
- "Qué ha hecho esta noche?"
- "Escríbeme un post con las tres mejores de hoy".

Y si prefieres verlo, abre la dirección de tu servidor en el navegador (la misma del MCP, sin `/mcp`) y entra con tu clave: tienes tus novedades del día, por qué ha pasado cada una, tus fuentes y tus criterios.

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
