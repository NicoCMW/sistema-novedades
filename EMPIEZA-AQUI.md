# EMPIEZA AQUÍ (instrucciones para la IA que lo instala)

Vas a dejar este sistema funcionando en un servidor Ubuntu recién comprado (por ejemplo, un VPS de Hostinger) para una persona que no programa. Ella habla contigo desde Claude en el escritorio, conectado a este servidor. No le pidas que escriba en una terminal: los comandos los ejecutas tú.

Antes de empezar, lee `AGENTS.md`. Al terminar cada paso, cuéntale en una frase qué has hecho. Lo que solo puede decidir ella está marcado con **Pregúntale**.

## 1. Preparar el servidor

Como root:

```bash
apt-get update && apt-get upgrade -y
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y nodejs git
npm install -g @anthropic-ai/claude-code
adduser --disabled-password --gecos "" sistema
```

Comprueba que `node -v` es 24 o más y que `claude --version` responde.

## 2. Descargar el sistema

Como el usuario `sistema`, clona el repositorio que te ha dado en `/home/sistema/sistema-novedades` y comprueba que todo está bien:

```bash
npm ci
npm test
```

Si una prueba falla, para y cuéntale qué ha fallado antes de seguir.

## 3. Conectar Claude con su plan

El filtro usa Claude con el plan de la persona, sin factura aparte.

- **Pregúntale** si tiene plan de Claude (Pro o Max) o prefiere una clave de API.
- Con plan: pídele que ejecute `claude setup-token` en su ordenador (se abre el navegador, inicia sesión y le da un código largo) y que te lo pegue. Guárdalo en `.env` como `CLAUDE_CODE_OAUTH_TOKEN`. No lo repitas en tus respuestas.
- Con clave de API: guárdala en `.env` como `ANTHROPIC_API_KEY`.

## 4. Ajustes

Copia `.env.example` a `.env` y rellénalo:

- **Pregúntale** a qué hora quiere el aviso (`HORA_NOVEDADES`) y en qué zona horaria vive (`ZONA_HORARIA`, por ejemplo `Europe/Madrid`).
- `NTFY_TEMA`: invéntate un nombre largo y difícil de adivinar (por ejemplo, `novedades-` y 16 letras al azar). Pídele que instale la app **ntfy** en el móvil y se suscriba a ese tema. Es por donde le llegan los avisos.
- `WEBHOOK_SECRETO`: genera una clave al azar (`openssl rand -hex 24`).
- Deja `HTTP_HOST=127.0.0.1`.

Al terminar, `chmod 600 .env` y que el dueño sea `sistema`.

## 5. Sus fuentes y lo que le importa

- **Pregúntale** qué sigue para estar al día: canales de YouTube, newsletters, blogs o webs. Escríbelos en `config/fuentes.md`, uno por línea, con el formato que ya tiene el archivo. Sirve el enlace normal: el sistema busca el feed solo.
- **Pregúntale** a qué se dedica, qué quiere que pase el filtro y qué no. Escríbelo en `config/criterios.md` con sus palabras, como está el ejemplo.

## 6. Primera vuelta

Como `sistema`:

```bash
npm run ahora
```

Enséñale cuántas novedades han entrado, cuántas han pasado y por qué (están en `datos/resumenes/`). Si alguna fuente falla, te dice por qué: arréglala con ella. Si el filtro deja pasar demasiado o demasiado poco, ajusta `config/criterios.md` con ella y vuelve a lanzarlo.

## 7. Que trabaje solo

```bash
cp deploy/sistema-novedades.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now sistema-novedades
systemctl status sistema-novedades
```

En el registro (`journalctl -u sistema-novedades -n 20`) tiene que salir la hora de la rutina.

## 8. Despedida

Cuéntale en cuatro líneas:

1. Qué hará el sistema cada día y a qué hora le llegará el aviso.
2. Que su ordenador puede estar apagado.
3. Cómo pedirte cambios: "añade esta fuente", "filtra más", "qué ha hecho esta noche?".
4. Que para añadir otra pieza a su negocio se sigue la misma forma, y que las reglas están en `AGENTS.md`.
