"use client";

import { useEffect, useState } from "react";
import { shelterReturnIdPattern, shelterReturnsPath, type ShelterReturnAction, type ShelterReturnSide } from "@/lib/shelter-return-links";

type ReturnRecord = {
  id: string;
  animal_id: string;
  animal_name: string;
  rescue_name: string;
  shelter_name: string;
  side: ShelterReturnSide;
  requested_at: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  shelter_animal_id: string | null;
  can_request: boolean;
};

async function loadReturns(): Promise<ReturnRecord[]> {
  const response = await fetch("/api/shelter-returns", { cache: "no-store" });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Custody returns could not be loaded.");
  return body.returns;
}

export default function ShelterCustodyReturns({ side }: { side: ReturnRecord["side"] }) {
  const [records, setRecords] = useState<ReturnRecord[] | null>(null);
  const [linkedTransfer, setLinkedTransfer] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    setLinkedTransfer(new URLSearchParams(window.location.search).get("transferId") ?? "");
    loadReturns().then(
      (rows) => { if (active) setRecords(rows); },
      (reason: Error) => { if (active) setError(reason.message); }
    );
    return () => { active = false; };
  }, []);

  async function submit(id: string, action: ShelterReturnAction) {
    if (action === "confirm" && !window.confirm("Confirm that your shelter physically received this animal? This records the custody return and creates a private shelter intake.")) return;
    if (action === "cancel" && !window.confirm("Cancel this pending return request? The original shelter will be notified and your rescue keeps custody.")) return;
    setWorking(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/shelter-returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transferId: id, action }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "The return could not be saved.");
      const saved = {
        confirm: "Receipt confirmed. A private shelter intake is ready.",
        request: "Return requested. The shelter can confirm receipt after the animal arrives.",
        cancel: "Return cancelled. Your rescue keeps custody.",
      }[action];
      setMessage(body.emailSent === false ? `${saved} The notification email could not be sent.` : saved);
      setRecords(await loadReturns());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The return could not be saved.");
    } finally {
      setWorking(false);
    }
  }

  const visible = records?.filter((record) => record.side === side
    && (!linkedTransfer || (shelterReturnIdPattern.test(linkedTransfer) && record.id === linkedTransfer)));
  return (
    <section style={{ maxWidth: 830, color: "#1E3A5F" }}>
      <h1>Shelter Returns</h1>
      <p>{side === "rescue"
        ? "Record Returned to Shelter on the animal’s Outcome page to request a custody return here. The original shelter confirms receipt."
        : "Confirm receipt after the animal physically arrives. Pack of Five creates a private shelter intake and preserves the rescue’s closed case."}</p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!records && !error && <p role="status">Loading shelter returns…</p>}
      {linkedTransfer && <p><a href={shelterReturnsPath(side)}>View all shelter returns</a></p>}
      {visible?.length === 0 && <p>{linkedTransfer ? "This return is unavailable for the signed-in organization." : "No shelter returns to show."}</p>}
      {visible?.map((record) => (
        <article key={record.id} style={{ border: "1px solid #DCE4EC", background: "white", padding: 16, marginBottom: 12 }}>
          <h2 style={{ marginTop: 0 }}>{record.animal_name}</h2>
          <p>{record.rescue_name} → {record.shelter_name}</p>
          {record.confirmed_at ? (
            <>
              <p>Receipt confirmed {new Date(record.confirmed_at).toLocaleString()}</p>
              {record.shelter_animal_id && <a href={`/shelter-express/animals/${record.shelter_animal_id}`}>Open private shelter intake</a>}
            </>
          ) : record.cancelled_at ? (
            <p>Return cancelled · {new Date(record.cancelled_at).toLocaleString()}</p>
          ) : record.requested_at ? (
            <>
              <p>Awaiting shelter confirmation · Requested {new Date(record.requested_at).toLocaleString()}</p>
              {side === "shelter"
                ? <button disabled={working} onClick={() => void submit(record.id, "confirm")}>Confirm receipt</button>
                : <button disabled={working} onClick={() => void submit(record.id, "cancel")}>Cancel return request</button>}
            </>
          ) : (
            record.can_request && <button disabled={working} onClick={() => void submit(record.id, "request")}>Request return</button>
          )}
          {side === "rescue" && <p><a href={`/animals/${record.animal_id}/outcome`}>Open rescue outcome</a></p>}
        </article>
      ))}
    </section>
  );
}
