"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Copy } from "@phosphor-icons/react/dist/csr/Copy";
import { Printer } from "@phosphor-icons/react/dist/csr/Printer";
import { ArrowClockwise } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowRight } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckCircle } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { HandWaving } from "@phosphor-icons/react/dist/csr/HandWaving";
import { Info } from "@phosphor-icons/react/dist/csr/Info";
import { MapPin } from "@phosphor-icons/react/dist/csr/MapPin";
import { CalendarBlank } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { ListChecks } from "@phosphor-icons/react/dist/csr/ListChecks";
import { gameDaySettings, displayName, isAwaitingUmpireCompletion, matchWinner, matchScoreText, matchResultSets, type CourtHelpRequest, type GameDaySettings, type GroupQualifierPairing, type Match, type ProgressionGameInput, type TournamentState } from "../../lib/tournament";
import { bracketHomeCourt, bracketLabel, courtOccupant, courtRecommendations, gameEligibility, gameNumber, gameQueue, isDispatched, isFinished, matchupText, scheduledGameDate } from "../../lib/game-day";
import { GameQueueSelection } from "./game-queue-selection";
import { GameDayQualifiers } from "./game-day-qualifiers";
import { NextGameNotice } from "./next-game-notice";
import { GameDayActionDialog, type DeskAction, type DeskActionHandler } from "./game-day-action-dialog";
import type { UmpireSummary } from "../../lib/umpire-types";
import { workflowText } from "../../lib/umpire-workflow";
import { deskReadiness } from "../../lib/desk-readiness";
import { BulkMatchCardPrint } from "./bulk-match-card-print";
import type { MatchCardsPerSheet } from "./print-match-card";

const scheduleTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});

