"use client";

import { useEffect, useMemo, useState } from "react";
import {
  canReviewShelterOffer,
  isActiveAcceptedShelterOffer,
  isBackupShelterHelpOffer,
  isOpenShelterOffer,
  shelterOfferNeedsAction,
} from "@/lib/shelter-offer-queues";
import type { CoverableHelpNeed } from "@/lib/shelter-covered-help";
import type { VisitorDecisionEmail } from "@/lib/shelter-visitor-decision-email";
import { isUrgentHelpType, urgentHelpTypes, type UrgentHelpType } from "@/lib/urgent-help";

import { compareShelterTagApprovals, isAwaitingShelterTransfer, isShelterPickupFollowUpDue, type ShelterPickupOffer } from "@/lib/shelter-tag-pickup";

type Offer = ShelterPickupOffer & {
  id: string; animal_id: string; animal_name: string;
  contact_name: string; contact_email: string; contact_phone: string | null;
  city: string | null; postal_code: string | null; availability: string | null;
  household_info: string | null; message: string | null;
  urgency: string | null; created_at: string; updated_at: string | null;
  internal_notes: string;
  placed_with_another_rescue: boolean;
  withdrawn_by_rescue: boolean;
  withdrawn_by_visitor: boolean;
  closed_without_completion: boolean;
  help_completed: boolean;
  coverable_help_need: CoverableHelpNeed | null;
  help_need_covered: boolean;
  visitor_email: VisitorDecisionEmail | null;
  listing_resolved: boolean;
  urgent_listing_published: boolean | null;
  requesting_organization_name: string | null;
  receiving_organization_name: string | null; transfer_confirmed_by_email: string | null;
};
type Activity = { id: string; offer_id: string; action: string; previous_status: string | null; new_status: string | null; note: string | null; created_at: string; actor_email: string };
type OfferKind = "all" | "tag_request" | "help";
type Filter = "needs_action" | "open" | "backup" | "all" | "accepted" | "transferred" | "closed";

const C = { navy: "#1E3A5F", coral: "#E85C56", muted: "#4A5D75", border: "#DCE4EC", mint: "#DCF0E8", pink: "#F2D6DC" };
const closedStatuses = new Set(["declined", "closed"]);

