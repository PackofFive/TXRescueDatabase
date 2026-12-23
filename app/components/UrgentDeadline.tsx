"use client";

import { useEffect, useState } from "react";
import { deadlineSortValue } from "@/lib/urgent-deadline";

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

export function DeadlineField({ value, onChange }: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [zone, setZone] = useState("");
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  return <label>
    Deadline, if known{zone ? ` (${zone.replaceAll("_", " ")})` : ""}
    <input type="datetime-local" value={value} onChange={(event) => onChange(event.target.value)}
      style={{ display: "block", width: "100%", padding: 10, border: "1px solid #DCE4EC", borderRadius: 6, font: "inherit", color: "inherit" }}/>
  </label>;
}
