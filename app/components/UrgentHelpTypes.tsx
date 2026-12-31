import { urgentHelpTypes, type UrgentHelpType } from "@/lib/urgent-help";

export function UrgentHelpFields({ value, onChange }: {
  value: UrgentHelpType[];
  onChange: (next: UrgentHelpType[]) => void;
}) {
  return <fieldset style={{ border: "1px solid #DCE4EC", padding: 12, margin: "12px 0", minWidth: 0 }}>
    <legend>Help needed</legend>
    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px" }}>
      {urgentHelpTypes.map((option) => <label key={option.value}>
        <input type="checkbox" checked={value.includes(option.value)} onChange={(event) =>
          onChange(event.target.checked ? [...value, option.value] : value.filter((item) => item !== option.value))
        }/>{" "}{option.label}
      </label>)}
    </div>
  </fieldset>;
}

export function UrgentHelpNeeds({ value, offerHref }: { value?: string[] | null; offerHref?: (type: UrgentHelpType) => string }) {
  const matches = urgentHelpTypes.filter((option) => value?.includes(option.value));
  if (!matches.length) return null;
  return <p style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "baseline" }}>
    <strong>Help needed</strong>
    {matches.map((option) => offerHref
      ? <a key={option.value} href={offerHref(option.value)}>Offer {option.label.toLowerCase()}</a>
      : <span key={option.value}>{option.label}</span>)}
  </p>;
}
