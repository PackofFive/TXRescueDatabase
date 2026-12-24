export type ShelterPickupContact = {
  email: string | null;
  bookingUrl: string | null;
  instructions: string | null;
};

export type ShelterPickupDetails = ShelterPickupContact & { emailHref: string | null };

export function validPickupEmail(value: string) {
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value);
}

export function validPickupBookingUrl(value: string) {
  if (/[\s\u0000-\u001f\u007f]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

type PickupFields = {
  shelter_pickup_email?: string | null;
  shelter_pickup_booking_url?: string | null;
  shelter_pickup_instructions?: string | null;
  shelter_public_email?: string | null;
  shelter_animal_id?: string | null;
  availability?: string | null;
  animal_name: string;
};

export function shelterPickupDetails(row: PickupFields): ShelterPickupDetails {
  const email = [row.shelter_pickup_email, row.shelter_public_email]
    .map((value) => value?.trim()).find((value) => value && validPickupEmail(value)) ?? null;
  const bookingUrl = row.shelter_pickup_booking_url?.trim();
  const subject = `Rescue pickup for ${row.animal_name}${row.shelter_animal_id ? ` (shelter ID ${row.shelter_animal_id})` : ""}`;
  const body = [
    "Hello, I’m coordinating pickup for this approved rescue tag.",
    `Animal: ${row.animal_name}`,
    row.shelter_animal_id ? `Shelter ID: ${row.shelter_animal_id}` : "",
    row.availability ? `Proposed pickup: ${row.availability}` : "",
    "Please confirm the pickup details. Thank you.",
  ].filter(Boolean).join("\r\n");

  return {
    email,
    bookingUrl: bookingUrl && validPickupBookingUrl(bookingUrl) ? bookingUrl : null,
    instructions: row.shelter_pickup_instructions?.trim() || null,
    emailHref: email
      ? `mailto:${encodeURIComponent(email).replace("%40", "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
      : null,
  };
}
