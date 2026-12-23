export function deadlineInputValue(instant: string | null | undefined): string {
  if (!instant) return "";
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function deadlineFromInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || deadlineInputValue(date.toISOString()) !== value) {
    throw new Error("Enter a valid deadline in your local time zone.");
  }
  return date.toISOString();
}

export function deadlineSortValue(value: string | null | undefined): number {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : Infinity;
}
