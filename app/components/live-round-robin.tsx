"use client";

import { useState } from "react";
import { apiFetch } from "../../lib/client-request";
import { downloadJson } from "../../lib/download";
import { liveRoundRobinPlan, ROUND_ROBIN_CONFIRMATION, type TournamentState } from "../../lib/tournament";

export function LiveRoundRobin({ state, pin, busy, onApply }: {
  state: TournamentState; pin: string; busy: boolean;
  onApply: (revision: number, digest: string, confirmation: string, additions: number) => Promise<void>;
}) {
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const plan = liveRoundRobinPlan(state);
  const change = "additions" in plan && plan.divisionIds.size > 0 ? plan : null;
  if (!change && !saving && !message && state.divisions.every(division => division.bracketFormat === "round_robin")) return null;

  async function convert(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!change || confirmation !== ROUND_ROBIN_CONFIRMATION || saving || busy) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await apiFetch("/api/state?backup=1", {
        headers: { "x-organizer-pin": pin }, signal: AbortSignal.timeout(15000),
      });
      const backup = await response.json();
      if (!response.ok || backup.format !== "racketeers-state-backup-v1") throw new Error(backup.error || "The private backup could not be downloaded.");
      downloadJson(backup, `racketeers-before-round-robin-r${backup.revision}.json`);
      await onApply(backup.revision, backup.digest, confirmation, change.additions.length);
      setConfirmation("");
      setMessage(`Single round robin saved. Added ${change.additions.length} group games.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Reload Setup to check whether the conversion saved.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="card" aria-labelledby="live-round-robin-title">
    <h2 id="live-round-robin-title">Single round robin</h2>
    {change ? <form className="stack" onSubmit={event => void convert(event)}>
      <p>Add every missing group pairing within its existing pool. New games start unscheduled. Existing games keep their numbers, scores and court assignments.</p>
      <ul>{state.divisions.filter(division => change.divisionIds.has(division.id)).map(division => <li key={division.id}>
        {division.name} · {change.additions.filter(game => game.divisionId === division.id).length} new games
      </li>)}</ul>
      <label>Type {ROUND_ROBIN_CONFIRMATION} to confirm<input autoComplete="off" value={confirmation} disabled={saving || busy} onChange={event => setConfirmation(event.target.value)} /></label>
      <div><button className="primary" type="submit" disabled={confirmation !== ROUND_ROBIN_CONFIRMATION || saving || busy}>{saving ? "Saving…" : `Back up and add ${change.additions.length} games`}</button></div>
    </form> : "error" in plan && !message ? <p>{plan.error}</p> : null}
    {message && <p role="status">{message}</p>}
  </section>;
}
