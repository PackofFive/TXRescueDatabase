import { validPickupEmail } from "./shelter-pickup-contact";
import { urgentHelpTypes } from "./urgent-help";

export function visitorOfferHandoff({
  publicEmail, animalName, offerType,
}: {
  publicEmail: string | null;
  animalName: string;
  offerType: string;
}) {
  const email = publicEmail?.trim();
  if (!email || email.length > 254 || !validPickupEmail(email)) {
    return {
      instructions: "Wait for the shelter to contact you to confirm your availability and coordinate the details.",
      email: null,
      emailHref: null,
    };
  }

  const helpType = urgentHelpTypes.find((option) => option.value === offerType)?.label ?? "Help";
  const subject = `${helpType} offer for ${animalName.replace(/[\r\n]+/g, " ")}`;
  const body = [
    "Hello,",
    "",
    `I’m following up on my ${helpType.toLowerCase()} offer for ${animalName}.`,
    "My availability:",
    "",
    "Please let me know how we should coordinate. Thank you.",
  ].join("\r\n");
  const recipient = encodeURIComponent(email).replace("%40", "@");

  return {
    instructions: "Email the shelter to confirm your availability and coordinate the details before making plans.",
    email,
    emailHref: `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
  };
}