export default function ShelterOffersPage() {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [linkedOfferId, setLinkedOfferId] = useState("");
  const [animalId, setAnimalId] = useState("");
  const [helpType, setHelpType] = useState<UrgentHelpType | "">("");
  const [kind, setKind] = useState<OfferKind>("all");
  const [filter, setFilter] = useState<Filter>("needs_action");
  const [waitingOnly, setWaitingOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [decision, setDecision] = useState<{
    id: string;
    action: "withdraw_approval" | "close_without_completion";
    note: string;
  } | null>(null);
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [closedOffer, setClosedOffer] = useState<(Pick<Offer, "id" | "animal_id"> & {
    withoutCompletion: boolean;
  }) | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedView = params.get("view");
    const requestedOffer = params.get("offerId");
    const requestedKind = params.get("kind");
    setAnimalId(params.get("animalId") ?? "");
    const requestedHelp = params.get("help");
    if (!requestedOffer && !requestedHelp && requestedKind === "tag_request" && requestedView === "accepted") {
      setWaitingOnly(params.get("pickup") === "48h");
    }
    if (isUrgentHelpType(requestedHelp)) {
      setHelpType(requestedHelp);
      setKind("help");
    } else if (requestedKind === "tag_request" || requestedKind === "help") {
      setKind(requestedKind);
    }
    if (requestedView === "backup") {
      setKind("help");
      setFilter("backup");
    } else if (["needs_action", "open", "all", "accepted", "transferred", "closed"].includes(requestedView ?? "")) {
      setFilter(requestedView as Filter);
    }
    fetch("/api/shelter-express/offers", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401 && requestedOffer && /^[0-9a-f-]{36}$/i.test(requestedOffer)) {
          const next = `/shelter-express/offers?offerId=${requestedOffer}`;
          window.location.replace(`/login?portal=shelter&next=${encodeURIComponent(next)}`);
          return;
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Offers could not be loaded.");
        const records: Offer[] = data.offers ?? [];
        setOffers(records);
        if (requestedOffer) {
          setLinkedOfferId(requestedOffer);
          const linked = records.find((offer) => offer.id === requestedOffer);
          if (linked) {
            setKind("all");
            setHelpType("");
            setAnimalId("");
            setFilter(linked.transfer_completed_at ? "transferred"
              : closedStatuses.has(linked.status) ? "closed"
                : isBackupShelterHelpOffer(linked) ? "backup"
                  : linked.status === "accepted" ? "accepted" : "needs_action");
          }
        }
        setActivities(data.activities ?? []);
        setNotes(Object.fromEntries((data.offers ?? []).map((offer: Offer) => [offer.id, offer.internal_notes ?? ""])));
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Offers could not be loaded."))
      .finally(() => setLoading(false));
  }, []);

  const selectedAnimalName = animalId ? offers.find((offer) => offer.animal_id === animalId)?.animal_name : null;
  const matchingOffers = useMemo(() => offers.filter((offer) =>
    (!linkedOfferId || offer.id === linkedOfferId)
    && (!animalId || offer.animal_id === animalId)
    && (!helpType || offer.offer_type === helpType)
    && (kind === "all" || (kind === "tag_request") === (offer.offer_type === "tag_request"))
  ), [linkedOfferId, animalId, helpType, kind, offers]);

  function updateFilterUrl(key: "animalId" | "help" | "view" | "offerId" | "kind" | "pickup", value: string) {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    window.history.replaceState(null, "", url);
  }

  function selectHelpType(value: string) {
    const selected = isUrgentHelpType(value) ? value : "";
    setHelpType(selected);
    updateFilterUrl("help", selected);
    if (selected) {
      setKind("help");
      updateFilterUrl("kind", "help");
    }
  }

  function selectWaitingOnly(selected: boolean) {
    setWaitingOnly(selected);
    updateFilterUrl("pickup", selected ? "48h" : "");
  }

  function selectView(value: Filter) {
    if (value !== "accepted" && waitingOnly) selectWaitingOnly(false);
    setFilter(value);
    updateFilterUrl("view", value === "needs_action" ? "" : value);
  }

  const queues = useMemo(() => ({
    needs_action: matchingOffers.filter(shelterOfferNeedsAction),
    open: matchingOffers.filter(isOpenShelterOffer),
    backup: matchingOffers.filter(isBackupShelterHelpOffer),
    all: matchingOffers,
    accepted: matchingOffers.filter(isActiveAcceptedShelterOffer),
    transferred: matchingOffers.filter((offer) => Boolean(offer.transfer_completed_at)),
    closed: matchingOffers.filter((offer) => closedStatuses.has(offer.status)),
  }), [matchingOffers]);

  const awaitingTransferView = kind === "tag_request" && filter === "accepted";
  const now = Date.now();
  const followUpCount = awaitingTransferView
    ? queues.accepted.filter((offer) => isShelterPickupFollowUpDue(offer, now)).length : 0;
  const visibleOffers = awaitingTransferView
    ? queues.accepted
        .filter((offer) => !waitingOnly || isShelterPickupFollowUpDue(offer, now))
        .sort(compareShelterTagApprovals)
    : queues[filter];

  async function update(id: string, status: string, details?: NonNullable<typeof decision>) {
    if (!details && ["declined", "closed"].includes(status)) {
      const action = status === "declined" ? "decline this offer" : "close this offer";
      if (!window.confirm(`Are you sure you want to ${action}? The record will remain in history.`)) return;
    }
    setWorkingId(id); setError(""); setMessage(""); setClosedOffer(null);
    try {
      const response = await fetch("/api/shelter-express/offers", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offerId: id, status, ...(details ? { action: details.action, note: details.note } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "The offer could not be updated.");
      setOffers((rows) => rows.map((row) => row.id === id ? {
        ...row,
        status,
        closed_without_completion: data.closedWithoutCompletion === true || row.closed_without_completion,
        help_completed: data.helpCompleted === true || (row.status === status && row.help_completed),
        coverable_help_need: status === row.status ? row.coverable_help_need : null,
        visitor_email: data.visitorEmail ?? (status === row.status ? row.visitor_email : null),
        approved_at: row.offer_type === "tag_request" && status === "accepted"
          ? data.activity?.created_at ?? row.approved_at : row.approved_at,
      } : row));
      if (data.activity) setActivities((rows) => data.privateActivity
        ? [data.privateActivity, data.activity, ...rows]
        : [data.activity, ...rows]);
      const savedOffer = offers.find((offer) => offer.id === id);
      const isTag = savedOffer?.offer_type === "tag_request";
      if ((data.helpCompleted || data.closedWithoutCompletion) && savedOffer) {
        setClosedOffer({ ...savedOffer, withoutCompletion: data.closedWithoutCompletion === true });
      }
      if (details) setDecision(null);
      const savedMessage = data.closedWithoutCompletion ? "Closed without completion. The offer is in Closed."
        : details?.action === "withdraw_approval"
        ? "Approval withdrawn. The request is back under review."
        : data.helpCompleted ? "Help completed. The offer is in Closed."
        : isTag && status === "accepted" ? "Tag approved. The rescue can coordinate pickup and confirm receipt." : statusMessage(status);
      setMessage(data.emailSent === false
        ? `${savedMessage} The ${isTag ? "rescue contact" : "visitor"} email could not be sent.`
        : savedMessage);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The offer could not be updated.");
    } finally { setWorkingId(""); }
  }

  async function markHelpCovered(offer: Offer) {
    const need = offer.coverable_help_need;
    const label = urgentHelpTypes.find((option) => option.value === need?.type)?.label;
    if (!need || !label || workingId) return;
    if (!window.confirm(`Mark ${label} covered for ${offer.animal_name}? This removes it from the listing’s help needs. Open offers for this need stay open under Backup help offers.`)) return;

    setWorkingId(offer.id);
    setError("");
    setMessage("");
    setClosedOffer(null);
    try {
      const response = await fetch("/api/shelter-express/offers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_help_covered", offerId: offer.id, need }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) {
          setOffers((rows) => rows.map((row) =>
            row.animal_id === offer.animal_id ? { ...row, coverable_help_need: null } : row
          ));
        }
        throw new Error(data.error ?? "The help need could not be updated.");
      }
      setOffers((rows) => rows.map((row) => {
        if (row.animal_id !== offer.animal_id) return row;
        return {
          ...row,
          help_need_covered: row.offer_type === need.type || row.help_need_covered,
          coverable_help_need: row.coverable_help_need && row.coverable_help_need.type !== need.type
            ? { ...row.coverable_help_need, listingVersion: data.listingVersion } : null,
        };
      }));
      if (data.activity) setActivities((rows) => [data.activity, ...rows]);
      setMessage(`${label} marked covered.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The help need could not be updated.");
    } finally {
      setWorkingId("");
    }
  }

  async function retryVisitorEmail(offer: Offer) {
    if (!offer.visitor_email?.canRetry) return;
    setWorkingId(offer.id); setError(""); setMessage(""); setClosedOffer(null);
    try {
      const response = await fetch("/api/shelter-express/offers", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "retry_visitor_email",
          offerId: offer.id,
          decisionId: offer.visitor_email.decisionId,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) {
          setOffers((rows) => rows.map((row) => row.id === offer.id ? { ...row, visitor_email: null } : row));
        }
        throw new Error(data.error ?? "The visitor email could not be retried.");
      }
      setOffers((rows) => rows.map((row) =>
        row.id === offer.id ? { ...row, visitor_email: data.visitorEmail } : row
      ));
      setMessage(visitorEmailStatus(data.visitorEmail));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The visitor email could not be retried.");
    } finally { setWorkingId(""); }
  }

  async function saveNote(id: string) {
    setWorkingId(id); setError(""); setMessage(""); setClosedOffer(null);
    try {
      const response = await fetch("/api/shelter-express/offers", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offerId: id, action: "save_note", note: notes[id] ?? "" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "The private note could not be saved.");
      setOffers((rows) => rows.map((row) => row.id === id ? { ...row, internal_notes: data.offer.internal_notes, updated_at: data.offer.updated_at } : row));
      if (data.activity) setActivities((rows) => [data.activity, ...rows]);
      setMessage("Private note saved to the offer history.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The private note could not be saved.");
    } finally { setWorkingId(""); }
  }

  return <div>
    <p style={eyebrow}>Coordination</p><h1 style={title}>Rescue &amp; Tag Offers</h1>
    <p style={intro}>Review rescue interest, tag requests, foster help, transport, and other offers submitted for your urgent animals.</p>
    {error ? <div role="alert" style={{ ...notice, color: "#B93A2E", background: "#FBE3DA" }}>{error}</div> : null}
    {message ? <div style={{ ...notice, background: C.mint }}>
      <div role="status">{message}</div>
      {closedOffer ? <div style={actions}>
        <a href={`/shelter-express/offers?offerId=${encodeURIComponent(closedOffer.id)}`} style={secondary}>View closed offer</a>
        {closedOffer.withoutCompletion
          ? <a href={otherHelpOffersHref(closedOffer.animal_id)} style={secondary}>Review other offers</a>
          : <a href={`/shelter-express/animals/${encodeURIComponent(closedOffer.animal_id)}#urgent-help-needed`} style={secondary}>Review help needed</a>}
      </div> : null}
    </div> : null}

    <section aria-label="Offer type" style={filterPanel}>
      {([["all", "All offer types"], ["tag_request", "Rescue tags"], ["help", "Help offers"]] as const).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={kind === key} onClick={() => {
          setKind(key);
          updateFilterUrl("kind", key === "all" ? "" : key);
          if (key === "tag_request") {
            selectHelpType("");
            if (filter === "backup") selectView("needs_action");
          } else if (waitingOnly) selectWaitingOnly(false);
          if (key === "help" && filter === "transferred") selectView("needs_action");
        }} style={{ ...filterButton, ...(kind === key ? activeFilterButton : {}) }}>{label}</button>
      )}
    </section>

    <section aria-label="Animal and help filters" style={filterPanel}>
      {linkedOfferId ? <button type="button" style={filterButton} onClick={() => {
        setLinkedOfferId("");
        updateFilterUrl("offerId", "");
      }}>Show all offers</button> : null}
      {!loading && linkedOfferId && !offers.some((offer) => offer.id === linkedOfferId)
        ? <p role="status">This offer is unavailable for the signed-in shelter.</p> : null}
      {animalId ? <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span><strong>Animal</strong> {selectedAnimalName || "Selected animal"}</span>
        <button type="button" style={filterButton} onClick={() => {
          setAnimalId("");
          updateFilterUrl("animalId", "");
        }}>Clear animal filter</button>
      </div> : null}
      {kind !== "tag_request" ? <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <label>Help type{" "}
          <select value={helpType} onChange={(event) => {
            selectHelpType(event.target.value);
            if (event.target.value && filter === "transferred") selectView("needs_action");
          }} style={filterButton}>
            <option value="">All help types</option>
            {urgentHelpTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        {helpType ? <button type="button" style={filterButton} onClick={() => selectHelpType("")}>Clear help type</button> : null}
      </div> : null}
    </section>

    <section aria-label="Offer filters" style={filterPanel}>
      {([["needs_action", "Needs action"], ["open", "Open offers"], ["backup", "Backup help offers"], ["all", "All"], ["accepted", kind === "tag_request" ? "Awaiting transfer" : kind === "help" ? "Moving forward" : "Approved or moving forward"], ["transferred", "Transferred"], ["closed", "Closed"]] as Array<[Filter, string]>).filter(([key]) => (kind !== "help" || key !== "transferred") && (kind !== "tag_request" || key !== "backup")).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={filter === key} onClick={() => selectView(key)} style={{ ...filterButton, ...(filter === key ? activeFilterButton : {}) }}>{label} ({queues[key].length})</button>
      )}
    </section>

    {awaitingTransferView ? <section aria-label="Pickup follow-up" style={filterPanel}>
      <button type="button" aria-pressed={waitingOnly} onClick={() => selectWaitingOnly(!waitingOnly)}
        style={{ ...filterButton, ...(waitingOnly ? activeFilterButton : {}) }}>Waiting 48 hours or more ({followUpCount})</button>
    </section> : null}

    {loading ? <div style={notice}>Loading offers…</div> : null}
    {!loading && !error && animalId && !selectedAnimalName ? <div style={{ ...notice, background: C.mint }}>No offers for this animal.</div> : null}
    {!loading && !animalId && offers.length === 0 ? <div style={{ ...notice, background: C.mint }}><strong>No offers have been submitted yet.</strong><div style={{ marginTop: 5 }}>New help offers will appear here and stay connected to the animal listing.</div></div> : null}
    {!loading && (!animalId || selectedAnimalName) && offers.length > 0 && visibleOffers.length === 0 ? <div style={{ ...notice, background: C.mint }}><strong>You&apos;re all caught up.</strong><div style={{ marginTop: 5 }}>{waitingOnly ? "No approved tags have been waiting 48 hours or more." : "There are no offers in this queue."}</div></div> : null}

    <div style={{ display: "grid", gap: 14 }}>{visibleOffers.map((offer) => {
      const isTag = offer.offer_type === "tag_request";
      const coordinatingHelp = !isTag && offer.status === "accepted" && !offer.transfer_completed_at;
      const coverableLabel = urgentHelpTypes.find((option) => option.value === offer.coverable_help_need?.type)?.label;
      const coveredLabel = offer.help_need_covered
        ? urgentHelpTypes.find((option) => option.value === offer.offer_type)?.label : undefined;
      const showCloseForm = decision?.id === offer.id;
      const withoutCompletion = decision?.action === "close_without_completion";
      const showWithdrawalFollowUp = isTag && offer.withdrawn_by_rescue && offer.status === "closed"
        && !offer.transfer_completed_at && !offer.listing_resolved && typeof offer.urgent_listing_published === "boolean";
      const legacyRescue = isTag ? offer.household_info?.match(/^Rescue organization: ([^\n]+)(?:\n\n|$)/) : null;
      const rescueName = offer.requesting_organization_name || legacyRescue?.[1]?.trim();
      const background = legacyRescue ? offer.household_info?.slice(legacyRescue[0].length).trim() : offer.household_info;

      return <article key={offer.id} style={card}>
        <div style={cardHeader}><div><div style={offerType}>{labelFor(offer.offer_type)}</div><h2 style={animalName}>{offer.animal_name}</h2>{isTag && rescueName ? <p style={submitted}><strong>Requesting rescue:</strong> {rescueName}</p> : null}<p style={submitted}>Submitted {new Date(offer.created_at).toLocaleDateString()}</p>{offer.transfer_completed_at?<p style={submitted}>Transfer completed {new Date(offer.transfer_completed_at).toLocaleString()}</p>:null}</div><span style={{ ...badge, background: offer.status === "accepted" ? C.mint : C.pink }}>{offer.transfer_completed_at?"Transferred":offer.listing_resolved?"Listing resolved":offer.withdrawn_by_rescue?"Withdrawn by rescue":offer.withdrawn_by_visitor?"Withdrawn by visitor":offer.closed_without_completion?"Closed without completion":offer.help_completed?"Help completed":offer.placed_with_another_rescue?(isTag?"Placed with Another Rescue":"Closed after transfer"):offer.status==="accepted"&&offer.offer_type==="tag_request"?"Awaiting Rescue Confirmation":labelFor(offer.status)}</span></div>
        {coveredLabel && isBackupShelterHelpOffer(offer) && <p style={messagePanel}><strong>{coveredLabel} already covered</strong></p>}
        <div style={detailsGrid}><Detail label={isTag ? "Rescue contact" : "From"} value={offer.contact_name}/><Detail label="Location" value={[offer.city, offer.postal_code].filter(Boolean).join(" · ") || "Not provided"}/><Detail label={isTag ? "Proposed pickup timing" : "Availability"} value={offer.availability || "Not provided"}/>{isAwaitingShelterTransfer(offer) ? <Detail label="Approved at" value={offer.approved_at ? new Date(offer.approved_at).toLocaleString() : "Not recorded"}/> : null}<Detail label="Animal priority" value={offer.urgency ? labelFor(offer.urgency) : "Not marked"}/></div>
        {background ? <DetailPanel label={isTag ? "Additional rescue information" : "Household or relevant experience"} value={background}/> : null}
        {offer.message ? <DetailPanel label="Message" value={offer.message}/> : null}
        {offer.visitor_email && <section style={messagePanel} aria-label="Visitor decision email">
          <strong>{visitorEmailStatus(offer.visitor_email)}</strong>
          {offer.visitor_email.state === "failed" && !offer.visitor_email.canRetry && <p>
            The retry window has ended. Email the visitor directly to follow up.
          </p>}
          {offer.visitor_email.canRetry && <div style={actions}>
            <ActionButton label="Retry email" onClick={() => void retryVisitorEmail(offer)} disabled={Boolean(workingId)}/>
          </div>}
        </section>}
        <div style={actions}>
          {coordinatingHelp ? (
            <a href={helpOfferEmailHref(offer)} style={primary}>Email about this offer</a>
          ) : (
            <a href={`mailto:${offer.contact_email}?subject=${encodeURIComponent(`Your offer to help ${offer.animal_name}`)}`} style={primary}>Email {offer.contact_name}</a>
          )}
          {offer.contact_phone ? <a href={`tel:${offer.contact_phone}`} style={secondary}>Call {offer.contact_phone}</a> : null}
          {offer.transfer_completed_at ? (
            <a href={`/shelter-express/transfers/${encodeURIComponent(offer.id)}`} style={secondary}>Open transfer record</a>
          ) : !offer.withdrawn_by_rescue ? (
            <a href={`/shelter-express/animals/${offer.animal_id}`} style={secondary}>View urgent animal</a>
          ) : null}
          {coverableLabel && <ActionButton label={`Mark ${coverableLabel} covered`} onClick={() => void markHelpCovered(offer)} disabled={Boolean(workingId)}/>}
          {coveredLabel && offer.help_completed && (
            <a href={`/shelter-express/offers?${new URLSearchParams({
              animalId: offer.animal_id, kind: "help", help: offer.offer_type, view: "open",
            })}`} style={secondary}>Review remaining {coveredLabel} offers</a>
          )}
          {!isTag && !offer.transfer_completed_at && !offer.listing_resolved && !offer.placed_with_another_rescue ? (
            <a href={`/shelter-express/animals/${offer.animal_id}#urgent-help-needed`} style={secondary}>Review help needed</a>
          ) : null}
        </div>
        {offer.transfer_completed_at?<div style={completedTransfer}><strong>Custody transferred to {offer.receiving_organization_name||"the receiving rescue"}.</strong><span>Confirmed {new Date(offer.transfer_completed_at).toLocaleString()}{offer.transfer_confirmed_by_email?` by ${offer.transfer_confirmed_by_email}`:""}.</span><span>This permanent record is now read-only. The receiving rescue manages the animal&apos;s current record.</span></div>:offer.listing_resolved?<div style={completedTransfer}>The offer closed when the listing was resolved. This record remains in Closed.</div>:offer.withdrawn_by_rescue?<div style={completedTransfer}>
          <span>The rescue withdrew this tag request. This record remains in Closed.</span>
          {showWithdrawalFollowUp ? <>
            <span><strong>Urgent listing status</strong> {offer.urgent_listing_published ? "Published" : "Unpublished"}</span>
            <div style={actions}>
              <a href={`/shelter-express/animals/${encodeURIComponent(offer.animal_id)}`} style={secondary}>Manage urgent listing</a>
              <a href={`/shelter-express/offers?animalId=${encodeURIComponent(offer.animal_id)}&kind=tag_request&view=needs_action`} style={secondary}>Review other rescue tags</a>
            </div>
          </> : null}
        </div>:offer.withdrawn_by_visitor?<div style={completedTransfer}>The visitor withdrew their offer. This record remains in Closed.</div>:offer.closed_without_completion?<div style={completedTransfer}>
          <span>The shelter closed this offer without marking the help complete.</span>
          <div style={actions}><a href={otherHelpOffersHref(offer.animal_id)} style={secondary}>Review other offers</a></div>
        </div>:offer.placed_with_another_rescue?<div style={completedTransfer}><strong>{isTag?"This request closed when the animal transferred to another rescue.":"This help offer closed when the animal transferred to a rescue."}</strong><span>The record remains in Closed.</span></div>:<div style={workflow}>
          <div><strong style={{ color: C.navy }}>Review status</strong><div style={workflowHelp}>{coordinatingHelp ? "Contact the person who offered help to confirm the details. Close the offer when the help is complete." : helpForStatus(offer.status)}</div></div>
          <div style={workflowActions}>
            {offer.status === "new" ? <ActionButton label="Start review" onClick={() => void update(offer.id, "reviewing")} disabled={workingId === offer.id}/> : null}
            {["new", "reviewing"].includes(offer.status) ? <ActionButton label="Mark contacted" onClick={() => void update(offer.id, "contacted")} disabled={workingId === offer.id}/> : null}
            {canReviewShelterOffer(offer) ? <ActionButton label={isTag ? "Approve tag" : "Move forward"} onClick={() => void update(offer.id, "accepted")} disabled={workingId === offer.id} primary/> : null}
            {canReviewShelterOffer(offer) ? <ActionButton label="Decline" onClick={() => void update(offer.id, "declined")} disabled={workingId === offer.id} danger/> : null}
            {coordinatingHelp ? <>
              <ActionButton label="Close completed offer" onClick={() => void update(offer.id, "closed")} disabled={workingId === offer.id || showCloseForm}/>
              <ActionButton label="Close without completing" onClick={() => setDecision({ id: offer.id, action: "close_without_completion", note: "" })} disabled={workingId === offer.id || showCloseForm}/>
            </> : null}
            {offer.status === "accepted" && offer.offer_type === "tag_request" ? <ActionButton label="Withdraw approval" onClick={() => setDecision({ id: offer.id, action: "withdraw_approval", note: "" })} disabled={workingId === offer.id || showCloseForm} danger/> : null}
            {closedStatuses.has(offer.status) ? <ActionButton label="Reopen review" onClick={() => void update(offer.id, "reviewing")} disabled={workingId === offer.id}/> : null}
          </div>
        </div>}
        {showCloseForm && decision ? <form style={privateBody} onSubmit={(event) => {
          event.preventDefault();
          void update(offer.id, withoutCompletion ? "closed" : "reviewing", decision);
        }}>
          <p>{withoutCompletion
            ? "This closes the offer and emails the visitor. The reason stays in private shelter activity."
            : "This returns the request to review and lets other eligible rescues request a tag while the listing is public."}</p>
          <label style={noteLabel}>{withoutCompletion ? "Private closure reason (optional)" : "Private withdrawal reason (optional)"}
            <textarea style={noteInput} maxLength={1000} rows={3} value={decision.note} onChange={(event) => setDecision({ ...decision, note: event.target.value })}/>
          </label>
          <div style={actions}>
            <button type="button" style={secondary} disabled={Boolean(workingId)} onClick={() => setDecision(null)}>{withoutCompletion ? "Cancel" : "Cancel withdrawal"}</button>
            <button type="submit" style={primary} disabled={Boolean(workingId)}>{withoutCompletion ? "Confirm closure" : "Confirm withdrawal"}</button>
          </div>
        </form> : null}
        <details style={privateSection}>
          <summary style={privateSummary}>Private shelter notes &amp; activity ({activities.filter((entry) => entry.offer_id === offer.id).length})</summary>
          <div style={privateBody}>
            <label style={noteLabel}>Current internal note
              <textarea rows={4} value={notes[offer.id] ?? ""} readOnly={Boolean(offer.transfer_completed_at)} onChange={(event) => setNotes((current) => ({ ...current, [offer.id]: event.target.value }))} placeholder="Record verification, follow-up, concerns, or next steps. This is never shown publicly." style={{...noteInput,background:offer.transfer_completed_at?"#EEF2F5":"#fff"}}/>
            </label>
            {!offer.transfer_completed_at?<button type="button" onClick={() => void saveNote(offer.id)} disabled={workingId === offer.id || !(notes[offer.id] ?? "").trim()} style={primary}>{workingId === offer.id ? "Saving…" : "Save private note"}</button>:null}
            <div style={activityList}>
              {activities.filter((entry) => entry.offer_id === offer.id).map((entry) => <div key={entry.id} style={activityRow}><strong>{entry.action === "note_added" ? "Private note saved" : entry.action === "auto_closed_after_transfer" ? "Automatically closed after transfer" : `${labelFor(entry.previous_status || "unknown")} → ${labelFor(entry.new_status || "unknown")}`}</strong><span>{new Date(entry.created_at).toLocaleString()} · {entry.actor_email}</span>{entry.note ? <p>{entry.note}</p> : null}</div>)}
              {activities.every((entry) => entry.offer_id !== offer.id) ? <p style={{ margin: 0, color: C.muted }}>No activity recorded yet.</p> : null}
            </div>
          </div>
        </details>
      </article>;
    })}</div>
  </div>;
}

