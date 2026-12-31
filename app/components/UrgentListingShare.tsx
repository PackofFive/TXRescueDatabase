"use client";

import { useState } from "react";

export function UrgentListingShare({ animalId, buildPost }: { animalId: string; buildPost?: (link: string) => string }) {
  const [manualCopy, setManualCopy] = useState<{ kind: "link" | "post"; text: string } | null>(null);
  const [message, setMessage] = useState("");
  const listingPath = `/pet/${encodeURIComponent(animalId)}`;

  async function share(kind: "link" | "post", manual = false) {
    const link = new URL(listingPath, window.location.origin).href;
    const text = kind === "post" && buildPost ? buildPost(link) : link;
    setMessage("");
    if (!manual) {
      try {
        await navigator.clipboard.writeText(text);
        setManualCopy(null);
        setMessage(kind === "link" ? "Public link copied." : "Social post copied and ready to share.");
        return;
      } catch {
        setMessage("Automatic copying was unavailable. Select and copy the text below.");
      }
    }
    setManualCopy({ kind, text });
  }

  return <>
    <div style={actions}>
      <a href={listingPath} target="_blank" rel="noreferrer" style={primary}>View public listing</a>
      <button type="button" onClick={() => void share("link")} style={secondary}>Copy public link</button>
      {buildPost ? <button type="button" onClick={() => void share("post")} style={secondary}>Copy social post</button> : null}
    </div>
    <div style={manualActions}>
      <button type="button" onClick={() => void share("link", true)} style={secondary}>Show copyable link</button>
      {buildPost ? <button type="button" onClick={() => void share("post", true)} style={secondary}>Show copyable post</button> : null}
    </div>
    {message ? <p role="status" style={status}>{message}</p> : null}
    {manualCopy ? <label style={textLabel}>{manualCopy.kind === "post" ? "Social post text" : "Public listing link"}
      <textarea readOnly value={manualCopy.text} rows={manualCopy.kind === "post" ? 8 : 2} onFocus={event => event.currentTarget.select()} style={textField}/>
    </label> : null}
  </>;
}

const navy = "#1E3A5F";
const border = "#DCE4EC";
const actions: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 9 };
const manualActions: React.CSSProperties = { ...actions, marginTop: 10 };
const primary: React.CSSProperties = { padding: "11px 16px", background: navy, color: "#fff", fontWeight: 800, textDecoration: "none", cursor: "pointer", border: "1px solid transparent" };
const secondary: React.CSSProperties = { ...primary, background: "#fff", color: navy, borderColor: border };
const status: React.CSSProperties = { margin: "8px 0 0", color: navy };
const textLabel: React.CSSProperties = { display: "grid", gap: 6, marginTop: 12, color: navy, fontSize: 13, fontWeight: 800 };
const textField: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: "10px 11px", border: `1px solid ${border}`, background: "#fff", color: navy, font: "inherit" };