type Props = {
  state: TournamentState; umpireRoster?: UmpireSummary[]; busy: boolean; help: Record<string, CourtHelpRequest>;
  onOpenCourtView?: () => void;
  connectionLabel?: string;
  onAssign: (id: string, court: number) => Promise<void>; onRelease: (id: string) => Promise<void>;
  onAction: DeskActionHandler;
  onSaveQualifierPairings: (divisionId: string, pairings: GroupQualifierPairing[]) => Promise<void>;
  onSaveProgressionGame: (divisionId: string, input: ProgressionGameInput) => Promise<void>;
  onSettings: (patch: Partial<GameDaySettings>) => void; onSettingsPage: () => void;
  onPin: (id: string) => void; onReset: (id: string) => void; onPrint: (id: string) => void; onPrintAll: (perSheet: MatchCardsPerSheet) => void;
  onValidate: (id: string) => void; onUnvalidate: (id: string) => void; onUpdate: (match: Match) => void;
  onHelp: (court: number, help: boolean) => void;
  renderScoreEditor: (match: Match) => React.ReactNode;
};
function Pin({ match }: { match: Match }) {
  const [message, setMessage] = useState("");
  return <span className="desk-pin"><span>Umpire PIN</span><code>{match.pin || "Unavailable"}</code><button type="button" aria-label={`Copy PIN for ${match.label}`} title="Copy PIN" onClick={async () => { try { await navigator.clipboard.writeText(match.pin); setMessage("Copied"); } catch { setMessage("Select the PIN to copy it"); } }}><Copy size={16} aria-hidden="true" /></button>{message && <small role="status">{message}</small>}</span>;
}
function PrintButton({ onPrint }: { onPrint: () => void }) {
  return <button type="button" className="desk-small desk-print-button" onClick={onPrint}><Printer size={16} aria-hidden="true" />Print game card</button>;
}
export function GameDayDesk(props: Props) {
  const { state, busy, help } = props;
  const [now, setNow] = useState(() => Date.now());
  const [search, setSearch] = useState("");
  const [divisionFilter, setDivisionFilter] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const [selectedCourt, setSelectedCourt] = useState(0);
  const [reviewId, setReviewId] = useState("");
  const [editorId, setEditorId] = useState("");
  const [dialog, setDialog] = useState<{ action: DeskAction; id: string } | null>(null);
  const assignment = useRef<HTMLElement>(null);
  const editor = useRef<HTMLElement>(null);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 10000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!editorId) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = editor.current;
    const controls = () => Array.from(panel?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? []).filter(element => element.getClientRects().length);
    controls()[0]?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEditorId("");
      if (event.key !== "Tab") return;
      const items = controls(), first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.removeEventListener("keydown", handleKey); previous?.focus(); };
  }, [editorId]);
  const queue = useMemo(() => gameQueue(state, now), [state, now]);
  const { umpireRoster } = props;
  const rosterByCourt = new Map(umpireRoster?.filter(member => member.court && !member.inactive).map(member => [member.court, member]));
  const courtIssue = (court: number) => {
    if (!state.managedUmpires) return "";
    const member = rosterByCourt.get(court);
    if (!member) return "No umpire assigned";
    if (!member.onDuty) return "Umpire off duty";
    if (!member.connected) return "Umpire disconnected";
    if (state.courtHelp?.[court]) return "Court help requested";
    return "";
  };
  const recommendations = courtRecommendations(state, now, court => !courtIssue(court));
  const settings = gameDaySettings(state);
  const selected = queue.ready.find(m => m.id === selectedId) ?? queue.ready[0];
  const available = Array.from({ length: state.courts }, (_, i) => i + 1).filter(c => !courtOccupant(state, c) && !courtIssue(c));
  const suggestedCourt = (match?: Match) => {
    if (!match) return available[0] ?? 0;
    const candidates = [recommendations.find(item => item.match.id === match.id)?.court, bracketHomeCourt(state, match), match.court];
    return candidates.find((candidate): candidate is number => typeof candidate === "number" && available.includes(candidate)) ?? available[0] ?? 0;
  };
  const court = selected?.id === selectedId && available.includes(selectedCourt) ? selectedCourt : suggestedCourt(selected);
  const pendingResults = state.matches.filter(m => isFinished(m) && !m.validated && !m.umpireWorkflow);
  const result = pendingResults.find(m => m.id === reviewId) ?? pendingResults[0];
  const matchesFilter = (m: Match) => (divisionFilter === "all" || m.divisionId === divisionFilter) && `${gameNumber(state, m)} ${m.label} ${bracketLabel(state, m)} ${matchupText(state, m)}`.toLowerCase().includes(search.toLowerCase());
  const score = (m: Match) => { if (m.forfeit) return matchScoreText(m); const active = m.sets.find(s => !s.complete) ?? m.sets.at(-1); return active ? `${active.a} – ${active.b}` : "0 – 0"; };
  const focusSection = (section: HTMLElement | null) => {
    section?.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  };
  const reviewResult = (id: string) => { setReviewId(id); focusSection(document.getElementById("desk-result-review")); };
  const select = (m?: Match, c?: number) => { if (m) setSelectedId(m.id); setSelectedCourt(c ?? suggestedCourt(m)); focusSection(assignment.current); };
  const tools = (m: Match, selection?: boolean) => <div className="desk-tools">
    {selection !== undefined && <button className="desk-select primary" disabled={busy || !selection} onClick={() => select(m)}>Choose court</button>}
    <PrintButton onPrint={() => props.onPrint(m.id)} />
    {m.forfeit && <button className="desk-small desk-game-action" disabled={busy} onClick={() => setDialog({ action: "clearForfeit", id: m.id })}>{m.validated ? "Reopen game" : "Clear forfeiture"}</button>}
    <details className="desk-more" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}>
      <summary aria-label={`More actions for Game ${gameNumber(state, m)}`}>More</summary>
      <div>
        {!state.managedUmpires && <button className="desk-small" disabled={busy} onClick={() => props.onPin(m.id)}><ArrowClockwise size={14} aria-hidden="true" />Reset PIN</button>}
        {!m.forfeit && <button className="desk-small desk-danger" disabled={busy || m.validated || Boolean(m.hold || m.umpireWorkflow)} onClick={() => props.onReset(m.id)}>Reset game</button>}
        {!m.validated && !isFinished(m) && (!m.umpireWorkflow || ["assigned", "seen", "playing"].includes(m.umpireWorkflow.phase)) && <>
          {m.hold ? <button className="desk-small desk-game-action" disabled={busy} onClick={() => void props.onAction("resumeGame", m.id)}>Return to queue</button> : m.status === "ready" && !m.sets.some(set => set.a || set.b || set.complete) && <button className="desk-small desk-game-action" disabled={busy} onClick={() => setDialog({ action: "holdGame", id: m.id })}>Hold game</button>}
          {m.entryAId && m.entryBId && <button className="desk-small desk-game-action desk-danger" disabled={busy} onClick={() => setDialog({ action: "forfeitGame", id: m.id })}>No-show / forfeit</button>}
        </>}
        {m.validated && !m.forfeit && !m.umpireWorkflow && <button className="desk-small" disabled={busy} onClick={() => props.onUnvalidate(m.id)}>Unvalidate</button>}
      </div>
    </details>
  </div>;
  const rows = (matches: Match[], ready: boolean) => matches.filter(matchesFilter).map(m => { const eligibility = gameEligibility(state, m, now); return <tr key={m.id} className={m.id === selected?.id ? "desk-selected-row" : ""}><td data-label="Game / bracket"><strong>Game {gameNumber(state, m)}</strong><small>{bracketLabel(state, m)}</small><small>{m.scheduledAt && scheduledGameDate(m.scheduledAt) ? scheduleTime.format(new Date(m.scheduledAt)) : "Unscheduled"}</small>{m.stage !== "regular" && <small className="desk-game-stage">{m.stage.replaceAll("_", " ")}</small>}</td><td data-label="Matchup">{matchupText(state, m)}</td><td data-label={state.managedUmpires ? "Court" : "Umpire PIN"}>{state.managedUmpires ? m.court ? `Court ${m.court}` : "—" : <Pin match={m} />}</td><td data-label="Status"><span className={`desk-dot ${ready ? "ready" : "waiting"}`} />{eligibility.reason}{recommendations.find(item => item.match.id === m.id) && <small>Recommended: Court {recommendations.find(item => item.match.id === m.id)!.court}</small>}{m.hold?.reason && <small>Organizer note: {m.hold.reason}</small>}{eligibility.eligibleAt && <small>Eligible at {new Date(eligibility.eligibleAt).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })}</small>}</td><td data-label="Controls">{tools(m, ready)}</td></tr>; });
  const reserved = state.matches.filter(m => m.status === "ready" && isDispatched(m));
  const readiness = deskReadiness(state);
  const looseLive = state.matches.filter(m => m.status === "live" && !m.hold && !isFinished(m) && !m.court && !m.umpireWorkflow);
  return <div className="game-day-desk">
    <header className="desk-event"><div><strong>{state.tournamentName}</strong><span>{state.venue && <><MapPin size={18} aria-hidden="true" />{state.venue}</>}<CalendarBlank size={18} aria-hidden="true" />{new Date(`${state.startDate}T12:00:00+08:00`).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", weekday: "short", day: "numeric", month: "short", year: "numeric" })}</span></div><div className="desk-event-actions"><BulkMatchCardPrint count={state.matches.length} onPrint={props.onPrintAll} buttonClass="secondary desk-print-button desk-bulk-print" /><label>View division<select value={divisionFilter} onChange={e => setDivisionFilter(e.target.value)}><option value="all">All divisions</option>{state.divisions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label><span className="desk-phase">{state.status}</span></div></header>
    <div className="desk-heading"><h2>Game day desk</h2><p>{available.length} courts available · {state.courts - available.length} in use / reserved</p>{props.onOpenCourtView && <button className="secondary" onClick={props.onOpenCourtView}>Open court view</button>}</div>
    <GameQueueSelection divisions={state.divisions} matches={state.matches} saved={settings.queue} busy={busy} onSave={queue => props.onSettings({ queue })} />
    {state.status === "live" && <GameDayQualifiers state={state} busy={busy} onSave={props.onSaveQualifierPairings}
      onSaveGame={props.onSaveProgressionGame} ready={queue.ready} onChooseCourt={match => select(match)} />}
    <section className="desk-readiness card" aria-label="Game Day checks"><h3>Desk checks</h3><p role="status">Connection: {props.connectionLabel || "Check the header"}. {busy || props.connectionLabel !== "Synced" ? "Check that the connection is synced and changes are saved before assigning courts." : "Ready to manage courts."}</p><div className="readiness-grid">{([ ["validations", "Results to validate"], ["held", "Games on hold"], ["noShows", "No-show results to review"], ["reserved", "Courts awaiting players"] ] as const).map(([key, label]) => readiness[key].length > 0 ? <details key={key}><summary>{readiness[key].length} · {label}</summary>{readiness[key].length ? readiness[key].map(match => <div key={match.id}><strong>Game {gameNumber(state, match)}{match.court ? ` · Court ${match.court}` : ""}</strong><p>{matchupText(state, match)}</p><button type="button" onClick={() => { if (key === "validations" || key === "noShows") { setReviewId(match.id); focusSection(document.getElementById("desk-result-review")); } else { setSearch(String(gameNumber(state, match))); setDivisionFilter("all"); focusSection(document.getElementById("desk-game-queue")); } }}>Review in {key === "validations" || key === "noShows" ? "results" : "queue"}</button></div>) : <p>Nothing waiting here.</p>}</details> : <span className="desk-check-clear" key={key}>{label}: 0</span>)}</div><small>No-show results are included in results to validate. Opening these checks does not change the rotation or court assignments.</small></section>
    <NextGameNotice state={state} />
    <section className="desk-courts" aria-label="Court availability">{Array.from({ length: state.courts }, (_, i) => {
      const c = i + 1, occupied = courtOccupant(state, c);
      const staffing = umpireRoster?.find(item => item.court === c);
      const blocked = courtIssue(c);
      const previous = [...state.matches].reverse().find(m => m.court === c && isFinished(m));
      const match = occupied ?? previous;
      const recommendation = recommendations.find(item => item.court === c);
      const division = state.divisions.find(d => d.id === match?.divisionId);
      const entries = division?.entries ?? [];
      const sets = match ? matchResultSets(match) : [];
      const currentSet = match && (isAwaitingUmpireCompletion(match) || isFinished(match)) ? sets.findLast(set => set.complete) : sets.find(set => !set.complete);
      const displayedSet = currentSet ?? sets.at(-1);
      const matchDetails = match && <><small>{bracketLabel(state, match)} · Game {gameNumber(state, match)}</small><div className="desk-court-scores"><div><strong>{displayName(entries.find(e => e.id === match.entryAId))}</strong><b>{displayedSet?.a ?? 0}</b></div><div><strong>{displayName(entries.find(e => e.id === match.entryBId))}</strong><b>{displayedSet?.b ?? 0}</b></div></div>{match.forfeit && <small>No-show forfeiture</small>}{!state.managedUmpires && <Pin match={match} />}</>;
      return <article key={c} className={`desk-court ${occupied ? "occupied" : "available"} ${court === c ? "selected-court" : ""}`}>
        <header><h3>Court {c}</h3><span className={`desk-state ${occupied ? "busy" : "free"}`}>{occupied ? occupied.status === "ready" ? "Reserved" : "In use" : blocked ? "Unavailable" : "Available"}</span></header>
        {state.managedUmpires && <p>{staffing?.name ?? "No assigned umpire"}{blocked ? ` · ${blocked}` : " · Connected and on duty"}</p>}
        {occupied?.umpireWorkflow && <p>{workflowText[occupied.umpireWorkflow.phase]}</p>}
        {occupied ? <>{matchDetails}{isAwaitingUmpireCompletion(occupied) && <small>Awaiting umpire completion</small>}</> : recommendation ? <div className="desk-court-next"><small>Next recommended · {bracketLabel(state, recommendation.match)}</small><strong>Game {gameNumber(state, recommendation.match)}</strong><p>{matchupText(state, recommendation.match)}</p></div> : <div className="desk-empty-court"><ListChecks size={28} aria-hidden="true" /><strong>Ready for next game</strong><p>{queue.ready.length ? "Choose a ready game from the queue." : "Waiting for an eligible game."}</p></div>}
        {help[c] && <span className="desk-result-pending"><HandWaving size={16} aria-hidden="true" />Help requested<button className="desk-help-clear" aria-label={`Clear help request for Court ${c}`} disabled={busy} onClick={() => props.onHelp(c, false)}>Clear</button></span>}
        <div className="desk-court-primary">{occupied ? <button className="primary" disabled={Boolean(occupied.umpireWorkflow)} onClick={() => setEditorId(occupied.id)}>Track game</button> : recommendation ? <button className="primary" disabled={busy} onClick={() => void props.onAssign(recommendation.match.id, c)}>Assign Game {gameNumber(state, recommendation.match)} to Court {c}</button> : null}{occupied?.status === "ready" && <button className="desk-small" disabled={busy} onClick={() => props.onRelease(occupied.id)}>Unassign</button>}</div>
        {!occupied && <button className="desk-small" disabled={busy || !queue.ready.length || Boolean(blocked)} onClick={() => select(recommendation?.match ?? selected, c)}>Choose court / game</button>}
        {occupied && tools(occupied)}
        {!occupied && previous && <details className="desk-previous-result"><summary>Previous Game {gameNumber(state, previous)} · {previous.validated ? "Validated" : "Awaiting validation"}</summary>{matchDetails}{!previous.validated && !previous.umpireWorkflow && <button className="desk-small" onClick={() => reviewResult(previous.id)}>Review result</button>}{tools(previous)}</details>}
      </article>;
    })}</section>
    <section className="desk-rotation" aria-label="Bracket rotation"><header><h3>Bracket rotation</h3><div><label className="desk-toggle"><input type="checkbox" checked={settings.evenRotation} onChange={e => props.onSettings({ evenRotation: e.target.checked })} disabled={busy} />Even rotation</label><button className="desk-small" onClick={props.onSettingsPage}>Rest rule: {settings.restMinutes} min · Edit</button></div></header><div className="desk-rotation-list">{queue.rotation.map(item => <div key={item.key} className={Boolean(item.next && item.next.id === queue.ready[0]?.id) ? "next" : ""}><strong>{bracketLabel(state, item.match)}</strong><small>{item.next ? `Game ${gameNumber(state, item.next)}` : "No eligible game"}{Boolean(item.next && item.next.id === queue.ready[0]?.id) && <b>Next</b>}</small><ArrowRight size={18} aria-hidden="true" /></div>)}</div><p>One eligible game per bracket per turn. Blocked games are revisited. A turn advances after assignment.</p></section>
    <div className="desk-workspace"><section id="desk-game-queue" className="desk-queue"><header><div><h3 tabIndex={-1}>Upcoming & waiting games</h3><p>{queue.ready.length + queue.waiting.length + queue.held.length} unassigned · {queue.ready.length} ready · {queue.waiting.length} waiting · {queue.held.length} on hold</p></div><input type="search" placeholder="Search games or players…" aria-label="Search games or players" value={search} onChange={e => setSearch(e.target.value)} /></header><table><thead><tr><th>Game / bracket</th><th>Matchup</th><th>{state.managedUmpires ? "Court" : "Umpire PIN"}</th><th>Status / reason</th><th>Controls</th></tr></thead><tbody><tr className="desk-group"><th colSpan={5}><CheckCircle size={18} aria-hidden="true" />Ready to assign ({queue.ready.length})</th></tr>{rows(queue.ready, true)}{!queue.ready.filter(matchesFilter).length && <tr><td colSpan={5}>No ready games match this view.</td></tr>}<tr className="desk-group"><th colSpan={5}><Clock size={18} aria-hidden="true" />Waiting for eligibility ({queue.waiting.length})</th></tr>{rows(queue.waiting, false)}{!queue.waiting.filter(matchesFilter).length && <tr><td colSpan={5}>No waiting games match this view.</td></tr>}{queue.held.length > 0 && <><tr className="desk-group"><th colSpan={5}>On hold ({queue.held.length})</th></tr>{rows(queue.held, false)}</>}</tbody></table>{reserved.length > 0 && <details className="desk-assigned" open={Boolean(search && reserved.some(match => String(gameNumber(state, match)) === search))}><summary>{reserved.length} games assigned, awaiting umpire</summary>{reserved.map(m => <div key={m.id}><strong>Game {gameNumber(state, m)} · Court {m.court}</strong><p>{matchupText(state, m)}</p>{!state.managedUmpires && <Pin match={m} />}<button className="desk-small" disabled={busy} onClick={() => props.onRelease(m.id)}>Unassign court</button>{tools(m)}</div>)}</details>}{looseLive.map(m => <div className="desk-unassigned-live" key={m.id}><strong>Game {gameNumber(state, m)} is live without a court</strong><p>{matchupText(state, m)}</p><select aria-label={`Assign court to live Game ${gameNumber(state, m)}`} value="" onChange={e => props.onUpdate({ ...m, court: Number(e.target.value), courtInUse: true })}><option value="">Choose available court</option>{available.map(c => <option key={c} value={c}>Court {c}</option>)}</select><button className="desk-small" onClick={() => setEditorId(m.id)}>Track game</button></div>)}<p className="desk-queue-note"><Info size={18} aria-hidden="true" />Eligibility updates with court, score, and player changes.</p></section>
    <aside className="desk-side"><section className="desk-assignment" ref={assignment}><h3 tabIndex={-1}>Assign next game</h3><p>Select a ready game and an available court.</p><a className="desk-review-jump" href="#desk-result-review" onClick={event => { event.preventDefault(); focusSection(document.getElementById("desk-result-review")); }}>Review result ({pendingResults.length} pending)</a>{selected ? <><div className="desk-next-game"><strong>Game {gameNumber(state, selected)} · {bracketLabel(state, selected)}</strong><b>{matchupText(state, selected)}</b><small>{selected.id === queue.ready[0]?.id ? "Next in the bracket rotation" : "Manual selection from the ready queue"}</small><div className="desk-next-pin">{!state.managedUmpires && <Pin match={selected} />}</div></div><label>Select court<select value={court} disabled={busy || !court} onChange={e => { setSelectedId(selected.id); setSelectedCourt(Number(e.target.value)); }}>{!court && <option value={0}>No available court</option>}{Array.from({ length: state.courts }, (_, i) => i + 1).map(c => <option key={c} value={c} disabled={!available.includes(c)}>Court {c} · {available.includes(c) ? c === suggestedCourt(selected) ? "Recommended" : "Available" : courtIssue(c) || "In use / reserved"}</option>)}</select></label><button className="primary desk-assign-button" disabled={busy || !court} onClick={() => void props.onAssign(selected.id, court)}>Assign Game {gameNumber(state, selected)} to Court {court || "—"}</button><small>Assignment reserves this court; it does not start play.</small></> : <p className="desk-empty">No eligible game is ready. Check the waiting reasons.</p>}</section>
    <section id="desk-result-review" className="desk-review"><h3 tabIndex={-1}>Review result</h3><p>{pendingResults.length} results awaiting validation</p>{result ? <>{pendingResults.length > 1 && <select aria-label="Result to validate" value={result.id} onChange={e => setReviewId(e.target.value)}>{pendingResults.map(m => <option key={m.id} value={m.id}>Game {gameNumber(state, m)} · {bracketLabel(state, m)}</option>)}</select>}<div className="desk-result-info"><strong>Game {gameNumber(state, result)} · {bracketLabel(state, result)}</strong><small>Court {result.court ?? "TBD"} · Awaiting validation</small><p>{matchupText(state, result)}</p><div>{result.forfeit ? "No-show result" : "Final score"} <b className="desk-final-score">{matchScoreText(result)}</b></div><p>Winner <strong>{displayName(state.divisions.find(d => d.id === result.divisionId)?.entries.find(e => e.id === matchWinner(result)))}</strong></p>{!state.managedUmpires && <Pin match={result} />}</div><button className="primary" disabled={busy || !matchWinner(result)} onClick={() => props.onValidate(result.id)}><CheckCircle size={18} aria-hidden="true" />Validate result</button><button className="desk-small" disabled={busy || Boolean(result.forfeit)} onClick={() => setEditorId(result.id)}>Review / correct score</button>{tools(result)}</> : <p className="desk-empty">No results need validation.</p>}</section>
    <details className="desk-completed"><summary>{state.matches.filter(m => m.validated).length} validated results</summary>{state.matches.filter(m => m.validated && matchesFilter(m)).map(m => <div key={m.id}><strong>Game {gameNumber(state, m)} · {matchupText(state, m)}</strong><p>{score(m)}</p>{!state.managedUmpires && <Pin match={m} />}{tools(m)}</div>)}</details></aside></div>
    <div className="desk-rules"><Info size={22} aria-hidden="true" /><p><strong>Reset PIN</strong> replaces the access code only. <strong>Reset game</strong> clears scores after unvalidation and confirmation. Use <strong>Reopen game</strong> to reverse a validated no-show or forfeiture.</p></div>
    {dialog && state.matches.find(m => m.id === dialog.id) && <GameDayActionDialog key={`${dialog.action}:${dialog.id}`} state={state} match={state.matches.find(m => m.id === dialog.id)!} action={dialog.action} busy={busy} onAction={props.onAction} onClose={() => setDialog(null)} />}
    {editorId && <div className="modal-backdrop desk-editor-backdrop"><section ref={editor} className="desk-editor" role="dialog" aria-modal="true" aria-label="Track and correct game score"><button className="desk-editor-close ghost" onClick={() => setEditorId("")}>Close scorecard</button>{state.matches.find(m => m.id === editorId) && props.renderScoreEditor(state.matches.find(m => m.id === editorId)!)}</section></div>}
  </div>;
}
