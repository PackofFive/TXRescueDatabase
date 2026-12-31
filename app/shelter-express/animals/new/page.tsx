"use client";

import { UrgentHelpFields } from "@/app/components/UrgentHelpTypes";
import { hasUrgentHelpDescription, urgentHelpDescriptionRequired, type UrgentHelpType } from "@/lib/urgent-help";
import { UrgentListingShare } from "@/app/components/UrgentListingShare";

import { DeadlineField } from "@/app/components/UrgentDeadline";
import { deadlineFromInput } from "@/lib/urgent-deadline";

import { useRef, useState } from "react";
import { saveShelterQuickAdd, type QuickAddProgress } from "@/lib/shelter-quick-add";

const navy = "#1E3A5F";
const coral = "#E85C56";
const muted = "#4A5D75";
const border = "#DCE4EC";

export default function ShelterExpressNewAnimalPage() {
  const [species, setSpecies] = useState("Dog");
  const [name, setName] = useState("");
  const [shelterId, setShelterId] = useState("");
  const [breed, setBreed] = useState("");
  const [urgency, setUrgency] = useState("urgent");
  const [helpNeeded, setHelpNeeded] = useState("");
  const [helpInvalid, setHelpInvalid] = useState(false);
  const helpField = useRef<HTMLTextAreaElement>(null);
  const [helpTypes,setHelpTypes]=useState<UrgentHelpType[]>([]);
  const [deadline, setDeadline] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const progress = useRef<QuickAddProgress>({ stage: "create" });
  const inFlight = useRef(false);
  const [intent, setIntent] = useState<boolean | null>(null);
  const [recovery, setRecovery] = useState<QuickAddProgress["stage"] | null>(null);
  const [saved, setSaved] = useState<{ id: string; published: boolean } | null>(null);
  const [withoutPhoto, setWithoutPhoto] = useState(false);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (recovery || inFlight.current) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    void save(submitter?.value !== "draft", false);
  }

  async function save(publish: boolean, skipPhoto: boolean) {
    if (inFlight.current) return;
    setHelpInvalid(false);
    if (publish && !hasUrgentHelpDescription(helpNeeded)) {
      setHelpInvalid(true);
      helpField.current?.focus();
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError("");
    setWithoutPhoto(skipPhoto);
    try {
      const urgentDeadlineAt = deadlineFromInput(deadline);
      setIntent(publish);
      const id = await saveShelterQuickAdd(progress.current, {
        intake: {
          species, name, temporaryName: shelterId, source: "Shelter Express", custody: "other",
          placement: "other", urgency, intakeDate: new Date().toISOString().slice(0, 10),
          notes: [shelterId ? `Shelter ID: ${shelterId}` : "", helpNeeded].filter(Boolean).join("\n"),
        },
        details: {
          breedOrType: breed, publicSummary: helpNeeded, publicNeed: helpNeeded, urgentDeadlineAt,
          urgentHelpTypes: helpTypes, publicSyncFields: ["name", "species", "breed_or_type"],
        },
        photo,
        photoTitle: `${name || shelterId || "Urgent animal"} photo`,
        publish,
        skipPhoto,
      });
      setSaved({ id, published: publish });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The urgent listing could not be saved.");
      setRecovery(progress.current.animalId ? progress.current.stage : null);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  if (saved) return <div>
    <h1 style={heading}>{saved.published ? "Urgent listing published" : "Draft saved"}</h1>
    <p style={intro}>{saved.published ? "The listing is now visible to rescues and the community." : "The urgent listing is saved privately."}</p>
    {saved.published ? <section aria-label="Share public listing" style={sharePanel}><UrgentListingShare animalId={saved.id}/></section> : null}
    <div style={actions}>
      <a href={`/shelter-express/animals/${encodeURIComponent(saved.id)}`} style={button}>Manage urgent listing</a>
      <a href="/shelter-express/animals" style={secondaryButton}>Back to urgent animals</a>
    </div>
  </div>;

  return (
    <div>
      <p style={eyebrow}>SHELTER EXPRESS</p>
      <h1 style={heading}>Add an urgent animal</h1>
      <p style={intro}>Share only what rescues need to quickly understand the animal and offer help. This is not a full shelter-management record.</p>
      <form onSubmit={submit} style={formStyle}>
        <fieldset disabled={saving || Boolean(recovery)} style={fields}>
        <div style={twoColumns}>
          <label style={label}>Species<select value={species} onChange={(event) => setSpecies(event.target.value)} style={input}><option>Dog</option><option>Cat</option><option>Other</option></select></label>
          <label style={label}>Urgency<select value={urgency} onChange={(event) => setUrgency(event.target.value)} style={input}><option value="urgent">Urgent</option><option value="critical">Critical</option></select></label>
        </div>
        <div style={twoColumns}>
          <label style={label}>Name or nickname<input value={name} onChange={(event) => setName(event.target.value)} style={input} /></label>
          <label style={label}>Shelter ID<input value={shelterId} onChange={(event) => setShelterId(event.target.value)} style={input} /></label>
        </div>
        <label style={label}>Breed or description<input value={breed} onChange={(event) => setBreed(event.target.value)} style={input} /></label>
        <UrgentHelpFields value={helpTypes} onChange={setHelpTypes}/>
        <div style={label}>
          <label htmlFor="quick-add-help">What help is needed?</label>
          <textarea id="quick-add-help" ref={helpField} value={helpNeeded} aria-invalid={helpInvalid || undefined}
            aria-describedby={helpInvalid ? "quick-add-help-hint quick-add-help-error" : "quick-add-help-hint"}
            onChange={event => { setHelpNeeded(event.target.value); if (hasUrgentHelpDescription(event.target.value)) setHelpInvalid(false); }}
            rows={5} style={input} placeholder="Rescue placement, foster, transport, medical support, or other urgent needs"/>
          <span id="quick-add-help-hint" style={hint}>Required to publish. Optional when saving a draft.</span>
          {helpInvalid ? <span id="quick-add-help-error" role="alert" style={fieldError}>{urgentHelpDescriptionRequired}</span> : null}
        </div>
        <DeadlineField value={deadline} onChange={setDeadline}/>
        </fieldset>
        <label style={label}>Photo<input type="file" accept="image/jpeg,image/png,image/webp" disabled={saving || Boolean(recovery && (recovery !== "photo" || withoutPhoto))} onChange={(event) => {
          setPhoto(event.target.files?.[0] ?? null);
          progress.current.photoDocumentId = undefined;
          progress.current.photoSelected = false;
        }} style={input} /></label>
        <p style={notice}>Save a draft if details still need to be completed. Publishing makes the urgent listing visible to rescues and the community. The shelter keeps custody unless a separate transfer is completed.</p>
        {error ? <div role="alert" style={errorStyle}>{error}</div> : null}
        {recovery ? <>
          <p role="status" style={notice}>{recovery === "publish" ? "The draft is saved. Publishing could not be confirmed." : "A private draft already exists. Continue on the same record."}</p>
          <div style={actions}>
            {recovery === "photo" && !withoutPhoto ? <>
              <button type="button" disabled={saving || !photo} onClick={() => void save(Boolean(intent), false)} style={button}>Retry photo</button>
              <button type="button" disabled={saving} onClick={() => void save(Boolean(intent), true)} style={secondaryButton}>Continue without photo</button>
            </> : <button type="button" disabled={saving} onClick={() => void save(Boolean(intent), withoutPhoto)} style={button}>{recovery === "publish" ? "Retry publishing" : "Retry save"}</button>}
            <a href={`/shelter-express/animals/${encodeURIComponent(progress.current.animalId ?? "")}`} style={secondaryButton}>Open saved listing</a>
          </div>
        </> : <div style={actions}>
          <button type="submit" name="action" value="publish" disabled={saving} style={button}>{saving ? "Saving…" : "Publish Urgent Listing"}</button>
          <button type="submit" name="action" value="draft" formNoValidate disabled={saving} style={secondaryButton}>{saving ? "Saving…" : "Save Draft"}</button>
        </div>}
      </form>
    </div>
  );
}

const eyebrow: React.CSSProperties = { margin: "0 0 8px", color: coral, fontSize: 12, fontWeight: 800, letterSpacing: ".1em" };
const heading: React.CSSProperties = { margin: 0, color: navy, fontSize: 38, lineHeight: 1.1 };
const intro: React.CSSProperties = { maxWidth: 760, color: muted, fontSize: 16, lineHeight: 1.6 };
const formStyle: React.CSSProperties = { display: "grid", gap: 16, maxWidth: 780, marginTop: 24, padding: 22, border: `1px solid ${border}`, background: "#fff" };
const fields: React.CSSProperties = { display: "grid", gap: 16, border: 0, margin: 0, padding: 0, minWidth: 0 };
const twoColumns: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 };
const label: React.CSSProperties = { display: "grid", gap: 6, color: navy, fontSize: 13, fontWeight: 800 };
const input: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: "10px 11px", border: `1px solid ${border}`, background: "#fff", color: navy, font: "inherit" };
const notice: React.CSSProperties = { margin: 0, padding: 14, background: "#DCF0E8", color: navy, lineHeight: 1.5 };
const button: React.CSSProperties = { justifySelf: "start", padding: "11px 16px", border: 0, background: navy, color: "#fff", textDecoration: "none", fontWeight: 800, cursor: "pointer" };
const secondaryButton:React.CSSProperties={...button,background:"#fff",color:navy,border:`1px solid ${border}`};
const actions:React.CSSProperties={display:"flex",gap:10,flexWrap:"wrap"};
const hint:React.CSSProperties={color:muted,fontSize:12,fontWeight:500};
const errorStyle: React.CSSProperties = { padding: 14, border: "1px solid #E9B9B4", background: "#FCE9E7", color: "#A9362B" };

const fieldError: React.CSSProperties = { color: "#A9362B" };
const sharePanel: React.CSSProperties = { margin: "0 0 20px", maxWidth: 780 };