function Detail({ label, value }: { label: string; value: string }) { return <div><div style={detailLabel}>{label}</div><div style={detailValue}>{value}</div></div>; }
function DetailPanel({ label, value }: { label: string; value: string }) { return <div style={messagePanel}><div style={detailLabel}>{label}</div><div style={{ marginTop: 5 }}>{value}</div></div>; }
function ActionButton({ label, onClick, disabled, primary: isPrimary, danger }: { label: string; onClick: () => void; disabled: boolean; primary?: boolean; danger?: boolean }) { return <button type="button" onClick={onClick} disabled={disabled} style={{ ...secondary, ...(isPrimary ? primary : {}), ...(danger ? dangerButton : {}), cursor: disabled ? "wait" : "pointer" }}>{disabled ? "Saving…" : label}</button>; }
function labelFor(value: string) { return value.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase()); }
function visitorEmailStatus(email: VisitorDecisionEmail) {
  if (email.state === "sent") return "Visitor decision email sent";
  if (email.state === "failed") return "Visitor decision email could not be sent";
  return email.canRetry ? "Visitor decision email send could not be confirmed" : "Visitor decision email pending";
}
function otherHelpOffersHref(animalId: string) {
  return `/shelter-express/offers?animalId=${encodeURIComponent(animalId)}&kind=help&view=needs_action`;
}

