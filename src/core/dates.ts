const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function parts(isoDate: string): { year: number; month: number; day: number } {
  const [year = "0", month = "1", day = "1"] = isoDate.slice(0, 10).split("-");
  return { year: Number(year), month: Number(month), day: Number(day) };
}

export function formatShortDate(isoDate: string): string {
  const { month, day } = parts(isoDate);
  return `${MONTHS[month - 1] ?? "?"} ${day}`;
}

export function formatLongDate(isoDate: string): string {
  const { year } = parts(isoDate);
  return `${formatShortDate(isoDate)}, ${year}`;
}

export function formatInstant(isoInstant: string): string {
  const hours = Number(isoInstant.slice(11, 13));
  const minutes = isoInstant.slice(14, 16);
  const suffix = hours < 12 ? "am" : "pm";
  const twelve = hours % 12 === 0 ? 12 : hours % 12;
  return `${formatShortDate(isoInstant)}, ${twelve}:${minutes} ${suffix} UTC`;
}

export function daysBetween(earlierIsoDate: string, laterIsoDate: string): number {
  const earlier = parts(earlierIsoDate);
  const later = parts(laterIsoDate);
  const toDays = (p: { year: number; month: number; day: number }): number => Date.UTC(p.year, p.month - 1, p.day) / 86_400_000;
  return Math.round(toDays(later) - toDays(earlier));
}

export function todayUtc(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}
