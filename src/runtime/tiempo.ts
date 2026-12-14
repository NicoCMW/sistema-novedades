/** El día (AAAA-MM-DD) que es en la zona horaria dada. */
export function diaLocal(fecha: Date, zona: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha);
}

export function zonaValida(zona: string): boolean {
  try { new Intl.DateTimeFormat('en', { timeZone: zona }); return true; }
  catch { return false; }
}

// Dice si toca a esta hora. Entiende el formato cron de cinco campos: minuto, hora, día del mes, mes y día de la semana
// (0 es domingo). Cada campo admite *, un número, a-b, a,b y */n. Ejemplo: "0 8 * * 1-5" es a las 8:00 de lunes a viernes.
export function tocaCron(expresion: string, fecha: Date, zona: string): boolean {
  const campos = expresion.trim().split(/\s+/);
  if (campos.length !== 5) throw new Error(`El cron "${expresion}" necesita cinco campos`);
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zona, hourCycle: 'h23', minute: 'numeric', hour: 'numeric', day: 'numeric', month: 'numeric', weekday: 'short',
  }).formatToParts(fecha).map(parte => [parte.type, parte.value]));
  const diaSemana = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(partes.weekday ?? '');
  const valores = [Number(partes.minute), Number(partes.hour), Number(partes.day), Number(partes.month), diaSemana];
  const [minuto, hora, diaMes, mes, semana] = campos.map((campo, indice) => encaja(campo, valores[indice]!)) as boolean[];
  const restringeMes = campos[2] !== '*';
  const restringeSemana = campos[4] !== '*';
  const dia = restringeMes && restringeSemana ? diaMes || semana : diaMes && semana;
  return Boolean(minuto && hora && mes && dia);
}

function encaja(campo: string, valor: number): boolean {
  return campo.split(',').some(parte => {
    const [rango, paso] = parte.split('/');
    const cada = paso === undefined ? 1 : Number(paso);
    if (rango === '*') return valor % cada === 0;
    const [desde, hasta] = (rango ?? '').split('-').map(Number);
    const fin = hasta ?? (paso === undefined ? desde : Infinity);
    return desde !== undefined && valor >= desde && valor <= fin! && (valor - desde) % cada === 0;
  });
}
