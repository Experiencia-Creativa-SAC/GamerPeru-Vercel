const LIMA_DATE = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Lima",
  dateStyle: "short",
});
const FIXED_HOLIDAYS = new Set([
  "01-01",
  "05-01",
  "06-07",
  "06-29",
  "07-23",
  "07-28",
  "07-29",
  "08-06",
  "08-30",
  "10-08",
  "11-01",
  "12-08",
  "12-09",
  "12-25",
]);

export function peruDate(date: Date) {
  return LIMA_DATE.format(date);
}

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function easterSunday(year: number) {
  // Gregorian computus (Meeus/Jones/Butcher).
  const cycle = year % 19;
  const century = Math.floor(year / 100);
  const withinCentury = year % 100;
  const correction = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const moon = (19 * cycle + century - Math.floor(century / 4) - correction + 15) % 30;
  const weekday =
    (32 + 2 * (century % 4) + 2 * Math.floor(withinCentury / 4) - moon - (withinCentury % 4)) % 7;
  const adjustment = Math.floor((cycle + 11 * moon + 22 * weekday) / 451);
  const offset = moon + weekday - 7 * adjustment + 114;
  return new Date(Date.UTC(year, Math.floor(offset / 31) - 1, (offset % 31) + 1));
}

export function businessDay(date: Date, additionalHolidays: ReadonlySet<string>) {
  const day = date.getUTCDay();
  const iso = isoDate(date);
  if (day === 0 || day === 6 || FIXED_HOLIDAYS.has(iso.slice(5)) || additionalHolidays.has(iso))
    return false;

  const easter = easterSunday(date.getUTCFullYear());
  const daysBeforeEaster = (easter.getTime() - date.getTime()) / 86_400_000;
  return daysBeforeEaster !== 2 && daysBeforeEaster !== 3;
}

export function addPeruvianBusinessDays(
  from: string,
  days: number,
  additionalHolidays: ReadonlySet<string> = new Set()
) {
  const next = new Date(from + "T00:00:00Z");
  for (let remaining = days; remaining > 0;) {
    next.setUTCDate(next.getUTCDate() + 1);
    if (businessDay(next, additionalHolidays)) remaining--;
  }
  return isoDate(next);
}

export function retentionDate(registered: string) {
  const year = Number(registered.slice(0, 4)) + 2;
  return registered.endsWith("-02-29") ? year + "-03-01" : year + registered.slice(4);
}