function helpOfferEmailHref(offer: Offer) {
  const helpType = urgentHelpTypes.find((option) => option.value === offer.offer_type)?.label ?? labelFor(offer.offer_type);
  const subject = `${helpType} offer for ${offer.animal_name}`.replace(/[\r\n]+/g, " ");
  const body = `Hello ${offer.contact_name},\r\n\r\nThank you for your offer to help ${offer.animal_name} (${helpType}). Please reply to confirm your availability and coordinate the details.\r\n\r\nThank you`;
  const recipient = encodeURIComponent(offer.contact_email.trim()).replace("%40", "@");
  return `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
function statusMessage(status: string) { const messages: Record<string, string> = { reviewing: "Offer moved into review.", contacted: "Offer marked as contacted.", accepted: "Offer marked as moving forward.", declined: "Offer declined and retained in history.", closed: "Offer closed and retained in history." }; return messages[status] || "Offer status updated."; }
function helpForStatus(status: string) { const help: Record<string, string> = { new: "New offer—review the details and contact the person before making a decision.", reviewing: "Your shelter is reviewing this offer.", contacted: "Your shelter has contacted the person and is awaiting or coordinating next steps.", accepted: "Approved and awaiting the receiving rescue's confirmation after physical custody changes. The shelter remains the source of record until then.", declined: "Your shelter declined this offer. The record remains available in Closed.", closed: "Work on this offer is complete. The record remains available in Closed." }; return help[status] || "Review this offer."; }

const eyebrow:React.CSSProperties={margin:"0 0 8px",color:C.coral,fontWeight:800,fontSize:12,letterSpacing:".1em",textTransform:"uppercase"};
const title:React.CSSProperties={margin:0,color:C.navy,fontSize:38,lineHeight:1.1};
const intro:React.CSSProperties={margin:"12px 0 22px",color:C.muted,fontSize:16,lineHeight:1.6,maxWidth:760};
const notice:React.CSSProperties={padding:18,border:`1px solid ${C.border}`,color:C.navy,marginBottom:16};
const filterPanel:React.CSSProperties={display:"flex",gap:8,flexWrap:"wrap",marginBottom:20};
const filterButton:React.CSSProperties={padding:"9px 13px",border:`1px solid ${C.border}`,background:"#fff",color:C.navy,fontWeight:800,cursor:"pointer"};
const activeFilterButton:React.CSSProperties={background:C.navy,color:"#fff",borderColor:C.navy};
const card:React.CSSProperties={padding:18,border:`1px solid ${C.border}`,background:"#fff"};
const cardHeader:React.CSSProperties={display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:12,flexWrap:"wrap"};
const offerType:React.CSSProperties={color:C.coral,fontWeight:800,fontSize:12,letterSpacing:".07em",textTransform:"uppercase"};
const animalName:React.CSSProperties={margin:"4px 0 0",color:C.navy,fontSize:22};
const submitted:React.CSSProperties={margin:"4px 0 0",color:C.muted,fontSize:13};
const badge:React.CSSProperties={padding:"6px 10px",color:C.navy,fontSize:11,fontWeight:800,textTransform:"uppercase"};
const detailsGrid:React.CSSProperties={display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:14,marginTop:18,padding:14,background:"#F8FAFC",border:`1px solid ${C.border}`};
const detailLabel:React.CSSProperties={color:C.muted,fontSize:11,fontWeight:800,letterSpacing:".06em",textTransform:"uppercase"};
const detailValue:React.CSSProperties={color:C.navy,fontWeight:700,marginTop:3};
const messagePanel:React.CSSProperties={marginTop:14,padding:14,color:C.muted,lineHeight:1.55,background:"#FFFDFC",borderLeft:`4px solid ${C.pink}`};
const actions:React.CSSProperties={display:"flex",gap:9,flexWrap:"wrap",alignItems:"end",marginTop:16};
const primary:React.CSSProperties={padding:"10px 14px",border:0,background:C.navy,color:"#fff",fontWeight:800,textDecoration:"none"};
const secondary:React.CSSProperties={...primary,color:C.navy,background:"#fff",border:`1px solid ${C.border}`};
const dangerButton:React.CSSProperties={...secondary,color:"#A9362B",border:"1px solid #E9B9B4"};
const workflow:React.CSSProperties={display:"flex",justifyContent:"space-between",alignItems:"center",gap:14,flexWrap:"wrap",marginTop:16,paddingTop:16,borderTop:`1px solid ${C.border}`};
const workflowHelp:React.CSSProperties={maxWidth:560,marginTop:3,color:C.muted,fontSize:13,lineHeight:1.45};
const workflowActions:React.CSSProperties={display:"flex",gap:8,flexWrap:"wrap"};
const privateSection:React.CSSProperties={marginTop:16,border:`1px solid ${C.border}`,background:"#F8FAFC"};
const privateSummary:React.CSSProperties={padding:14,color:C.navy,fontWeight:800,cursor:"pointer"};
const privateBody:React.CSSProperties={display:"grid",gap:12,padding:"0 14px 14px"};
const noteLabel:React.CSSProperties={display:"grid",gap:6,color:C.navy,fontSize:13,fontWeight:800};
const noteInput:React.CSSProperties={width:"100%",boxSizing:"border-box",padding:11,border:`1px solid ${C.border}`,font:"inherit",color:C.navy,resize:"vertical"};
const activityList:React.CSSProperties={display:"grid",gap:8,marginTop:4};
const activityRow:React.CSSProperties={display:"grid",gap:3,padding:11,borderLeft:`3px solid ${C.coral}`,background:"#fff",color:C.muted,fontSize:12,lineHeight:1.45};
const completedTransfer:React.CSSProperties={display:"grid",gap:4,marginTop:16,padding:14,background:C.mint,border:`1px solid ${C.border}`,color:C.navy,lineHeight:1.45};
