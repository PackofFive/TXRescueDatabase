"use client";

import { UrgentListingShare } from "@/app/components/UrgentListingShare";
import { UrgentAnimalCard } from "@/app/components/UrgentAnimalCard";
import { UrgentHelpFields } from "@/app/components/UrgentHelpTypes";
import { hasUrgentHelpDescription, isUrgentHelpType, urgentHelpDescriptionRequired, type UrgentHelpType } from "@/lib/urgent-help";

import { DeadlineField } from "@/app/components/UrgentDeadline";
import { deadlineFromInput, deadlineInputValue } from "@/lib/urgent-deadline";

import { useEffect, useRef, useState } from "react";
import { selectShelterProfilePhoto, shelterProfilePhotoUrl, uploadShelterProfilePhoto } from "@/lib/shelter-profile-photo";
import { useParams } from "next/navigation";

type Animal={
  id:string;name:string|null;temporary_name:string|null;species:string|null;breed_or_type:string|null;
  urgency:string|null;public_share_enabled:boolean;public_summary:string|null;public_need:string|null;
  external_listing_url:string|null;outcome_status:string|null;outcome_date:string|null;public_outcome_message:string|null;
  photo?: { document_id: string | null; visibility: string | null } | null;
  updated_at?: string;
  urgent_help_types?:string[];
  urgent_deadline_at?:string|null;
  public_name?:string|null;public_species?:string|null;public_breed_or_type?:string|null;organization_name?:string|null;
  organization_city?: string | null; organization_county?: string | null; organization_state?: string | null;
  closeout_offer_counts?:{tags:number;help:number};
  pending_transfer:{offer_id:string;approved_at:string|null;receiving_organization_id:string;receiving_organization_name:string}|null;
};
const unpublishedMessage = "Listing unpublished. Existing offers and approved tags are still open.";
const C={navy:"#1E3A5F",coral:"#E85C56",muted:"#4A5D75",border:"#DCE4EC",mint:"#DCF0E8",peach:"#FBE3DA"};

