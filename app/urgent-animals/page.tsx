"use client";

import { UrgentHelpNeeds } from "@/app/components/UrgentHelpTypes";
import { isUrgentHelpType, urgentHelpTypes } from "@/lib/urgent-help";

import { UrgentDeadline } from "@/app/components/UrgentDeadline";
import { deadlineSortValue } from "@/lib/urgent-deadline";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

type Animal = {
  id: string; name: string | null; species: string | null; breed_or_type: string | null;
  urgent_help_types?: string[];
  urgent_deadline_at?: string | null;
  urgency: "urgent" | "critical"; public_summary: string | null; public_need: string | null;
  photo_url: string | null; organization_id: string; organization_name: string;
  organization_city: string | null; organization_county: string | null; organization_state: string | null;
};

const unlistedCounty = "__unlisted";
const filterKeys = ["q", "species", "county", "priority", "sort", "help"] as const;
type FilterKey = typeof filterKeys[number];

function optionValue(label: string | null): string {
  return label?.trim().toLowerCase() ?? "";
}

function listingOptions(labels: (string | null)[]): [string, string][] {
  const options = new Map<string, string>();
  for (const label of labels) {
    const key = optionValue(label);
    if (key && label && !options.has(key)) options.set(key, label.trim());
  }
  return [...options].sort((first, second) => first[1].localeCompare(second[1]));
}

const C = { navy: "#1E3A5F", coral: "#E85C56", red: "#B9362B", mint: "#DCF0E8", muted: "#4A5D75", border: "#DCE4EC", white: "#FFF" };

