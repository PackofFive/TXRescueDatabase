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

type UrgentDeadlineListing = {
  urgency: string | null;
  public_share_enabled: boolean;
  outcome_status: string | null;
  urgent_deadline_at?: string | null;
};

function isPublishedUrgentListing(animal: UrgentDeadlineListing): boolean {
  return (animal.urgency === "urgent" || animal.urgency === "critical")
    && animal.public_share_enabled
    && !animal.outcome_status;
}

export function isPublishedUrgentDeadlinePassed(animal: UrgentDeadlineListing, now: number): boolean {
  return isPublishedUrgentListing(animal) && deadlineSortValue(animal.urgent_deadline_at) <= now;
}

export function isPublishedUrgentDeadlineDueSoon(animal: UrgentDeadlineListing, now: number): boolean {
  const deadline = deadlineSortValue(animal.urgent_deadline_at);
  return isPublishedUrgentListing(animal) && deadline > now && deadline <= now + 24 * 60 * 60 * 1000;
}
