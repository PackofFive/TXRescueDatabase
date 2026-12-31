"use client";

import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { deadlineFromInput, deadlineInputValue, deadlineSortValue } from "@/lib/urgent-deadline";

const formatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit", timeZoneName: "short",
});

export function UrgentDeadline({ value }: { value?: string | null }) {
  const time = deadlineSortValue(value);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const current = Date.now();
    setNow(current);
    if (!Number.isFinite(time) || time <= current) return;
    const timer = window.setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (tick >= time) window.clearInterval(timer);
    }, Math.min(time - current, 30_000));
    return () => window.clearInterval(timer);
  }, [time]);

  if (!value || !Number.isFinite(time)) return null;

  return <p>
    <strong>{time <= now ? "Deadline passed" : "Deadline"}</strong>{" · "}
    <time dateTime={value}>{formatter.format(time)}</time>
  </p>;
}

export type DeadlineFieldHandle = { read: () => string | null };

export function DeadlineField({ ref, savedDeadline, disabled }: {
  ref: Ref<DeadlineFieldHandle>;
  savedDeadline?: string | null;
  disabled?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const shortcut = useRef<{ instant: string; value: string } | null>(null);
  const [zone, setZone] = useState("");
  const savedInputValue = deadlineInputValue(savedDeadline);
  const savedTime = deadlineSortValue(savedDeadline);

  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  useImperativeHandle(ref, () => ({
    read() {
      if (input.current?.validity.badInput) throw new Error("Enter a valid deadline in your local time zone.");
      const value = input.current?.value ?? "";
      if (shortcut.current?.value === value) return shortcut.current.instant;
      if (value === savedInputValue) return savedDeadline ?? null;
      return deadlineFromInput(value);
    },
  }), [savedDeadline, savedInputValue]);

  function chooseDeadline(hours: number | null) {
    if (!input.current) return;
    if (hours === null) {
      shortcut.current = null;
      input.current.value = "";
    } else {
      // Keep the exact instant even if the local clock repeats an hour.
      const instant = new Date(Math.floor(Date.now() / 60_000) * 60_000 + hours * 3_600_000).toISOString();
      const value = deadlineInputValue(instant);
      shortcut.current = { instant, value };
      input.current.value = value;
    }
    input.current.focus();
  }

  return <div>
    <label htmlFor={id}>Deadline, if known{zone ? ` (${zone.replaceAll("_", " ")})` : ""}</label>
    <input id={id} ref={input} type="datetime-local" defaultValue={savedInputValue} disabled={disabled}
      aria-describedby={savedDeadline !== undefined ? `${id}-saved` : undefined}
      onInput={() => { shortcut.current = null; }}
      style={{ display: "block", width: "100%", boxSizing: "border-box", padding: 10, border: "1px solid #DCE4EC", borderRadius: 6, font: "inherit", color: "inherit" }}/>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
      <button type="button" disabled={disabled} onClick={() => chooseDeadline(4)} style={deadlineButton}>In 4 hours</button>
      <button type="button" disabled={disabled} onClick={() => chooseDeadline(24)} style={deadlineButton}>In 24 hours</button>
      <button type="button" disabled={disabled} onClick={() => chooseDeadline(null)} style={deadlineButton}>Clear deadline</button>
    </div>
    {savedDeadline !== undefined && <p id={`${id}-saved`} role="status" style={{ margin: "8px 0 0" }}>
      {savedDeadline && Number.isFinite(savedTime)
        ? <>Saved deadline <time dateTime={savedDeadline}>{formatter.format(savedTime)}</time></>
        : "No saved deadline"}
    </p>}
  </div>;
}

const deadlineButton = {
  padding: "7px 10px",
  border: "1px solid #DCE4EC",
  borderRadius: 6,
  background: "#fff",
  color: "#1E3A5F",
  font: "inherit",
};
