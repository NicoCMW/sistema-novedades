# EMPIEZA AQUÍ (instrucciones para la IA que lo instala)

Vas a dejar este sistema funcionando en un servidor Ubuntu recién comprado (por ejemplo, un VPS de Hostinger) para una persona que no programa. Ella habla contigo desde Claude en el escritorio, conectado a este servidor. No le pidas que escriba en una terminal: los comandos los ejecutas tú.

Antes de empezar, lee `AGENTS.md`. Al terminar cada paso, cuéntale en una frase qué has hecho. Lo que solo puede decidir ella está marcado con **Pregúntale**.

## 0. Entrar en el servidor

Si tienes el plugin de Hostinger, úsalo: crea en su ordenador una llave SSH solo para esto (`ssh-keygen -t ed25519 -f ~/.ssh/novedades -N ""`) y pon la parte pública al configurar el VPS (o añádela después al servidor con el plugin). Así entras por SSH sin pedirle ninguna contraseña. Con otro proveedor, **pregúntale** cómo entrar.

Los secretos (claves, tokens, el tema de ntfy) nunca se escriben en el chat. Si se los tienes que dar, cópialos a su portapapeles (`pbcopy` en Mac) y dile que los pegue donde toque.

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
- Con plan: en el servidor, como `sistema`, lanza `claude setup-token` dentro de `tmux` (para que siga vivo mientras ella inicia sesión). Saca el enlace que imprime y ábreselo en su navegador. Ella inicia sesión, le sale un código de un solo uso y te lo pega en el chat. Escríbelo en la sesión de tmux en cuanto llegue: si tarda, el comando se cierra y hay que relanzarlo. Saca el token que devuelve (`sk-ant-oat…`) directo a `.env` como `CLAUDE_CODE_OAUTH_TOKEN`, sin enseñarlo, y comprueba que `claude -p "di ok"` responde.
- Con clave de API: guárdala en `.env` como `ANTHROPIC_API_KEY`.

## 4. Ajustes

Copia `.env.example` a `.env` y rellénalo:

- **Pregúntale** a qué hora quiere el aviso (`HORA_NOVEDADES`, como `8` o `7:30`) y en qué zona horaria vive (`ZONA_HORARIA`, por ejemplo `Europe/Madrid`).
- `NTFY_TEMA`: invéntate un nombre largo y difícil de adivinar (por ejemplo, `novedades-` y 16 letras al azar). Pídele que instale la app **ntfy** en el móvil y se suscriba a ese tema (pásaselo por el portapapeles). Es por donde le llegan los avisos.
- `WEBHOOK_SECRETO`: genera una clave al azar (`openssl rand -hex 24`).
- Deja `HTTP_HOST=127.0.0.1`. Desde fuera se llega por Caddy (paso 8).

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

## 8. Hablar con el sistema desde Claude (MCP)

Para que la persona hable con sus novedades desde Claude normal (web, escritorio o móvil), el MCP necesita una dirección con HTTPS.

1. **La dirección.** **Pregúntale** si tiene un dominio propio. Si lo tiene, que cree un registro A apuntando a la IP del servidor. Si no, usa el nombre que Hostinger da al servidor (`srv….hstgr.cloud`, sale en su panel y en `hostname -f`) siempre que `getent hosts <nombre>` devuelva la IP del servidor. Si tampoco, usa `<ip-con-guiones>.sslip.io` (por ejemplo `82-25-1-7.sslip.io`).
2. **Caddy**, que pone el HTTPS solo:

```bash
apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt-get update && apt-get install -y caddy
```

   Copia `deploy/Caddyfile` a `/etc/caddy/Caddyfile` con su dirección en lugar de `tu-dominio` y `systemctl reload caddy`. Si hay cortafuegos (`ufw status`), abre los puertos 80 y 443.
3. **En `.env`:** `MCP_URL_PUBLICA=https://<su dirección>` y `MCP_CLAVE` con una clave al azar (`openssl rand -base64 18`). Pásasela por el portapapeles, sin escribirla en el chat, y dile que la guarde en su gestor de contraseñas: la usará al conectar Claude y para entrar en su página. Después `systemctl restart sistema-novedades`.
4. **Comprueba** que `curl https://<su dirección>/salud` devuelve `"mcp":true`.
5. **Que conecte Claude.** Guíala: en Claude, Ajustes, Conectores, Añadir conector personalizado, nombre "Mis novedades" y URL `https://<su dirección>/mcp`. Al conectar se abre una página de su servidor: escribe la clave y pulsa Autorizar.
6. Que lo pruebe en un chat nuevo: "qué novedades tengo hoy".
7. **El panel.** Dile que también puede ver su sistema en el navegador: `https://<su dirección>/`, con la misma clave. Ahí están sus novedades de cada día, por qué ha pasado cada una, sus fuentes y sus criterios.

## 9. Despedida

Cuéntale en cuatro líneas:

1. Qué hará el sistema cada día y a qué hora le llegará el aviso.
2. Que su ordenador puede estar apagado.
3. Que desde Claude, con el conector, puede ver sus novedades, buscarlas y cambiar sus fuentes y sus criterios hablando normal, y que en `https://<su dirección>/` las ve en el navegador.
4. Que para añadir otra pieza a su negocio se sigue la misma forma, y que las reglas están en `AGENTS.md`.
