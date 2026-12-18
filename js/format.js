// Mise en forme à la française.

const nombres = new Map();

export function fmt(n, decimales = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  if (!nombres.has(decimales)) {
    nombres.set(
      decimales,
      new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: decimales }),
    );
  }
  return nombres.get(decimales).format(n);
}

const dateLongue = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateCourte = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function fmtDate(jour) {
  return dateLongue.format(new Date(`${jour}T00:00:00Z`));
}

export function fmtDateCourte(jour) {
  return dateCourte.format(new Date(`${jour}T00:00:00Z`));
}
