export const urgentHelpTypes = [
  { value: "rescue_interest", label: "Rescue placement" },
  { value: "foster", label: "Foster care" },
  { value: "transport", label: "Transport" },
  { value: "medical_support", label: "Medical support" },
  { value: "donation", label: "Donation or supplies" },
  { value: "other", label: "Other help" },
] as const;

export type UrgentHelpType = typeof urgentHelpTypes[number]["value"];

export function isUrgentHelpType(value: unknown): value is UrgentHelpType {
  return urgentHelpTypes.some((option) => option.value === value);
}

export const urgentHelpDescriptionRequired = "Enter a short description of the help needed before publishing.";

export function hasUrgentHelpDescription(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}
