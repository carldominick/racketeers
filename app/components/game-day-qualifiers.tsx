"use client";

import { useState } from "react";
import { gameEligibility, gameNumber, matchupText } from "../../lib/game-day";
import { displayName, groupGamesSettled, groupQualifierChoices, groupQualifierGameIsLocked, groupQualifierGames, MATCH_STAGES, progressionChoices, stageLabel, subBracketName, type ChampionshipStage, type Division, type GroupQualifierPairing, type Match, type ProgressionGameInput, type TournamentState } from "../../lib/tournament";

type Save = (divisionId: string, pairings: GroupQualifierPairing[]) => Promise<void>;
type Draft = { original: Pick<Match, "entryAId" | "entryBId" | "manualGroupQualifiers">; entryAId: string; entryBId: string };

type ProgressionProps = {
  state: TournamentState; busy: boolean; onSaveGame: (divisionId: string, input: ProgressionGameInput) => Promise<void>;
  ready: Match[]; onChooseCourt: (match: Match) => void;
};

export function GameDayQualifiers({ state, busy, onSave, onSaveGame, ready, onChooseCourt }: ProgressionProps & { onSave: Save }) {
  const [divisionId, setDivisionId] = useState("");
  const division = state.divisions.find(item => item.id === divisionId) ?? state.divisions[0];
  if (!division) return null;
  return <details className="card desk-queue-selection desk-qualifiers">
    <summary><strong>Championship matchups</strong></summary>
    <label>Championship division
      <select value={division.id} disabled={busy} onChange={event => setDivisionId(event.target.value)}>
        {state.divisions.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select>
    </label>
    <ProgressionGameForm key={`manual:${division.id}`} state={state} division={division} busy={busy} onSaveGame={onSaveGame} ready={ready} onChooseCourt={onChooseCourt} />
    <QualifierPairings key={division.id} state={state} division={division} busy={busy} onSave={onSave} />
  </details>;
}

function ProgressionGameForm({ state, division, busy, onSaveGame, ready, onChooseCourt }: ProgressionProps & { division: Division }) {
  const [stage, setStage] = useState<ChampionshipStage | "">("");
  const [slotId, setSlotId] = useState("");
  const [entries, setEntries] = useState({ a: "", b: "" });
  const [reviewedSlot, setReviewedSlot] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const slots = state.matches.filter(game => game.divisionId === division.id && game.stage === stage);
  const medalSlot = (stage === "gold" || stage === "bronze") ? slots[0] : undefined;
  const slot = medalSlot ?? slots.find(game => game.id === slotId);
  const slotSignature = JSON.stringify(slot ? [slot.id, slot.entryAId, slot.entryBId, slot.manualProgression] : null);
  const changed = reviewedSlot !== undefined && slotSignature !== reviewedSlot;
  const choices = stage ? progressionChoices(state, division, stage) : [];
  const a = choices.find(choice => choice.key === entries.a);
  const b = choices.find(choice => choice.key === entries.b);
  const locked = slot && groupQualifierGameIsLocked(state, slot);
  const disabled = busy || saving || !stage || !a || !b || a.entryId === b.entryId || locked || changed;
  const saved = state.matches.find(game => game.id === savedId);
  const readyGame = ready.find(game => game.id === savedId);
  const settled = groupGamesSettled(state.matches, division);
  const resetEntries = () => { setEntries({ a: "", b: "" }); setReviewedSlot(undefined); setError(""); };
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !stage) return;
    setSaving(true);
    setError("");
    const newId = crypto.randomUUID();
    try {
      await onSaveGame(division.id, { stage, slotId: slot?.id, newId, sideA: entries.a, sideB: entries.b });
      setSavedId(slot?.id ?? newId);
      resetEntries();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the game. Check the queue before trying again.");
    } finally {
      setSaving(false);
    }
  }
  return <form className="stack" onSubmit={event => void save(event)}>
    <h3>Manual progression game</h3>
    {!settled && <p>Validate this division’s group results before creating a championship game.</p>}
    <fieldset disabled={busy || saving || !settled}>
      <legend>Game stage and slot</legend>
      <label>Championship stage
        <select value={stage} onChange={event => {
          setStage(event.target.value as ChampionshipStage | ""); setSlotId(""); resetEntries();
        }}>
          <option value="">Choose a stage</option>
          {MATCH_STAGES.filter(item => item !== "regular").map(item => <option value={item} key={item}>{stageLabel(item)}</option>)}
        </select>
      </label>
      {stage && (medalSlot ? <p>Uses Game {gameNumber(state, medalSlot)} · {medalSlot.label}</p> : slots.length > 0 && <label>Game slot
        <select value={slotId} onChange={event => { setSlotId(event.target.value); resetEntries(); }}>
          <option value="">Create a new game</option>
          {slots.map(game => <option value={game.id} key={game.id} disabled={groupQualifierGameIsLocked(state, game)}>
            Game {gameNumber(state, game)} · {matchupText(state, game)}
          </option>)}
        </select>
      </label>)}
    </fieldset>
    {stage && <fieldset disabled={busy || saving || !settled || Boolean(locked)}>
      <legend>Qualifiers and verified results</legend>
      {(["a", "b"] as const).map(side => <label key={side}>Manual entry {side.toUpperCase()}
        <select value={entries[side]} onChange={event => {
          if (!entries.a && !entries.b || changed) setReviewedSlot(slotSignature);
          setEntries(changed ? { a: "", b: "", [side]: event.target.value } : { ...entries, [side]: event.target.value });
          setError("");
        }}>
          <option value="">Choose an entry</option>
          {entries[side] && !choices.some(choice => choice.key === entries[side]) && <option value={entries[side]} disabled>Previous selection is no longer available</option>}
          {choices.map(choice => <option value={choice.key} key={choice.key}>{choice.label}</option>)}
        </select>
      </label>)}
    </fieldset>}
    {locked && <p>This game or a dependent game is locked.</p>}
    {changed && <p role="alert">This game changed while you were editing. Re-select both entries.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="desk-queue-selection-actions">
      <button type="submit" className="primary" disabled={disabled}>{saving ? "Saving…" : slot ? "Save manual matchup" : "Create progression game"}</button>
      {readyGame && <button type="button" className="secondary" disabled={busy} onClick={() => onChooseCourt(readyGame)}>Choose court for Game {gameNumber(state, readyGame)}</button>}
    </div>
    {saved && <p role="status">Game {gameNumber(state, saved)} saved.{!readyGame && saved.status === "ready" ?
      ` ${gameEligibility(state, saved).ready ? "Include this division and game date in Queue selection to assign it." : gameEligibility(state, saved).reason + "."}` : ""}</p>}
  </form>;
}