export default function ManageShelterAnimalPage(){
  const params=useParams();const id=String(params?.id??"");
  const animalPath = `/api/animals/${encodeURIComponent(id)}`;
  const [animal,setAnimal]=useState<Animal|null>(null),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
  const [helpInvalid, setHelpInvalid] = useState(false);
  const helpField = useRef<HTMLTextAreaElement>(null);
  const shareHeading = useRef<HTMLHeadingElement>(null);
  const unpublishedHeading = useRef<HTMLHeadingElement>(null);
  const [helpTypes,setHelpTypes]=useState<UrgentHelpType[]>([]);
  const [deadline,setDeadline]=useState("");
  const [preview, setPreview] = useState<{ deadline: string | null } | null>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const restorePreviewFocus = useRef(false);
  const [photoVisibility, setPhotoVisibility] = useState<"public" | "private" | null>(null);
  const [replacement, setReplacement] = useState<File | null>(null);
  const replacementInput = useRef<HTMLInputElement>(null);
  const replacementDocument = useRef<string | null>(null);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [name,setName]=useState(""),[shelterId,setShelterId]=useState(""),[species,setSpecies]=useState("Dog"),[breed,setBreed]=useState(""),[urgency,setUrgency]=useState("urgent"),[summary,setSummary]=useState(""),[need,setNeed]=useState(""),[externalUrl,setExternalUrl]=useState(""),[outcome,setOutcome]=useState("transferred"),[outcomeMessage,setOutcomeMessage]=useState("");

  useEffect(()=>{fetch(`/api/animals/${encodeURIComponent(id)}`,{cache:"no-store"}).then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error??"Listing could not be loaded.");const value=data.animal as Animal;setAnimal(value);setHelpTypes((value.urgent_help_types??[]).filter(isUrgentHelpType));setDeadline(deadlineInputValue(value.urgent_deadline_at));setName(value.name??"");setShelterId(value.temporary_name??"");setSpecies(value.species??"Dog");setBreed(value.breed_or_type??"");setUrgency(value.urgency??"urgent");setSummary(value.public_summary??"");setNeed(value.public_need??"");setExternalUrl(value.external_listing_url??"");setOutcome(value.outcome_status??"transferred");setOutcomeMessage(value.public_outcome_message??"");}).catch(reason=>setError(reason instanceof Error?reason.message:"Listing could not be loaded.")).finally(()=>setLoading(false));},[id]);

  useEffect(() => {
    if (!loading && window.location.hash === "#urgent-help-needed") {
      document.getElementById("urgent-help-needed")?.focus();
    }
  }, [loading, id]);

  useEffect(() => {
    if (preview) previewHeading.current?.focus();
    else if (restorePreviewFocus.current) {
      previewButton.current?.focus();
      restorePreviewFocus.current = false;
    }
  }, [preview]);

  function openPreview() {
    try {
      const savedDeadline = animal?.urgent_deadline_at ?? null;
      const previewDeadline = deadline === deadlineInputValue(savedDeadline) ? savedDeadline : deadlineFromInput(deadline);
      setError("");
      setPreview({ deadline: previewDeadline });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Enter a valid deadline to preview the listing.");
    }
  }

  async function patch(body: Record<string, unknown> & { shelterPhoto?: { documentId: string | null; visibility: "public" | "private"; expectedPublished: boolean } }, success: string) {
    setSaving(true);setError("");setMessage("");
    try{const response=await fetch(`/api/animals/${encodeURIComponent(id)}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.error??"The listing could not be updated.");setAnimal(current=>({ ...current, ...data.animal,
      ...(current?.photo && body.shelterPhoto ? { photo: { ...current.photo, visibility: body.shelterPhoto.visibility } } : {}),
    }));setPhotoVisibility(null);setMessage(success);}
    catch(reason){setError(reason instanceof Error?reason.message:"The listing could not be updated.");}
    finally{setSaving(false);}
  }

  async function replacePhoto() {
    if (!replacement || saving || photoSaving) return;
    setPhotoSaving(true);
    setError("");
    setMessage("");
    try {
      const documentId = replacementDocument.current ?? await uploadShelterProfilePhoto(
        animalPath, replacement, `${name || shelterId || "Urgent animal"} photo`, "private",
      );
      replacementDocument.current = documentId;
      await selectShelterProfilePhoto(animalPath, documentId, true);
      setAnimal(current => current ? { ...current, photo: { document_id: documentId, visibility: "private" } } : current);
      setPhotoVisibility(null);
      if (replacementInput.current) replacementInput.current.value = "";
      setReplacement(null);
      replacementDocument.current = null;
      setMessage("Draft photo saved privately.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The photo could not be replaced.");
    } finally {
      setPhotoSaving(false);
    }
  }

  function save(event:React.FormEvent<HTMLFormElement>){
   event.preventDefault();
   if (!animal || saving || photoSaving) return;
   const action = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
   const documentId = animal.photo?.document_id ?? null;
   const publish = action === "publish";
   setHelpInvalid(false);
   if (publish && !hasUrgentHelpDescription(need)) {
     setError("");
     setMessage("");
     setHelpInvalid(true);
     helpField.current?.focus();
     return;
   }
   const saveDraft = !animal.outcome_status && !animal.public_share_enabled && !publish;
   if (publish && replacement) {
     setError("Save the replacement photo before publishing, or clear the file selection.");
     return;
   }
   if (publish && documentId && !photoVisibility) {
     setError("Choose whether to share the saved photo before publishing.");
     return;
   }
   try {
    const urgentDeadlineAt=deadline===deadlineInputValue(animal?.urgent_deadline_at)
      ? undefined : deadlineFromInput(deadline);
    void patch({urgentHelpTypes:helpTypes,urgentDeadlineAt,name,temporaryName:shelterId,species,breedOrType:breed,urgency,publicSummary:summary,publicNeed:need,externalListingUrl:externalUrl||null,publicSyncFields:["name","species","breed_or_type"],
      ...(publish || saveDraft ? {
        publicShareEnabled: publish,
        shelterPhoto: { documentId, visibility: publish ? photoVisibility ?? "private" : "private", expectedPublished: Boolean(animal.public_share_enabled) },
      } : {}),
    }, publish ? "Urgent listing published." : saveDraft ? (documentId ? "Draft saved. The listing and photo are private." : "Draft saved privately.") : "Urgent listing updated.");
   } catch (reason) { setError(reason instanceof Error ? reason.message : "Enter a valid deadline."); }
  }
  function temporarilyUnpublish() {
    if (!animal?.public_share_enabled || animal.outcome_status || saving || photoSaving) return;
    if (!window.confirm("Unpublish temporarily? The listing and photo will be hidden and new offers will stop. Existing offers and approved tags will stay open. You can publish again when ready.")) return;
    void patch({
      publicShareEnabled: false,
      shelterPhoto: { documentId: animal.photo?.document_id ?? null, visibility: "private", expectedPublished: true },
    }, unpublishedMessage);
  }

  async function close(){if(!window.confirm(`Close this urgent listing? It will be removed from public view. ${animal?.closeout_offer_counts?.tags??0} open rescue tag request(s) and ${animal?.closeout_offer_counts?.help??0} open help offer(s) will close and stay in history.`))return;setSaving(true);setError("");setMessage("");try{const outcomeDate=new Date().toISOString().slice(0,10);const response=await fetch(`/api/animals/${encodeURIComponent(id)}/outcome`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({outcomeType:outcome,outcomeDate,closeUrgentListing:true,notes:outcomeMessage||null})});const data=await response.json();if(!response.ok)throw new Error(data.error??"The listing could not be closed.");setAnimal(current=>current?{...current,outcome_status:outcome,outcome_date:outcomeDate,public_share_enabled:false,public_outcome_message:outcomeMessage||null}:current);setMessage(data.closureEmailFailures ? "Listing closed and moved to Resolved. Some closure emails could not be sent. See the affected offers’ private activity." : "Listing closed and moved to Resolved.");}catch(reason){setError(reason instanceof Error?reason.message:"The listing could not be closed.");}finally{setSaving(false);}}
  async function reopen(){setSaving(true);setError("");setMessage("");try{const response=await fetch(`/api/animals/${encodeURIComponent(id)}/outcome`,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({reason:"Urgent shelter listing reopened"})});const data=await response.json();if(!response.ok)throw new Error(data.error??"The listing could not be reopened.");await patch({publicOutcomeMessage:null,urgency,publicShareEnabled:false},"Urgent listing reopened. The previous resolution remains in its history.");}catch(reason){setError(reason instanceof Error?reason.message:"The listing could not be reopened.");setSaving(false);}}
  useEffect(() => {
    if (message === "Urgent listing published.") shareHeading.current?.focus();
    if (message === unpublishedMessage) unpublishedHeading.current?.focus();
  }, [message]);

  function buildPost(publicUrl: string) {
    if (!animal) return "";
    const animalName=animal.public_name || animal.name || animal.temporary_name || "This urgent animal";
    const details=[animal.public_species || animal.species,animal.public_breed_or_type || animal.breed_or_type].filter(Boolean).join(" · ");
    const time=animal.urgent_deadline_at ? Date.parse(animal.urgent_deadline_at) : NaN;
    const deadlineLabel=Number.isFinite(time)
      ? new Intl.DateTimeFormat("en-US",{dateStyle:"long",timeStyle:"long"}).format(time)
      : "";
    const deadlineLine=deadlineLabel
      ? time<=Date.now()
        ? `Deadline passed (${deadlineLabel}). Check the live listing for current status.`
        : `Deadline: ${deadlineLabel}`
      : "";
    return [`URGENT: ${animalName} needs help`,animal.organization_name,details,
      animal.public_need || animal.public_summary,deadlineLine,
      `View the full listing and offer help: ${publicUrl}`].filter(Boolean).join("\n\n");
  }

  if(loading)return <div style={notice}>Loading listing…</div>;
  if(!animal)return <div role="alert" style={{...notice,background:C.peach}}>{error||"Listing not found."}</div>;
  const resolved=Boolean(animal.outcome_status);
  const pendingTransfer=animal.pending_transfer;
  const isDraft = !resolved && !animal.public_share_enabled;
  const documentId = animal.photo?.document_id;
  const busy = saving || photoSaving;
  const photoChoices = documentId ? <fieldset style={photoChoice} disabled={busy}>
    <legend>Photo when publishing</legend>
    <label style={checkLabel}><input type="radio" name="photo-visibility" checked={photoVisibility === "public"} onChange={() => setPhotoVisibility("public")}/> Include this photo</label>
    <label style={checkLabel}><input type="radio" name="photo-visibility" checked={photoVisibility === "private"} onChange={() => setPhotoVisibility("private")}/> Keep it private</label>
  </fieldset> : null;
  return <div><a href="/shelter-express/animals" style={back}>← Back to urgent animals</a><p style={eyebrow}>Shelter Express</p><h1 style={title}>{name||shelterId||"Urgent animal"}</h1><p style={intro}>{resolved?"This listing is resolved and no longer appears publicly. You can review it or reopen it.":"Update the public urgent listing without creating a full shelter-management record."}</p>
    {error?<div role="alert" style={{...notice,background:C.peach,color:"#A9362B"}}>{error}</div>:null}{message?<div role="status" style={{...notice,background:C.mint}}>{message}</div>:null}
    {resolved?<section style={{...panel,background:C.mint}}><h2 style={sectionTitle}>Resolved: {animal.outcome_status?.replaceAll("_"," ")}</h2><p style={smallText}>{animal.outcome_date?`Closed ${new Date(animal.outcome_date).toLocaleDateString()}.`:"This listing is closed."} {animal.public_outcome_message}</p><button onClick={reopen} disabled={saving} style={primary}>Reopen urgent listing</button></section>:null}
    {animal.public_share_enabled && !resolved ? <section style={{ ...panel, background: C.mint }}>
      <h2 ref={shareHeading} tabIndex={-1} style={sectionTitle}>Share this urgent animal</h2>
      <p style={smallText}>Copy a ready-to-use link or social post.</p>
      <UrgentListingShare key={`${id}:${animal.updated_at ?? ""}`} animalId={id} buildPost={buildPost}/>
    </section> : null}
    {isDraft && !preview ? <section aria-labelledby="unpublished-listing" style={panel}>
      <h2 id="unpublished-listing" ref={unpublishedHeading} tabIndex={-1} style={sectionTitle}>Unpublished</h2>
      <p style={smallText}>This listing is private. New offers are paused, and existing offers and approved tags stay open.</p>
      <a href={`/shelter-express/offers?animalId=${encodeURIComponent(id)}&view=all`} style={{ ...shareSecondary, textDecoration: "none" }}>Review existing offers</a>
    </section> : null}
    {pendingTransfer?<section style={{...panel,background:C.mint,borderLeft:`5px solid ${C.coral}`}}><h2 style={sectionTitle}>Awaiting transfer to {pendingTransfer.receiving_organization_name}</h2><p style={smallText}>{pendingTransfer.approved_at ? `This rescue tag was approved ${new Date(pendingTransfer.approved_at).toLocaleString()}. ` : ""}Keep this urgent listing open until the receiving rescue confirms physical custody. To cancel the handoff, withdraw approval under Rescue &amp; Tag Offers.</p><a href={`/shelter-express/offers?offerId=${encodeURIComponent(pendingTransfer.offer_id)}`} style={{...primary,textDecoration:"none"}}>View approved tag</a></section>:null}
    <div hidden={Boolean(preview)}>
    <form onSubmit={save} style={panel}><h2 style={sectionTitle}>Listing details</h2><div style={twoColumns}><label style={label}>Name or nickname<input value={name} onChange={e=>setName(e.target.value)} style={input}/></label><label style={label}>Shelter ID<input value={shelterId} onChange={e=>setShelterId(e.target.value)} style={input}/></label></div><div style={twoColumns}><label style={label}>Species<select value={species} onChange={e=>setSpecies(e.target.value)} style={input}><option>Dog</option><option>Cat</option><option>Other</option></select></label><label style={label}>Urgency<select value={urgency} onChange={e=>setUrgency(e.target.value)} style={input}><option value="urgent">Urgent</option><option value="critical">Critical</option></select></label></div><label style={label}>Breed or description<input value={breed} onChange={e=>setBreed(e.target.value)} style={input}/></label><div id="urgent-deadline" style={{scrollMarginTop:160}}><DeadlineField value={deadline} onChange={setDeadline}/></div><label style={label}>Public summary<textarea rows={3} value={summary} onChange={e=>setSummary(e.target.value)} style={input}/></label>
      <div id="urgent-help-needed" tabIndex={-1} style={{scrollMarginTop:160}}>
        <p>Clear a help type once help is confirmed, then save the listing. The original offer stays in Rescue &amp; Tag Offers.</p>
        <UrgentHelpFields value={helpTypes} onChange={setHelpTypes}/>
      </div>
      <div style={label}>
        <label htmlFor="listing-help">What help is needed?</label>
        <textarea id="listing-help" ref={helpField} rows={5} value={need} style={input} aria-invalid={helpInvalid || undefined}
          aria-describedby={helpInvalid ? "listing-help-hint listing-help-error" : isDraft ? "listing-help-hint" : undefined}
          onChange={event => { setNeed(event.target.value); if (hasUrgentHelpDescription(event.target.value)) setHelpInvalid(false); }}/>
        {isDraft ? <span id="listing-help-hint" style={smallText}>Required to publish. Optional when saving a draft.</span> : null}
        {helpInvalid ? <span id="listing-help-error" role="alert" style={fieldError}>{urgentHelpDescriptionRequired}</span> : null}
      </div><label style={label}>External shelter listing URL<input type="url" value={externalUrl} onChange={e=>setExternalUrl(e.target.value)} placeholder="https://" style={input}/></label>
      {!resolved ? <section aria-label="Profile photo" style={photoSection}>
        <h3 style={photoHeading}>Profile photo</h3>
        {documentId ? <img src={shelterProfilePhotoUrl(animalPath, documentId)} alt="Saved profile photo" style={photoPreview}/> : <p style={smallText}>No profile photo is selected.</p>}
        {isDraft ? <>
          <p style={smallText}>The draft and its photo are visible to your shelter.</p>
          <label style={label}>{documentId ? "Replacement photo" : "Add a photo"}
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} ref={replacementInput} onChange={event => {
              setReplacement(event.target.files?.[0] ?? null);
              replacementDocument.current = null;
            }} style={input}/>
          </label>
          {replacement ? <button type="button" disabled={busy} onClick={() => void replacePhoto()} style={shareSecondary}>{photoSaving ? "Saving photo…" : documentId ? "Replace photo" : "Save photo"}</button> : null}
          {photoChoices}
        </> : null}
      </section> : null}
      <div style={listingActions}>
        {isDraft ? <>
          <button type="submit" value="draft" disabled={busy} style={shareSecondary}>Save draft</button>
          <button type="button" ref={previewButton} onClick={openPreview} disabled={busy} style={shareSecondary}>Preview listing</button>
          <button type="submit" value="publish" disabled={busy} style={primary}>Publish listing</button>
        </> : <>
          <button type="submit" disabled={busy} style={primary}>Save listing</button>
          {!resolved ? <button type="button" onClick={temporarilyUnpublish} disabled={busy} style={shareSecondary}>Unpublish temporarily</button> : null}
        </>}
      </div></form>
    </div>
    {isDraft && preview ? <section aria-labelledby="listing-preview" style={panel}>
      <h2 id="listing-preview" ref={previewHeading} tabIndex={-1} style={sectionTitle}>Urgent listing preview</h2>
      <p style={smallText}>This private preview uses your current edits.</p>
      {photoChoices}
      <div style={previewCard}>
        <UrgentAnimalCard photoAlt="Photo as it would appear on the public card" animal={{
          name: name.trim() || shelterId.trim() || null,
          species: species.trim() || null,
          breed_or_type: breed.trim() || null,
          urgency: urgency === "critical" ? "critical" : "urgent",
          organization_name: animal.organization_name || "Shelter",
          organization_city: animal.organization_city ?? null,
          organization_county: animal.organization_county ?? null,
          organization_state: animal.organization_state ?? null,
          urgent_deadline_at: preview.deadline,
          urgent_help_types: helpTypes,
          public_need: need.trim() || null,
          public_summary: summary.trim() || null,
          photo_url: documentId && photoVisibility === "public" ? shelterProfilePhotoUrl(animalPath, documentId) : null,
        }}/>
      </div>
      <button type="button" onClick={() => {
        restorePreviewFocus.current = true;
        setPreview(null);
      }} style={primary}>Back to editing</button>
    </section> : null}
    {!preview&&!resolved&&!pendingTransfer?<section style={{...panel,borderColor:"#E9B9B4"}}><h2 style={sectionTitle}>Close urgent listing</h2><p style={smallText}>Use this to record an outcome, close open offers and tag requests, and send closure updates. Use Unpublish temporarily to pause new offers while keeping existing ones open.</p><label style={label}>Resolution<select value={outcome} onChange={e=>setOutcome(e.target.value)} style={input}><option value="transferred">Transferred to rescue</option><option value="adopted">Adopted</option><option value="returned_to_owner">Returned to owner</option><option value="no_longer_urgent">No longer urgent</option><option value="euthanized">Euthanized</option><option value="other">Other</option></select></label><label style={label}>Optional public outcome message<textarea rows={3} value={outcomeMessage} onChange={e=>setOutcomeMessage(e.target.value)} style={input}/></label><button type="button" onClick={close} disabled={saving} style={danger}>Close and unpublish listing</button></section>:null}
  </div>;
}

const back:React.CSSProperties={display:"inline-block",marginBottom:22,color:C.coral,fontWeight:800,textDecoration:"none"};const eyebrow:React.CSSProperties={margin:"0 0 8px",color:C.coral,fontSize:12,fontWeight:800,letterSpacing:".1em",textTransform:"uppercase"};const title:React.CSSProperties={margin:0,color:C.navy,fontSize:38};const intro:React.CSSProperties={maxWidth:760,color:C.muted,lineHeight:1.6};const notice:React.CSSProperties={padding:16,border:`1px solid ${C.border}`,color:C.navy,margin:"16px 0"};const panel:React.CSSProperties={display:"grid",gap:15,maxWidth:780,marginTop:22,padding:20,border:`1px solid ${C.border}`,background:"#fff"};const sectionTitle:React.CSSProperties={margin:0,color:C.navy,fontSize:22};const smallText:React.CSSProperties={margin:0,color:C.muted,lineHeight:1.5};const twoColumns:React.CSSProperties={display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:14};const label:React.CSSProperties={display:"grid",gap:6,color:C.navy,fontSize:13,fontWeight:800};const input:React.CSSProperties={width:"100%",boxSizing:"border-box",padding:"10px 11px",border:`1px solid ${C.border}`,background:"#fff",color:C.navy,font:"inherit"};const checkLabel:React.CSSProperties={display:"flex",gap:8,alignItems:"center",color:C.navy,fontWeight:800};const primary:React.CSSProperties={justifySelf:"start",padding:"11px 16px",border:0,background:C.navy,color:"#fff",fontWeight:800,cursor:"pointer"};const danger:React.CSSProperties={...primary,background:"#A9362B"};

const shareSecondary: React.CSSProperties = {...primary, background:"#fff", color:C.navy, border:`1px solid ${C.border}`};

const photoSection: React.CSSProperties = { display: "grid", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 16 };
const photoHeading: React.CSSProperties = { margin: 0, color: C.navy };
const photoPreview: React.CSSProperties = { width: 180, maxWidth: "100%", height: 140, objectFit: "contain", background: "#F4F6F8", border: `1px solid ${C.border}` };
const photoChoice: React.CSSProperties = { display: "grid", gap: 8, border: `1px solid ${C.border}`, color: C.navy, margin: 0, padding: 12 };
const listingActions: React.CSSProperties = { display: "flex", gap: 10, flexWrap: "wrap" };

const previewCard: React.CSSProperties = { width: "100%", maxWidth: 420 };

const fieldError: React.CSSProperties = { color: "#A9362B" };