export default function UrgentShelterAnimalsPage() {
  const searchParams = useSearchParams();
  const organizationId = searchParams.get("organizationId") || "";
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const query = searchParams.get("q") ?? "";
  const deadlineSort = searchParams.get("sort") === "deadline";
  const selectedPriority = searchParams.get("priority");
  const priority = selectedPriority === "critical" || selectedPriority === "urgent" ? selectedPriority : "all";
  const species = optionValue(searchParams.get("species"));
  const county = optionValue(searchParams.get("county"));
  const requestedHelp = searchParams.get("help");
  const help = isUrgentHelpType(requestedHelp) ? requestedHelp : "";
  const filtersActive = Boolean(query || deadlineSort || priority !== "all" || species || county || help);

  function updateFilters(changes: Partial<Record<FilterKey, string>>) {
    const url = new URL(window.location.href);
    for (const key of filterKeys) {
      const value = changes[key];
      if (value === undefined) continue;
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
  }

  useEffect(() => {
    const controller = new AbortController();
    const suffix = organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : "";
    setLoading(true);
    setError("");
    setAnimals([]);
    fetch(`/api/public/urgent-animals${suffix}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Urgent shelter animals could not be loaded.");
        if (!controller.signal.aborted) setAnimals(Array.isArray(data.animals) ? data.animals : []);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Urgent shelter animals could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [organizationId]);

  const speciesOptions = useMemo(() => listingOptions(animals.map((animal) => animal.species)), [animals]);
  const countyOptions = useMemo(() => listingOptions(animals.map((animal) => animal.organization_county)), [animals]);
  const hasUnlistedCounty = animals.some((animal) => !optionValue(animal.organization_county));
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = animals.filter((animal) => {
      const listingCounty = optionValue(animal.organization_county) || unlistedCounty;
      const searchable = [animal.name, animal.species, animal.breed_or_type, animal.organization_name,
        animal.organization_city, animal.organization_county, animal.organization_state];
      return (priority === "all" || animal.urgency === priority)
        && (!species || optionValue(animal.species) === species)
        && (!county || listingCounty === county)
        && (!help || animal.urgent_help_types?.includes(help))
        && (!needle || searchable.some((value) => value?.toLowerCase().includes(needle)));
    });
    return deadlineSort
      ? matches.sort((first, second) => deadlineSortValue(first.urgent_deadline_at) - deadlineSortValue(second.urgent_deadline_at))
      : matches;
  }, [animals, priority, query, deadlineSort, species, county, help]);
  const listUrl = `/urgent-animals${searchParams.size ? `?${searchParams.toString()}` : ""}`;
  const shelterName = organizationId ? animals[0]?.organization_name : null;

  return <section style={{ maxWidth: 1120, margin: "0 auto" }}>
    <p style={eyebrow}>SHELTER EXPRESS · PUBLIC LISTINGS</p>
    <h1 style={heading}>{shelterName ? `${shelterName} Urgent Animals` : "Urgent Shelter Animals"}</h1>
    <p style={intro}>Animals published by shelters because they need rescue placement or another time-sensitive intervention. The shelter keeps custody until a formal transfer is completed.</p>
    {organizationId ? <a href="/urgent-animals" style={textLink}>View urgent animals from all shelters</a> : null}
    <div style={notice}><strong>Can your rescue help?</strong> Open the animal’s public profile to review the shelter’s request and send an offer. An offer or tag request does not transfer custody.</div>
    <div style={tools}>
      <input value={query} onChange={(event) => updateFilters({ q: event.target.value })} placeholder="Search animal, breed, shelter, or location" aria-label="Search urgent shelter animals" style={input}/>
      <select aria-label="Sort urgent shelter animals" value={deadlineSort ? "deadline" : "priority"} onChange={(event) => updateFilters({ sort: event.target.value === "deadline" ? "deadline" : "" })} style={filterButton}>
        <option value="priority">Priority first</option>
        <option value="deadline">Deadline soonest</option>
      </select>
      <select aria-label="Species" value={species} onChange={(event) => updateFilters({ species: event.target.value })} style={filterButton}>
        <option value="">All species</option>
        {species && !speciesOptions.some(([key]) => key === species) ? <option value={species}>{species}</option> : null}
        {speciesOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select aria-label="County" value={county} onChange={(event) => updateFilters({ county: event.target.value })} style={filterButton}>
        <option value="">All counties</option>
        {hasUnlistedCounty || county === unlistedCounty ? <option value={unlistedCounty}>County not listed</option> : null}
        {county && county !== unlistedCounty && !countyOptions.some(([key]) => key === county) ? <option value={county}>{county}</option> : null}
        {countyOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select aria-label="Help needed" value={help} onChange={(event) => updateFilters({ help: event.target.value })} style={filterButton}>
        <option value="">All help types</option>
        {urgentHelpTypes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <div style={filters}>
        {(["all", "critical", "urgent"] as const).map((value) => <button key={value} type="button" aria-pressed={priority === value} onClick={() => updateFilters({ priority: value === "all" ? "" : value })} style={{ ...filterButton, background: priority === value ? C.navy : C.white, color: priority === value ? C.white : C.navy }}>{value === "all" ? "All" : value[0].toUpperCase() + value.slice(1)}</button>)}
      </div>
      {filtersActive ? <button type="button" style={filterButton}
        onClick={() => updateFilters({ q: "", species: "", county: "", priority: "", sort: "", help: "" })}>
        Clear filters
      </button> : null}
    </div>
    {loading ? <div style={empty}>Loading urgent shelter animals…</div> : null}
    {error ? <div role="alert" style={errorBox}>{error}</div> : null}
    {!loading && !error ? <p style={count}>Showing {visible.length} of {animals.length} urgent shelter animals</p> : null}
    {!loading && !error && visible.length === 0 ? <div style={empty}>No published urgent shelter animals match this view right now.</div> : null}
    <div style={grid}>{visible.map((animal) => <article key={animal.id} style={{ ...card, borderTopColor: animal.urgency === "critical" ? C.red : C.coral }}>
      {animal.photo_url ? <img src={animal.photo_url} alt="" style={photo}/> : <div style={{ ...photo, display: "grid", placeItems: "center", background: "#F3F6F8", fontSize: 36 }}>🐾</div>}
      <div style={cardBody}><div style={cardHead}><h2 style={cardTitle}>{animal.name || "Unnamed animal"}</h2><span style={{ ...badge, color: animal.urgency === "critical" ? C.red : "#A7472E" }}>{animal.urgency.toUpperCase()}</span></div>
      <p style={meta}>{[animal.species, animal.breed_or_type].filter(Boolean).join(" · ") || "Animal details pending"}</p>
      <p style={shelter}>{animal.organization_name}</p><p style={meta}>{[animal.organization_city, animal.organization_county, animal.organization_state].filter(Boolean).join(" · ")}</p>
      <UrgentDeadline value={animal.urgent_deadline_at}/>
      <UrgentHelpNeeds value={animal.urgent_help_types}/>
      {animal.public_need ? <p style={need}>{animal.public_need}</p> : animal.public_summary ? <p style={need}>{animal.public_summary}</p> : null}
      <a href={`/pet/${encodeURIComponent(animal.id)}?returnTo=${encodeURIComponent(listUrl)}`} style={primary}>View Animal &amp; Ways to Help</a></div>
    </article>)}</div>
  </section>;
}

const eyebrow: React.CSSProperties = { margin: "0 0 7px", color: C.coral, fontWeight: 900, fontSize: 12, letterSpacing: ".09em" };
const heading: React.CSSProperties = { margin: "0 0 8px", color: C.navy, fontSize: "clamp(32px, 5vw, 52px)" };
const intro: React.CSSProperties = { margin: "0 0 10px", color: C.muted, fontSize: 17, lineHeight: 1.55, maxWidth: 850 };
const textLink: React.CSSProperties = { color: C.navy, fontWeight: 800 };
const notice: React.CSSProperties = { marginTop: 22, padding: 18, background: C.mint, color: C.navy, border: `1px solid ${C.border}`, lineHeight: 1.55 };
const tools: React.CSSProperties = { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", margin: "22px 0 10px" };
const input: React.CSSProperties = { flex: "1 1 330px", minWidth: 0, padding: "12px 14px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 15 };
const filters: React.CSSProperties = { display: "flex", gap: 7, flexWrap: "wrap" };
const filterButton: React.CSSProperties = { padding: "9px 13px", border: `1px solid ${C.border}`, borderRadius: 999, fontWeight: 800, cursor: "pointer" };
const count: React.CSSProperties = { color: C.muted, fontSize: 13 };
const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 310px), 1fr))", gap: 16, marginTop: 14 };
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.border}`, borderTop: "5px solid", borderRadius: 10, overflow: "hidden" };
const photo: React.CSSProperties = { width: "100%", height: 210, objectFit: "cover" };
const cardBody: React.CSSProperties = { padding: 17 };
const cardHead: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: 10, alignItems: "start" };
const cardTitle: React.CSSProperties = { margin: 0, color: C.navy, fontSize: 22 };
const badge: React.CSSProperties = { background: "#FFE7DE", borderRadius: 999, padding: "5px 8px", fontSize: 10, fontWeight: 900, letterSpacing: ".05em" };
const meta: React.CSSProperties = { margin: "5px 0", color: C.muted, fontSize: 13 };
const shelter: React.CSSProperties = { margin: "14px 0 0", color: C.navy, fontWeight: 850 };
const need: React.CSSProperties = { color: C.muted, lineHeight: 1.5, whiteSpace: "pre-line", display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" };
const primary: React.CSSProperties = { display: "inline-block", marginTop: 8, padding: "10px 13px", background: C.navy, color: C.white, textDecoration: "none", fontWeight: 850, borderRadius: 7 };
const empty: React.CSSProperties = { padding: 22, marginTop: 15, background: C.mint, border: `1px solid ${C.border}`, color: C.navy };
const errorBox: React.CSSProperties = { padding: 18, marginTop: 15, background: "#FFF0ED", border: "1px solid #E7B6AF", color: C.red };
