import { crearSistema } from './sistema.ts';
import { crearServidorHttp } from '../http/servidor.ts';
import { schedules } from '../schedules/registry.ts';
import { tocaCron } from '../runtime/tiempo.ts';

/** El sistema encendido: mira cada minuto si toca alguna rutina y escucha los webhooks. Es lo que corre en el servidor. */
const { motor, sistema } = crearSistema(process.env);
const rutinas = schedules.map(schedule => ({ schedule, ...schedule.configurar(process.env) }));

for (const rutina of rutinas) console.log(`⏰ ${rutina.schedule.nombre}: "${rutina.cron}" (${rutina.zona})`);

let ultimoMinuto = '';
function revisarRutinas() {
  const ahora = new Date();
  const minuto = ahora.toISOString().slice(0, 16);
  if (minuto === ultimoMinuto) return;
  ultimoMinuto = minuto;
  for (const rutina of rutinas) {
    if (tocaCron(rutina.cron, ahora, rutina.zona)) motor.encolar({ workflow: rutina.schedule.workflow.name, input: rutina.input(ahora) });
  }
}
const reloj = setInterval(revisarRutinas, 15_000);
revisarRutinas();

const host = process.env.HTTP_HOST?.trim() || '127.0.0.1';
const puerto = Number(process.env.HTTP_PUERTO || 3000);
const http = crearServidorHttp(motor, sistema, { env: process.env });
http.listen(puerto, host, () => {
  console.log(`🔔 Webhooks en http://${host}:${puerto}/webhooks/…`);
  const publica = process.env.MCP_URL_PUBLICA?.trim();
  console.log(publica && (process.env.MCP_CLAVE?.trim().length ?? 0) >= 12
    ? `🔌 MCP en ${new URL(publica).origin}/mcp`
    : '🔌 MCP apagado: falta MCP_URL_PUBLICA o MCP_CLAVE (de 12 caracteres o más) en .env');
});

async function apagar() {
  clearInterval(reloj);
  http.close();
  await motor.terminar();
  process.exit(0);
}
process.on('SIGTERM', apagar);
process.on('SIGINT', apagar);