function QualifierPairings({ state, division, busy, onSave }: { state: TournamentState; division: Division; busy: boolean; onSave: Save }) {
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const games = groupQualifierGames(state, division);
  const settled = groupGamesSettled(state.matches, division);
  const choices = groupQualifierChoices(state, division);
  const eligible = new Set(choices.map(choice => choice.entryId));
  const locked = (game: Match) => Boolean(game.manualProgression) || groupQualifierGameIsLocked(state, game);
  const outdated = Object.entries(draft).some(([id, { original }]) => {
    const game = games.find(item => item.id === id);
    return !game || locked(game) || game.entryAId !== original.entryAId || game.entryBId !== original.entryBId || game.manualGroupQualifiers !== original.manualGroupQualifiers;
  });
  const edits = Object.entries(draft).filter(([, choice]) =>
    choice.entryAId !== (choice.original.entryAId ?? "") || choice.entryBId !== (choice.original.entryBId ?? ""));
  const invalid = edits.some(([, choice]) => !eligible.has(choice.entryAId) || !eligible.has(choice.entryBId) || choice.entryAId === choice.entryBId);
  const name = (id: string | null) => displayName(division.entries.find(entry => entry.id === id));
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || busy || !settled || !edits.length || invalid || outdated) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await onSave(division.id, edits.map(([matchId, { entryAId, entryBId }]) => ({ matchId, entryAId, entryBId })));
      setDraft({});
      setMessage("Championship matchups saved.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the matchups. Your choices are kept.");
    } finally {
      setSaving(false);
    }
  }
  return <form className="stack" onSubmit={event => void save(event)}>
    <p>{!games.length ? "This division has no opening championship games." : !settled ?
      "Validate this division’s group results to confirm the qualifying entries." : "Choose two qualifiers for each opening game you want to edit, then save the matchups together."}</p>
    {games.map(game => <fieldset className="form-grid" key={game.id} disabled={!settled || busy || saving || Boolean(locked(game))}>
      <legend>Game {gameNumber(state, game)} · {game.label}{game.manualProgression ? " · Edit in Manual progression game" : locked(game) ? " · Locked" : game.manualGroupQualifiers ? " · Manually selected" : ""}</legend>
      {(["entryAId", "entryBId"] as const).map((side, index) => {
        const value = draft[game.id]?.[side] ?? game[side] ?? "";
        return <label key={side}>Entry {index === 0 ? "A" : "B"}
          <select value={value} onChange={event => {
            const entryId = event.target.value;
            setDraft(current => {
              const previous = current[game.id] ?? {
                original: { entryAId: game.entryAId, entryBId: game.entryBId, manualGroupQualifiers: game.manualGroupQualifiers },
                entryAId: game.entryAId ?? "", entryBId: game.entryBId ?? "",
              };
              return { ...current, [game.id]: { ...previous, [side]: entryId } };
            });
            setError("");
            setMessage("");
          }}>
            <option value="">Choose qualifier</option>
            {value && !eligible.has(value) && <option value={value} disabled>{name(value)}</option>}
            {choices.map(choice => <option key={`${choice.pool}:${choice.entryId}`} value={choice.entryId}>{subBracketName(choice.pool)} · #{choice.place} · {choice.name}</option>)}
          </select>
        </label>;
      })}
    </fieldset>)}
    {outdated && <p role="alert">The draw changed after you made your choices. Clear your draft to review the latest matchups.</p>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {games.length > 0 && <div className="desk-queue-selection-actions">
      <button type="button" className="secondary" disabled={saving || !Object.keys(draft).length} onClick={() => { setDraft({}); setError(""); }}>Clear draft</button>
      <button type="submit" className="primary" disabled={busy || saving || !settled || !edits.length || invalid || outdated}>{saving ? "Saving…" : "Save championship matchups"}</button>
    </div>}
  </form>;
}
