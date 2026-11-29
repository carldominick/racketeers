"use client";
import { apiFetch as fetch } from "../lib/client-request";


import { courtOccupant, type GameDayAction } from "../lib/game-day";
import { OrganizerAccounts } from "./components/organizer-accounts";
import { StaffAccessDialog } from "./components/staff-access-dialog";
import { GameDayDesk } from "./components/game-day-desk";
import { LiveStageScoring } from "./components/live-stage-scoring";
import { LiveRoundRobin } from "./components/live-round-robin";
import { DivisionOrder } from "./components/division-order";
import { useCourtWindow } from "./components/court-window-launcher";
import { pollFailure, POLL_TIMEOUT_MS, readStateResponse, STAFF_POLL_MS, syncDisplayState, SYNC_LABELS, type SyncStatus } from "../lib/sync-status";
import { NextGameNotice } from "./components/next-game-notice";
import { UmpireDashboard, umpireRequest } from "./components/umpire-dashboard";
import { OrganizerUmpireReviews, UmpireRoster, useUmpireRoster } from "./components/umpire-roster";
import type { WorkflowInput } from "../lib/umpire-workflow";
import { UmpireScorecard } from "./components/umpire-scorecard";
import { PrintMatchCards, type MatchCardsPerSheet } from "./components/print-match-card";
import { BulkMatchCardPrint } from "./components/bulk-match-card-print";
import { ArrowSquareOut } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { Key } from "@phosphor-icons/react/dist/csr/Key";
import { Moon } from "@phosphor-icons/react/dist/csr/Moon";
import { Sun } from "@phosphor-icons/react/dist/csr/Sun";
import { Circle } from "@phosphor-icons/react/dist/csr/Circle";
import { nextTheme, THEME_LABELS } from "../lib/theme";
import { StaffCourtUpdates } from "./components/staff-court-updates";
import type { CourtHelpRequest } from "../lib/tournament";
import { MapPin } from "@phosphor-icons/react/dist/csr/MapPin";
import { CalendarBlank } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { PencilSimple } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { ArrowRight } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { Check } from "@phosphor-icons/react/dist/csr/Check";
import { chooseSecondEntryPartner, entryDetailsError, shirtDetailsError, partnerFields, registrationForSubmission, secondEntrySource, withPartnerFields, type PartnerChoice, type RegistrationDraft, type SecondEntryOwner } from "../lib/registration-draft";
import { ShirtSizeGuide } from "./components/shirt-size-guide";
import { TournamentCountdown, useCountdownSeconds } from "./components/tournament-countdown";
import { RegistrationDeadlineBanner, RegistrationDeadlineInput } from "./components/registration-deadline";
import { RegistrationRoster } from "./components/registration-roster";
import { RegistrationPaymentPrintSheet, RegistrationPaymentSummary } from "./components/registration-payment-report";
import { PrepareDetails } from "./components/prepare-details";
import { PrepareDraw } from "./components/prepare-draw";
import { registrationPaymentEntries, trackedPaymentIds, type ReceiptPaymentControls } from "../lib/registration-payment";
import { PaymentSettings } from "./components/payment-settings";
import { Projector } from "./components/projector";
import { ProjectorSettings } from "./components/projector-settings";
import type { ProjectorSettings as ProjectorPreferences } from "../lib/projector-settings";
import { RegistrationPin } from "./components/registration-pin";
import { PaymentPhotoPicker, PaymentProof, preparePaymentImage, uploadPaymentImages } from "./components/payment-proof";
import { PaymentReviewQueue } from "./components/payment-review-queue";
import { prepareRegistrationExport } from "../lib/registration-export-data";
import { registrationPaymentReport } from "../lib/registration-payment-report";
import { ReceiptBatchReview } from "./components/receipt-batch-review";
import { RegistrationCharges } from "./components/registration-charges";
import { RegistrationContactInput } from "./components/registration-contact-input";
import { registrationContactUrl, registrationDeadlineTime } from "../lib/tournament";
import { RegistrationPriceInput } from "./components/registration-price-input";
import { TournamentBackup } from "./components/tournament-backup";
import { draftChargePeople, emptyPricing } from "../lib/registration-pricing";
import { RegenerateBrackets } from "./components/regenerate-brackets";
import { ResetGames } from "./components/reset-games";
import { writeOrganizerDraft, OrganizerSessionExpiredError } from "../lib/organizer-save";
import { conflictingSections } from "../lib/organizer-safety";
import { downloadJson } from "../lib/download";
import { buildRegistrationWorkbook, registrationSheetCsv } from "../lib/registration-export";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  gameDaySettings,
  type GameDaySettings,
  tournamentEditingLocked,
  contactError,
  syncPlayerContacts,
  divisionLevelOptions,
  cleanLevelNames,
  addDivision,
  adjustMatchScore,
  assignSchedule,
  completeMatchSet,
  displayName,
  distributeEntriesToPools,
  duplicateDivision,
  initialTournament,
  isCourtAvailable,
  courtInUseAfterScore,
  isMatchUsingCourt,
  isProvisionalMatch,
  applyUmpireSets,
  isSetWon,
  scoringRule,
  championshipPrerequisitesMet,
  groupGamesSettled,
  matchupIsLocked,
  matchScoreLimit,
  MATCH_STAGES,
  type TieBreakRule,
  matchWinner,
  matchScoreText,
  matchResultSets,
  moveDivision,
  regenerateMatchPin,
  removeDivision,
  standingsFor,
  stageLabel,
  subBracketName,
  syncRegistrationsToEntries,
  uncompleteMatchSet,
  unvalidateTournamentMatch,
  validateTournamentMatch,
  type Division,
  type Entry,
  type Match,
  type PlayerRegistration,
  type TournamentState,
} from "../lib/tournament";

type View = "organizer" | "register" | "umpire" | "spectator" | "projector";
type Tab = "umpires" | "accounts" | "setup" | "registration" | "draw" | "scores" | "schedule" | "projector" | "standings";
type PrintMode = { type: "schedule" } | { type: "scorecard"; matchId: string; snapshot?: TournamentState; number?: number } | { type: "scorecards"; perSheet: MatchCardsPerSheet } | { type: "registration-payments"; tournamentName: string; report: ReturnType<typeof registrationPaymentReport> } | null;


function ContactFields({ facebookProfile, phone, readOnly = false, onChange }: { facebookProfile?: string; phone?: string; readOnly?: boolean; onChange: (patch: { facebookProfile?: string; phone?: string }) => void }) {
  const [touched, setTouched] = useState(false);
  const error = touched && facebookProfile?.trim() && phone?.trim() ? contactError(facebookProfile, phone) : null;
  return <><label>Facebook profile link<input type="url" onBlur={() => setTouched(true)} readOnly={readOnly} required maxLength={500} value={facebookProfile || ""} onChange={event => onChange({ facebookProfile: event.target.value })} placeholder="https://www.facebook.com/your.profile" /></label><label>Phone / mobile number<input type="tel" onBlur={() => setTouched(true)} readOnly={readOnly} required maxLength={30} value={phone || ""} onChange={event => onChange({ phone: event.target.value })} placeholder="09XXXXXXXXX or +63…" /></label>{error && <small role="alert" className="contact-validation error">{error}</small>}</>;
}

const organizerTabs: { id: Tab; label: string }[] = [
  { id: "accounts", label: "User management" },
  { id: "setup", label: "Setup" }, { id: "registration", label: "Registrations" }, { id: "draw", label: "Draw" }, { id: "scores", label: "Game day desk" }, { id: "umpires", label: "Umpire roster" },
  { id: "schedule", label: "Schedule" }, { id: "projector", label: "Projector settings" }, { id: "standings", label: "Tournament Progress" },
];

function fmtDate(value: string | null) {
  if (!value) return "Unscheduled";
  return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function inputDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function Status({ match }: { match: Match }) {
  const text = match.hold ? "On hold" : match.forfeit?.winnerId === null ? "Double no-show" : match.forfeit ? match.validated ? "Forfeit validated" : "Forfeit" : match.validated ? "Validated" : match.status === "finished" ? "Completed" : match.status === "live" ? "Live" : "Ready";
  return <span className={`status status-${text.toLowerCase().replaceAll(" ", "-")}`}>{text}</span>;
}

function DraftNumberInput({ value, min, max, ariaLabel, onCommit }: { value: number; min?: number; max?: number; ariaLabel?: string; onCommit: (value: number) => void }) {
  const [editor, setEditor] = useState({ source: value, text: String(value) });
  const draft = editor.source === value ? editor.text : String(value);
  const setDraft = (text: string) => setEditor({ source: value, text });
  const commitDraft = () => {
    if (draft.trim() === "") { setDraft(String(value)); return; }
    const parsed = Math.trunc(Number(draft));
    if (!Number.isFinite(parsed)) { setDraft(String(value)); return; }
    const next = Math.max(min ?? Number.MIN_SAFE_INTEGER, Math.min(max ?? Number.MAX_SAFE_INTEGER, parsed));
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };
  return <input aria-label={ariaLabel} type="number" inputMode="numeric" min={min} max={max} value={draft} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft(event.target.value)} onBlur={commitDraft} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setDraft(String(value)); event.currentTarget.blur(); } }} />;
}

function PinGate({ onUnlock, title = "Organizer access" }: { onUnlock: (pin: string) => Promise<boolean>; title?: string }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <section className="gate card">
    <div className="gate-icon"><Key size={30} aria-hidden="true" /></div><p className="eyebrow">Protected area</p><h2>{title}</h2>
    <p>Enter the organizer PIN to view and manage tournament controls.</p>
    <form onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      try { setError(await onUnlock(pin) ? "" : "That PIN did not match."); }
      catch (error) { setError(error instanceof Error ? error.message : "Organizer access could not be loaded. Try again."); }
      finally { setBusy(false); }
    }}>
      <input aria-label="Organizer PIN" type="password" inputMode="numeric" value={pin} onChange={(event) => setPin(event.target.value)} placeholder="Enter PIN" />
      <button className="primary" disabled={busy || !pin}>{busy ? "Checking…" : "Unlock"}</button>
    </form>{error && <p className="error">{error}</p>}
  </section>;
}

const PHASES = [
  { id: "setup", label: "Setup", note: "Configure the tournament" },
  { id: "registration", label: "Registration", note: "Players can register and edit" },
  { id: "live", label: "Live", note: "Registration is locked" },
  { id: "completed", label: "Completed", note: "Tournament finished" },
] as const;

function PhaseTracker({ state, onChange }: { state: TournamentState; onChange?: (status: TournamentState["status"]) => void }) {
  const current = PHASES.findIndex((phase) => phase.id === state.status);
  return <section className="phase-tracker" aria-label="Tournament status">{PHASES.map((phase, index) => <button type="button" key={phase.id} className={`${index < current ? "done" : ""} ${index === current ? "active" : ""}`} disabled={!onChange} onClick={() => onChange?.(phase.id)}><b>{index < current ? "✓" : index + 1}</b><span><strong>{phase.label}</strong><small>{phase.note}</small></span></button>)}</section>;
}

function ClubhouseSidebar({ state, deadline, remaining, onEdit }: { state: TournamentState; deadline: number | null; remaining: number | null; onEdit?: () => void }) {
  const scheduled = /^\d{4}-\d{2}-\d{2}$/.test(state.startDate || "") && /^\d{2}:\d{2}$/.test(state.dayStart || "");
  const start = scheduled ? new Date(`${state.startDate}T${state.dayStart}:00+08:00`) : null;
  return <aside className="clubhouse-sidebar">
    <h2>{state.tournamentName || "Racketeers tournament"}</h2>
    {start && <div className="clubhouse-date"><CalendarBlank size={25} aria-hidden="true" /><div><strong>{start.toLocaleDateString("en-PH", { timeZone: "Asia/Manila", weekday: "long", month: "short", day: "numeric", year: "numeric" })}</strong><span>{start.toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })} · Philippine time</span></div></div>}
    {state.venue?.trim() && <div className="clubhouse-venue"><MapPin size={25} aria-hidden="true" /><div><span>Tournament venue</span><strong>{state.venue}</strong></div></div>}
    {deadline !== null && <RegistrationDeadlineBanner deadline={deadline} remaining={remaining} />}
    <nav className="clubhouse-documents" aria-label="Tournament documents">
      <a href="https://docs.google.com/document/d/17fEW8jrEkBXsY4cM4e0b3OtW8t_T4se1eX4KYiij2gg/edit?pli=1&tab=t.0#heading=h.x17xf19of1jz" target="_blank" rel="noopener noreferrer">Tournament rules & regulations <ArrowSquareOut size={16} aria-hidden="true" /></a>
      <a href="https://docs.google.com/document/d/1W8QjZB1wVHwNf01dlzP88nDRv1ED78fpgzHMCa96Xok/edit?usp=drivesdk" target="_blank" rel="noopener noreferrer">Disclaimer & waiver <ArrowSquareOut size={16} aria-hidden="true" /></a>
      {registrationContactUrl(state.registrationContactUrl) && <a href={registrationContactUrl(state.registrationContactUrl)} target="_blank" rel="noopener noreferrer">Contact organizer <ArrowSquareOut size={16} aria-hidden="true" /></a>}
    </nav>
    {remaining !== 0 && <div className="clubhouse-intro"><strong>Up to two entries per player.</strong><p>Join a division with your pair. Add a second entry now or later, with one shared payment proof.</p></div>}
    {onEdit && <button type="button" className="clubhouse-edit" onClick={onEdit}><PencilSimple size={23} aria-hidden="true" />Edit registration</button>}
  </aside>;
}

function RegistrationPartnerChoice({ name, choice, playerName, reuseName, canReuse, busy, onChoose }: { name: string; choice: PartnerChoice; playerName: string; reuseName: string; canReuse: boolean; busy: boolean; onChoose: (choice: Exclude<PartnerChoice, null>) => void }) {
  return <fieldset className="registration-partner-choices" disabled={busy}>
    <legend>Who will partner with {playerName || "Player 1"}?</legend>
    <label className="partner-choice"><input type="radio" name={name} value="same" checked={choice === "same" && canReuse} disabled={!canReuse} onChange={() => onChoose("same")} /><strong>Same partner</strong><small>{canReuse ? `${reuseName} — use their existing details` : "The first entry has no partner to reuse."}</small></label>
    <label className="partner-choice"><input type="radio" name={name} value="different" checked={choice === "different"} onChange={() => onChoose("different")} /><strong>Different partner</strong><small>Enter a new partner’s details</small></label>
  </fieldset>;
}

function RegistrationSecondEntryOwner({ name, choice, primaryName, partnerName, canChoosePartner, busy, onChoose }: { name: string; choice: SecondEntryOwner | null; primaryName: string; partnerName: string; canChoosePartner: boolean; busy: boolean; onChoose: (choice: SecondEntryOwner) => void }) {
  return <fieldset className="registration-partner-choices registration-owner-choices" disabled={busy}>
    <legend>Who is entering again?</legend>
    <label className="partner-choice"><input type="radio" name={name} value="primary" checked={choice === "primary"} onChange={() => onChoose("primary")} /><strong>{primaryName || "Player 1"}</strong><small>Player 1 from your first entry</small></label>
    {canChoosePartner && <label className="partner-choice"><input type="radio" name={name} value="partner" checked={choice === "partner"} onChange={() => onChoose("partner")} /><strong>{partnerName || "Player 2"}</strong><small>Player 2 from your first entry</small></label>}
  </fieldset>;
}

function PublicRegistration({ state, onSaved, organizerPin = "", initialDivisionId, initialRegistration }: { state: TournamentState; onSaved: () => void; organizerPin?: string; initialDivisionId?: string; initialRegistration?: PlayerRegistration }) {
  const fieldPrefix = useId();
  const deadline = !organizerPin && state.status === "registration" ? registrationDeadlineTime(state.registrationClosesAt) : null;
  const remaining = useCountdownSeconds(deadline);
  const deadlineClosed = remaining === 0;
  const makeDraft = (): RegistrationDraft => ({ name: "", divisionId: initialDivisionId || "", partnerName: "", partnerShirtSize: "", partnerDesiredLevel: "", teamName: "", shirtSize: "", playerLevel: "Beginner", desiredLevel: "" });
  const [mode, setMode] = useState<"landing" | "new" | "edit" | "success">("new");
  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const stepProgress = useRef<HTMLOListElement>(null);
  const goToStep = (next: number) => { setStep(next); setMessage(""); requestAnimationFrame(() => stepHeading.current?.focus({ preventScroll: true })); };
  useEffect(() => {
    if (mode === "new" || mode === "edit") {
      stepHeading.current?.focus({ preventScroll: true });
      if (stepProgress.current) {
        const headerBottom = stepProgress.current.closest(".registration-dialog") ? 0 : Math.max(0, document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0);
        stepProgress.current.style.scrollMarginTop = `${Math.ceil(headerBottom) + 16}px`;
        stepProgress.current.scrollIntoView({ block: "start" });
      }
    }
  }, [mode, step]);
  const [pin, setPin] = useState("");
  const [draft, setDraft] = useState<RegistrationDraft>(() => initialRegistration ? { ...makeDraft(), ...initialRegistration, id: undefined, sourceRegistrationId: initialRegistration.id, samePartner: Boolean(initialRegistration.partnerId), secondShirt: "tournament", partnerSecondShirt: "tournament", partnerName: state.registrations.find(r => r.id === initialRegistration.partnerId)?.name || "", partnerFacebookProfile: state.registrations.find(r => r.id === initialRegistration.partnerId)?.facebookProfile || "", partnerPhone: state.registrations.find(r => r.id === initialRegistration.partnerId)?.phone || "", partnerClub: state.registrations.find(r => r.id === initialRegistration.partnerId)?.club || "", partnerShirtSize: state.registrations.find(r => r.id === initialRegistration.partnerId)?.shirtSize || "M", partnerDesiredLevel: state.registrations.find(r => r.id === initialRegistration.partnerId)?.desiredLevel || "Beginner" } : makeDraft());
  // Keep the choice explicit; a removed division must be selected again.
  useEffect(() => {
    if (draft.divisionId && state.divisions.length && !state.divisions.some(item => item.id === draft.divisionId)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDraft(current => ({ ...current, divisionId: "" }));
    }
  }, [state.divisions, draft.divisionId]);
  const [secondEntry, setSecondEntry] = useState<RegistrationDraft | null>(null);
  const [secondEntryOwner, setSecondEntryOwner] = useState<SecondEntryOwner | null>(null);
  const [secondPartnerChoice, setSecondPartnerChoice] = useState<PartnerChoice>(null);
  const [samePartnerSize, setSamePartnerSize] = useState("M");
  const secondEntryDrafts = useRef<Partial<Record<SecondEntryOwner, { draft: RegistrationDraft; partnerChoice: PartnerChoice; samePartnerSize: string }>>>({});
  const [linkedPartnerChoice, setLinkedPartnerChoice] = useState<PartnerChoice>(null);
  const linkedDifferentPartner = useRef(partnerFields({}));
  const linkedSamePartner = useRef<ReturnType<typeof partnerFields> | null>(null);
  const [savedEntries, setSavedEntries] = useState<RegistrationDraft[]>([]);
  const [originalPartnerName, setOriginalPartnerName] = useState(initialRegistration ? state.registrations.find(r => r.id === initialRegistration.partnerId)?.name || "" : "");
  const [originalPartnerContact, setOriginalPartnerContact] = useState({ facebookProfile: initialRegistration ? state.registrations.find(r => r.id === initialRegistration.partnerId)?.facebookProfile || "" : "", phone: initialRegistration ? state.registrations.find(r => r.id === initialRegistration.partnerId)?.phone || "" : "", club: initialRegistration ? state.registrations.find(r => r.id === initialRegistration.partnerId)?.club || "" : "" });
  const [message, setMessage] = useState("");
  const [submittedPin, setSubmittedPin] = useState("");
  const [busy, setBusy] = useState(false);
  const submissionInFlight = useRef(false);
  const [paymentFiles, setPaymentFiles] = useState<File[]>([]);
  const [paymentEnabled, setPaymentEnabled] = useState(false);
  const [savedRegistrationId, setSavedRegistrationId] = useState("");
  useEffect(() => {
    fetch("/api/payment-proof?capabilities=1").then(r => r.json()).then(data => setPaymentEnabled(Boolean(data.enabled))).catch(() => setPaymentEnabled(false));
  }, []);
  const division = state.divisions.find((item) => item.id === draft.divisionId);
  const makeSecondEntry = (owner: SecondEntryOwner = "primary"): RegistrationDraft => {
    const source = secondEntrySource(draft, owner);
    return { ...makeDraft(), divisionId: "", desiredLevel: source.desiredLevel, owner, samePartner: false, secondShirt: "tournament", partnerSecondShirt: "tournament", shirtSize: source.shirtSize };
  };
  const update = (patch: Partial<RegistrationDraft>) => {
    // Division changes affect participation, not the entered person drafts.
    setDraft(current => ({ ...current, ...patch }));
  };
  const chooseLinkedPartner = (choice: Exclude<PartnerChoice, null>) => {
    if (linkedPartnerChoice === null) linkedSamePartner.current = partnerFields(draft);
    if (linkedPartnerChoice === "different") linkedDifferentPartner.current = partnerFields(draft);
    if (linkedPartnerChoice === "same") linkedSamePartner.current = partnerFields(draft);
    const sameFields = linkedSamePartner.current || { ...partnerFields(draft), partnerName: originalPartnerName, partnerClub: originalPartnerContact.club, partnerFacebookProfile: originalPartnerContact.facebookProfile, partnerPhone: originalPartnerContact.phone };
    setDraft(current => ({ ...withPartnerFields(current, choice === "same" ? sameFields : linkedDifferentPartner.current, choice === "same"), partnerId: undefined }));
    setLinkedPartnerChoice(choice);
  };
  const toggleSecondEntry = (enabled: boolean) => {
    setSecondEntry(enabled ? makeSecondEntry() : null);
    setSecondEntryOwner(null);
    secondEntryDrafts.current = {};
    setSecondPartnerChoice(null);
    setSamePartnerSize(draft.partnerShirtSize);
  };
  const chooseSecondEntryOwner = (owner: SecondEntryOwner) => {
    if (secondEntryOwner && secondEntry) secondEntryDrafts.current[secondEntryOwner] = { draft: secondEntry, partnerChoice: secondPartnerChoice, samePartnerSize };
    const restored = secondEntryDrafts.current[owner];
    setSecondEntry(restored?.draft || makeSecondEntry(owner));
    setSecondPartnerChoice(restored?.partnerChoice || null);
    setSamePartnerSize(restored?.samePartnerSize || secondEntrySource(draft, owner).partnerShirtSize);
    setSecondEntryOwner(owner);
    setMessage("");
  };
  const startNewRegistration = () => {
    setDraft(makeDraft()); setSecondEntry(null); setSecondEntryOwner(null); secondEntryDrafts.current = {}; setSecondPartnerChoice(null); setLinkedPartnerChoice(null); linkedDifferentPartner.current = partnerFields({}); linkedSamePartner.current = null; setSavedEntries([]); setPaymentFiles([]);
    setSavedRegistrationId(""); setPin(""); setSubmittedPin(""); setMessage(""); setStep(0); setMode("new");
  };
  const lookup = async (registrationId?: string) => {
    setBusy(true); setMessage("");
    const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "lookupRegistration", pin, registrationId }) });
    const data = await response.json(); setBusy(false);
    if (!response.ok || !data.registration) return setMessage(data.error || "Registration PIN did not match an entry.");
    setSecondEntry(null); setSecondEntryOwner(null); secondEntryDrafts.current = {}; setSecondPartnerChoice(null); setLinkedPartnerChoice(null); linkedDifferentPartner.current = partnerFields({}); linkedSamePartner.current = null; setSavedEntries(data.registrations || [data.registration]);
    setDraft({ ...makeDraft(), ...data.registration }); setSubmittedPin(""); setSavedRegistrationId(data.registration.id); setPaymentFiles([]); setMode("edit"); setStep(0);
  };
  const beginSecondEntry = (partner = false) => {
    const sourceId = partner ? draft.partnerId : savedRegistrationId;
    if (!sourceId || deadlineClosed) return;
    setSecondEntry(null); setSecondEntryOwner(null); secondEntryDrafts.current = {}; setSecondPartnerChoice(null); setLinkedPartnerChoice(null); linkedDifferentPartner.current = partnerFields({}); linkedSamePartner.current = null; setSavedEntries([]);
    setOriginalPartnerName(partner ? draft.name : draft.partnerName);
    setOriginalPartnerContact({ facebookProfile: (partner ? draft.facebookProfile : draft.partnerFacebookProfile) || "", phone: (partner ? draft.phone : draft.partnerPhone) || "", club: (partner ? draft.club : draft.partnerClub) || "" });
    setDraft({ ...draft, id: undefined, sourceRegistrationId: sourceId, samePartner: Boolean(partner ? draft.name : draft.partnerName),
      name: partner ? draft.partnerName : draft.name, partnerName: partner ? draft.name : draft.partnerName,
      facebookProfile: partner ? draft.partnerFacebookProfile : draft.facebookProfile, phone: partner ? draft.partnerPhone : draft.phone, partnerFacebookProfile: partner ? draft.facebookProfile : draft.partnerFacebookProfile, partnerPhone: partner ? draft.phone : draft.partnerPhone,
      club: partner ? draft.partnerClub : draft.club, partnerClub: partner ? draft.club : draft.partnerClub,
      shirtSize: partner ? draft.partnerShirtSize : draft.shirtSize, partnerShirtSize: partner ? draft.shirtSize : draft.partnerShirtSize,
      desiredLevel: partner ? draft.partnerDesiredLevel : draft.desiredLevel, partnerDesiredLevel: partner ? draft.desiredLevel : draft.partnerDesiredLevel,
      secondShirt: "tournament", partnerSecondShirt: "tournament" });
    setPin(submittedPin || pin); setPaymentFiles([]); setMode("new"); setStep(0); setMessage("");
  };
  const submit = async () => {
    if (submissionInFlight.current || busy || mode === "success") return;
    if (mode === "new" && deadlineClosed) return;
    if (!playersValid || !secondValid) {
      goToStep(!playersValid ? 0 : 1);
      setMessage(!playersValid ? playersIssue || "Choose Same partner or Different partner to continue." : secondIssue || shirtIssue || "Complete the second entry before continuing.");
      return;
    }
    submissionInFlight.current = true;
    setBusy(true); setMessage("");
    const action = mode === "edit" ? "updateRegistration" : "registerPlayer";
    try {
      const preparedImages = await Promise.all(paymentFiles.map(preparePaymentImage));
      const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json", ...(organizerPin ? { "x-organizer-pin": organizerPin } : {}) }, body: JSON.stringify({ action, pin: mode === "edit" || draft.sourceRegistrationId ? pin : undefined, registrationId: mode === "edit" ? savedRegistrationId : undefined, registration: { ...registrationForSubmission(draft, division?.mode), ...(mode === "new" && !draft.sourceRegistrationId && activeSecondEntry ? { secondEntry: registrationForSubmission(activeSecondEntry, secondDivision?.mode) } : {}) } }) });
      const data = await response.json();
      if (!response.ok) return setMessage(data.error || "The registration could not be saved.");
      setDraft({ ...makeDraft(), ...data.registration });
      setSavedEntries(data.registrations || [data.registration]); setSecondEntry(null);
      setSubmittedPin(data.editPin || pin);
      setSavedRegistrationId(data.registration.id);
      setMessage(data.editPin ? "Your registration has been submitted." : "Your registration changes have been saved.");
      setMode("success");
      if (preparedImages.length) {
        try {
          await uploadPaymentImages(data.registration.id, organizerPin || data.editPin || pin, preparedImages, Boolean(organizerPin));
          setMessage("Your registration and payment screenshots are saved. The organizer will verify the payment.");
          setPaymentFiles([]);
        } catch (error) {
          setMessage(`Your registration is saved, but some photos may not have uploaded. ${error instanceof Error ? error.message : "Please try again."} Use the upload option below; do not register again.`);
        }
      }
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save registration. Please try again.");
    } finally {
      submissionInFlight.current = false;
      setBusy(false);
    }
  };
  if (tournamentEditingLocked(state.status) || (!organizerPin && state.status !== "registration")) return <section className="registration-portal"><div className="portal-hero"><p className="eyebrow">Tournament status · {state.status}</p><h2>Player registration is locked</h2><p>{state.status === "setup" ? "The organizer is still preparing the tournament. Registration will open when the tournament moves to the Registration phase." : state.status === "live" ? "The tournament is live, so new registrations and PIN-based edits are closed." : "This tournament has been completed and registration is closed."}</p></div><PhaseTracker state={state} /><section className="card locked-registration"><strong>Registration is read-only outside the Registration phase.</strong><span>Contact the organizer if a correction is required.</span></section></section>;
  const openRegistrationLookup = () => { setMessage(""); setMode("landing"); };
  const sidebar = <ClubhouseSidebar state={state} deadline={deadline} remaining={remaining} onEdit={mode === "edit" || (mode === "new" && !deadlineClosed) ? openRegistrationLookup : undefined} />;
  if (mode === "new" && deadlineClosed && !busy) return <section className="clubhouse-registration">
    {sidebar}
    <div className="clubhouse-edit-panel">
      <h2 role="status">New registrations are closed</h2>
      <p>Already registered? Use your private PIN to edit your entry or upload payment proof.</p>
      <button type="button" className="secondary" onClick={openRegistrationLookup}>Edit existing registration</button>
    </div>
  </section>;
  if (mode === "landing") return <section className="clubhouse-registration">{sidebar}<div className="clubhouse-edit-panel"><p className="eyebrow">Already registered?</p><h2>Edit your registration</h2><p>{deadlineClosed ? "Enter your private 8–10 digit PIN to open your existing entries." : "Enter your private 8–10 digit PIN to open your entries or add another entry."}</p><form onSubmit={event => { event.preventDefault(); void lookup(); }}><label>Registration PIN<input aria-label="Registration PIN" autoFocus inputMode="numeric" autoComplete="off" value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="8–10 digit PIN" /></label><button type="submit" className="primary" disabled={busy || pin.length < 8 || pin.length > 10}>{busy ? "Checking…" : "Open Entry"}</button></form>{message && <p role="alert" className="error">{message}</p>}<button type="button" className="guided-text-button" onClick={startNewRegistration}>{deadlineClosed ? "Back to registration" : "Back to new registration"}</button></div></section>;
  if (mode === "success") return <section className="registration-portal registration-success"><div className="portal-hero"><p className="eyebrow">Registration complete</p><h2>Your entry is saved</h2><p>The submit action is now locked so this entry cannot be accidentally registered twice.</p></div><article className="card registration-receipt"><span className="receipt-check">✓</span><h3>{message}</h3><div className="registration-save-warning" role="note"><strong>Save your registration ID and private PIN before leaving.</strong><p>Take a screenshot of this confirmation or store both details somewhere safe. The organizer uses your registration ID to find your entry. You need your private PIN to open or edit it; the ID alone does not grant access. Keep the PIN and any screenshot private.</p></div><strong className="receipt-pin">{submittedPin}</strong><p>Registration ID: <strong>{savedRegistrationId}</strong></p>{savedEntries.length > 1 && <div className="combined-receipt"><strong>Both entries share this PIN and payment proof</strong>{savedEntries.map(entry => <p key={entry.id}>{state.divisions.find(d => d.id === entry.divisionId)?.name} · {entry.name}{entry.partnerName ? ` / ${entry.partnerName}` : ""}<br /><code>{entry.id}</code></p>)}</div>}{!busy && <PaymentProof registrationId={savedRegistrationId} pin={organizerPin || submittedPin} organizer={Boolean(organizerPin)} canUpload />}<div className="receipt-actions">{!deadlineClosed && (draft.entryCount || 1) < 2 && <button type="button" className="secondary" disabled={busy} onClick={() => beginSecondEntry()}>Add second entry for {draft.name}</button>}{!deadlineClosed && draft.partnerId && (draft.partnerEntryCount || 1) < 2 && <button type="button" className="secondary" disabled={busy} onClick={() => beginSecondEntry(true)}>Add second entry for {draft.partnerName}</button>}<button type="button" className="secondary" onClick={() => { setPin(submittedPin); setMessage(""); setMode("landing"); }}>Edit Entry by PIN</button><button type="button" className="primary" onClick={startNewRegistration}>Back to Registration Page</button></div></article></section>;
  const sizes = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];
  const secondDivision = state.divisions.find(d => d.id === secondEntry?.divisionId);
  const linkedChoiceRequired = Boolean(draft.sourceRegistrationId && division?.mode !== "singles");
  const playersIssue = linkedChoiceRequired && !linkedPartnerChoice ? "Choose Same partner or Different partner to continue." : entryDetailsError(draft, division?.mode);
  const playersValid = !playersIssue;
  const canChooseSecondPartner = Boolean(draft.partnerName.trim() && division?.mode !== "singles");
  const effectiveSecondOwner = secondEntryOwner === "partner" && !canChooseSecondPartner ? null : secondEntryOwner;
  const secondSource = effectiveSecondOwner ? secondEntrySource(draft, effectiveSecondOwner) : null;
  const canReuseSecondPartner = Boolean(secondSource?.partnerName.trim() && division?.mode !== "singles");
  const effectiveSecondChoice = secondPartnerChoice === "same" && !canReuseSecondPartner ? null : secondPartnerChoice;
  const selectedSecond = secondEntry && secondSource && effectiveSecondOwner ? chooseSecondEntryPartner({ ...secondEntry, owner: effectiveSecondOwner, name: secondSource.name, club: secondSource.club, facebookProfile: secondSource.facebookProfile, phone: secondSource.phone, desiredLevel: secondSource.desiredLevel }, effectiveSecondChoice, secondSource, division?.mode) : null;
  const activeSecondEntry = selectedSecond && effectiveSecondChoice === "same" ? { ...selectedSecond, partnerShirtSize: samePartnerSize } : selectedSecond;
  const secondIssue = secondEntry && !effectiveSecondOwner ? "Choose which player is entering again to continue." : activeSecondEntry && !secondDivision ? "Choose a second division to continue." : activeSecondEntry ? secondDivision?.mode !== "singles" && !effectiveSecondChoice ? "Choose Same partner or Different partner to continue." : entryDetailsError(activeSecondEntry, secondDivision?.mode) : null;
  const shirtIssue = shirtDetailsError(draft, division?.mode) || (activeSecondEntry ? shirtDetailsError(activeSecondEntry, secondDivision?.mode) : null);
  const secondValid = (!secondEntry || !secondIssue) && !shirtIssue;
  const shirtSize = (label: string, value: string, onChange: (value: string) => void) => <label>{label}<select disabled={busy} value={value} onChange={event => onChange(event.target.value)}><option value="">Choose size</option>{sizes.map(size => <option key={size}>{size}</option>)}</select></label>;
  const shirtType = (label: string, value: "black" | "tournament" | "none" | undefined, onChange: (value: "black" | "tournament" | "none") => void) => <label>{label}<select disabled={busy} value={value || "tournament"} onChange={event => onChange(event.target.value as "black" | "tournament" | "none")}>{value === "black" && <option value="black">Black shirt (existing selection)</option>}<option value="tournament">Second tournament shirt</option><option value="none">No shirt</option></select></label>;
  return <section className="public-registration-form guided-registration clubhouse-registration">
    {sidebar}
    <div className="guided-workspace"><div className="guided-main">
      <ol ref={stepProgress} className="registration-steps" aria-label="Registration progress">
        {["Division & players", "Entries & shirts", "Review & payment"].map((label, index) => <li key={label} className={index < step ? "is-complete" : undefined} aria-current={step === index ? "step" : undefined}>
          <button type="button" disabled={busy || (index > 0 && !playersValid) || (index === 2 && !secondValid)} onClick={() => goToStep(index)}><span>{index < step ? <Check size={20} aria-hidden="true" /> : index + 1}</span>{label}</button>
        </li>)}
      </ol>
      <header className="guided-heading"><h2 ref={stepHeading} tabIndex={-1}>{step === 0 ? mode === "edit" ? "Update your registration" : draft.sourceRegistrationId ? "Register your second entry" : "Who’s playing?" : step === 1 ? "Entries & shirts" : "Review your registration"}</h2><p>{step === 0 ? "Choose your division and enter the participating players below." : step === 1 ? deadlineClosed ? "Review your shirt choices." : "Choose shirts and decide if you want a second entry." : "Check your entries before you submit."}</p></header>
      {mode === "edit" && savedEntries.length > 1 && <label className="entry-switch">Entry to edit<select disabled={busy} value={savedRegistrationId} onChange={event => void lookup(event.target.value)}>{savedEntries.map(entry => <option key={entry.id} value={entry.id}>{state.divisions.find(d => d.id === entry.divisionId)?.name} · {entry.id}</option>)}</select><small>These entries share one PIN and payment proof.</small></label>}

      <section hidden={step !== 0} aria-label="Division and player details">
        <div className="registration-entry-basics">
          {draft.sourceRegistrationId && <p>Second entry linked to <strong>{draft.sourceRegistrationId}</strong>. Choose the same or a different division.</p>}
          <fieldset className="registration-division-options" disabled={busy}><legend>Choose your division</legend>{state.divisions.map(item => <label key={item.id} className="division-choice"><input type="radio" name={`${fieldPrefix}-division`} value={item.id} checked={draft.divisionId === item.id} onChange={() => update({ divisionId: item.id })} /><strong>{item.name}</strong><span>{item.mode === "team" ? "Team entry" : item.mode === "singles" ? "Singles" : "Doubles"}</span>{item.eligibilityHint && <small>{item.eligibilityHint}</small>}</label>)}</fieldset>
          <p className="registration-field-note">Changing division keeps your entered player details.</p>
          {division?.mode === "team" && <label>Team name<input disabled={busy} value={draft.teamName} onChange={event => update({ teamName: event.target.value })} placeholder="Team name" /></label>}
        </div>
        <small className="clubhouse-required">All player fields are required.</small>
        {linkedChoiceRequired && <><RegistrationPartnerChoice name={`${fieldPrefix}-linked-partner`} choice={linkedPartnerChoice} playerName={draft.name} reuseName={originalPartnerName} canReuse={Boolean(originalPartnerName)} busy={busy} onChoose={chooseLinkedPartner} />{!linkedPartnerChoice && <p className="registration-field-note">Choose Same partner or Different partner before entering partner details.</p>}</>}
        <div className="registration-player-grid">
          <fieldset className="person-fields" disabled={busy}><legend>{division?.mode === "singles" ? "Player" : "Player 1"}</legend>
            <label>Full name<input required readOnly={Boolean(draft.sourceRegistrationId)} value={draft.name} onChange={event => update({ name: event.target.value })} placeholder="Full name" autoComplete="name" /></label>
            <label>Club / group<input required maxLength={80} value={draft.club || ""} onChange={event => update({ club: event.target.value })} placeholder="Badminton club/group, coach or group leader" /><small className="affiliation-help">Someone who can confirm your level.</small></label>
            <ContactFields facebookProfile={draft.facebookProfile} phone={draft.phone} onChange={update} />
          </fieldset>
          {division?.mode !== "singles" && (!linkedChoiceRequired || linkedPartnerChoice === "different") && <fieldset className="person-fields" disabled={busy}><legend>{draft.sourceRegistrationId ? "New partner for this entry" : "Player 2 / Partner"}</legend>
            <label>{draft.sourceRegistrationId ? "New partner’s full name" : "Full name"}<input required value={draft.partnerName} onChange={event => update({ partnerName: event.target.value })} placeholder="Partner’s full name" /></label>
            <label>Club / group<input required maxLength={80} value={draft.partnerClub || ""} onChange={event => update({ partnerClub: event.target.value })} placeholder="Badminton club/group, coach or group leader" /><small className="affiliation-help">Someone who can confirm their level.</small></label>
            <ContactFields facebookProfile={draft.partnerFacebookProfile} phone={draft.partnerPhone} onChange={patch => update({ ...(patch.facebookProfile !== undefined ? { partnerFacebookProfile: patch.facebookProfile } : {}), ...(patch.phone !== undefined ? { partnerPhone: patch.phone } : {}) })} />
          </fieldset>}
          {linkedChoiceRequired && linkedPartnerChoice === "same" && <section className="person-fields" aria-label="Reused partner"><h3>Same partner</h3><strong>{draft.partnerName}</strong><p className="registration-field-note">Your partner’s club, Facebook profile and phone number are reused from the original entry.</p></section>}
        </div>
      </section>

      <section hidden={step !== 1} className="guided-entry-review" aria-label="Entries and shirts">
        <ShirtSizeGuide compact />
        <section className="registration-entry-summary"><header><h3>Entry {draft.sourceRegistrationId ? "2" : "1"} · {division?.name} · {division?.mode === "singles" ? "Singles" : division?.mode === "team" ? "Team" : "Doubles"}</h3><button type="button" className="guided-text-button" disabled={busy} onClick={() => goToStep(0)}>Edit players’ details</button></header>
          <div className="registration-shirt-grid">
            <div className="registration-shirt-row"><div>{draft.name}<small>{draft.secondShirt ? "Second entry" : "Tournament shirt"}</small></div>{draft.secondShirt && shirtType("Second-entry shirt", draft.secondShirt, value => update({ secondShirt: value }))}{draft.secondShirt !== "none" && shirtSize(`Shirt size for ${draft.name || "Player 1"}`, draft.shirtSize, value => update({ shirtSize: value }))}</div>
            {division?.mode !== "singles" && <div className="registration-shirt-row"><div>{draft.partnerName}<small>{draft.sourceRegistrationId && linkedPartnerChoice === "same" ? "Second entry" : "Tournament shirt"}</small></div>{draft.sourceRegistrationId && linkedPartnerChoice === "same" && shirtType("Partner second-entry shirt", draft.partnerSecondShirt, value => update({ partnerSecondShirt: value }))}{draft.partnerSecondShirt !== "none" && shirtSize(`Shirt size for ${draft.partnerName || "Partner"}`, draft.partnerShirtSize, value => update({ partnerShirtSize: value }))}</div>}
          </div>
        </section>
        {mode === "new" && !draft.sourceRegistrationId && <section className="combined-entry">
          <label className="combined-toggle"><input type="checkbox" disabled={busy} checked={Boolean(secondEntry)} onChange={event => toggleSecondEntry(event.target.checked)} /><span><strong>Add a second entry (optional)</strong><small>Choose who is entering again, then choose the same or a different partner.</small></span></label>
          {secondEntry && <div className="registration-second-entry">
            <RegistrationSecondEntryOwner name={`${fieldPrefix}-second-owner`} choice={effectiveSecondOwner} primaryName={draft.name} partnerName={draft.partnerName} canChoosePartner={canChooseSecondPartner} busy={busy} onChoose={chooseSecondEntryOwner} />
            {!secondSource && <p className="registration-field-note" role="status">Choose the player adding a second entry. Their division, partner and shirt options will appear next.</p>}
            {secondSource && <>
            <h3>Second entry for {secondSource.name}</h3>
            <label>Division<select disabled={busy} aria-label="Second entry division" value={secondEntry.divisionId} onChange={event => setSecondEntry({ ...secondEntry, divisionId: event.target.value })}><option value="">Choose second division</option>{state.divisions.map(item => <option key={item.id} value={item.id}>{item.name} · {item.mode}</option>)}</select></label>
            {secondDivision?.mode === "team" && <label>Second entry team name<input disabled={busy} value={secondEntry.teamName} onChange={event => setSecondEntry({ ...secondEntry, teamName: event.target.value })} /></label>}
            {secondDivision?.mode !== "singles" && <><RegistrationPartnerChoice name={`${fieldPrefix}-second-partner`} choice={effectiveSecondChoice} playerName={secondSource.name} reuseName={secondSource.partnerName} canReuse={canReuseSecondPartner} busy={busy} onChoose={choice => { setSecondPartnerChoice(choice); setMessage(""); }} />{!effectiveSecondChoice && <p className="registration-field-note" role="status">Choose one option above to continue. Partner details appear after you choose.</p>}</>}
            <div className="registration-shirt-row"><strong>{secondSource.name}</strong>{shirtType("Second-entry shirt", secondEntry.secondShirt, value => setSecondEntry({ ...secondEntry, secondShirt: value }))}{secondEntry.secondShirt !== "none" && shirtSize("Second-entry shirt size", secondEntry.shirtSize, value => setSecondEntry({ ...secondEntry, shirtSize: value }))}</div>
            {secondDivision?.mode !== "singles" && effectiveSecondChoice === "same" && <section aria-label="Same partner for second entry"><p className="registration-field-note"><strong>{secondSource.partnerName}</strong> — existing player details are reused. Your first entry stays unchanged.</p><div className="registration-shirt-row"><strong>{secondSource.partnerName}</strong>{shirtType("Partner second-entry shirt", secondEntry.partnerSecondShirt, value => setSecondEntry({ ...secondEntry, partnerSecondShirt: value }))}{secondEntry.partnerSecondShirt !== "none" && shirtSize("Partner second-entry shirt size", samePartnerSize, setSamePartnerSize)}</div></section>}
            {secondDivision?.mode !== "singles" && effectiveSecondChoice === "different" && <fieldset className="registration-new-partner" disabled={busy}><legend>New partner for this entry</legend><p className="registration-field-note">All new partner fields are required. Your first entry stays unchanged.</p>
              <label>New partner’s full name<input required value={secondEntry.partnerName} onChange={event => setSecondEntry({ ...secondEntry, partnerName: event.target.value })} placeholder="Partner’s full name" /></label>
              <label>Club / group<input required maxLength={80} value={secondEntry.partnerClub || ""} onChange={event => setSecondEntry({ ...secondEntry, partnerClub: event.target.value })} placeholder="Badminton club/group, coach or group leader" /><small className="affiliation-help">Someone who can confirm their level.</small></label>
              <ContactFields facebookProfile={secondEntry.partnerFacebookProfile} phone={secondEntry.partnerPhone} onChange={patch => setSecondEntry({ ...secondEntry, ...(patch.facebookProfile !== undefined ? { partnerFacebookProfile: patch.facebookProfile } : {}), ...(patch.phone !== undefined ? { partnerPhone: patch.phone } : {}) })} />
              <div className="registration-shirt-row"><div>{secondEntry.partnerName || "New partner"}<small>Tournament shirt</small></div>{shirtSize("New partner shirt size", secondEntry.partnerShirtSize, value => setSecondEntry({ ...secondEntry, partnerShirtSize: value }))}</div><p className="registration-field-note">These details are for Entry 2 only.</p>
            </fieldset>}
            </>}
            {activeSecondEntry && secondDivision && (effectiveSecondChoice || secondDivision.mode === "singles") && <p className="registration-outcome" role="status"><strong>{secondSource?.name}: 2 entries</strong> · {division?.name} + {secondDivision.name}.{effectiveSecondChoice === "same" && secondDivision.mode !== "singles" && <> {secondSource?.partnerName}: 2 entries in the same divisions.</>}{effectiveSecondChoice === "different" && activeSecondEntry.partnerName && <> {activeSecondEntry.partnerName}: 1 new entry in {secondDivision.name}.</>}</p>}
            <button type="button" disabled={busy} className="guided-text-button" onClick={() => toggleSecondEntry(false)}>Remove second entry</button>
          </div>}
        </section>}
        <p className="registration-flow-note"><span><strong>Each player can have up to 2 entries.</strong><br />{secondEntry ? "Entries submitted together share one private PIN and payment proof." : draft.sourceRegistrationId ? "This entry stays linked to your original registration and payment proof." : "You can add a second entry now or reopen your registration later using its private PIN."}</span></p>
        {mode === "edit" && !deadlineClosed && (draft.entryCount || 1) < 2 && <button type="button" className="secondary" disabled={busy} onClick={() => beginSecondEntry()}>Add second entry for {draft.name}</button>}
        {mode === "edit" && !deadlineClosed && draft.partnerId && (draft.partnerEntryCount || 1) < 2 && <button type="button" className="secondary" disabled={busy} onClick={() => beginSecondEntry(true)}>Add second entry for {draft.partnerName}</button>}
      </section>

      <section hidden={step !== 2} className="guided-payment" aria-label="Review and payment">
        <aside className="guided-summary" aria-label="Registration summary"><h3>Your registration</h3>
          <div className="guided-summary-entry"><strong>Entry {draft.sourceRegistrationId || draft.secondShirt ? "2" : "1"} · {division?.name || "Select division"}</strong><span>{division?.mode === "singles" ? "Singles · 1 player" : division?.mode === "team" ? "Team entry" : "Doubles · 2 players"}</span><div className="summary-player"><strong>{draft.name || "Player name"}</strong><span>{draft.secondShirt === "none" ? "No shirt" : <>{draft.secondShirt === "black" ? "Black shirt" : draft.secondShirt ? "Second tournament shirt" : "Tournament shirt"} · Size {draft.shirtSize}</>}</span></div>{division?.mode !== "singles" && <div className="summary-player"><strong>{draft.partnerName || "Partner name"}</strong><span>{draft.partnerSecondShirt === "none" ? "No shirt" : <>{draft.sourceRegistrationId && linkedPartnerChoice === "same" ? draft.partnerSecondShirt === "black" ? "Black shirt" : "Second tournament shirt" : "Tournament shirt"} · Size {draft.partnerShirtSize}</>}</span></div>}</div>
          {activeSecondEntry && <div className="guided-summary-entry"><strong>Entry 2 · {secondDivision?.name || "Select division"}</strong><div className="summary-player"><strong>{activeSecondEntry.name}</strong><span>{activeSecondEntry.secondShirt === "none" ? "No shirt" : <>{activeSecondEntry.secondShirt === "black" ? "Black shirt" : "Second tournament shirt"} · Size {activeSecondEntry.shirtSize}</>}</span></div>{secondDivision?.mode !== "singles" && <div className="summary-player"><strong>{activeSecondEntry.partnerName}</strong><span>{activeSecondEntry.samePartner && activeSecondEntry.partnerSecondShirt === "none" ? "No shirt" : <>{activeSecondEntry.samePartner ? activeSecondEntry.partnerSecondShirt === "black" ? "Black shirt" : "Second tournament shirt" : "Tournament shirt"} · Size {activeSecondEntry.partnerShirtSize}</>}</span></div>}</div>}
          <p>{draft.sourceRegistrationId ? "Your second entry stays linked to your original registration." : secondEntry ? "Both entries will share one PIN and one payment proof." : (draft.entryCount || 1) >= 2 ? "This player has two linked entries." : "You can review your entries and player details before submitting."}</p><div className="registration-review-actions"><button type="button" disabled={busy} className="guided-text-button" onClick={() => goToStep(0)}>Review player details</button><button type="button" disabled={busy} className="guided-text-button" onClick={() => goToStep(1)}>Edit entries & shirts</button></div>
        </aside>
        {draft.sourceRegistrationId && <p className="guided-note">This entry shares the payment proof from your first registration. You can add photos up to the shared limit of four.</p>}
        <RegistrationCharges contactUrl={registrationContactUrl(state.registrationContactUrl)} divisions={state.divisions} people={[...draftChargePeople(draft, division?.mode), ...(activeSecondEntry ? draftChargePeople(activeSecondEntry, secondDivision?.mode) : [])]} /><PaymentSettings />
        {mode === "new" ? <section className="payment-proof"><strong>Payment screenshots (optional)</strong><PaymentPhotoPicker files={paymentFiles} disabled={!paymentEnabled || busy} onChange={setPaymentFiles} /><p>Selected photos upload after you click <strong>Submit Registration</strong> and your registration is saved</p><small>{paymentEnabled ? "Up to 4 photos per payment group. Uploading proof does not confirm payment." : "Uploads are unavailable. Register now and add proof later using your PIN."}</small></section> : <PaymentProof registrationId={savedRegistrationId} pin={pin} canUpload />}
        <div className="guided-note"><strong>Before submitting</strong><p>Check player details and entries. Keep your registration ID and private PIN to make changes later.</p></div>
      </section>
      {message && <p role="alert" className="error">{message}</p>}
      <footer className="guided-footer"><button type="button" hidden={step === 0} className="guided-text-button" disabled={busy} onClick={() => goToStep(step - 1)}>Back to {step === 1 ? "division & players" : "entries & shirts"}</button>
        {(!playersValid || (step > 0 && !secondValid)) && <p className="registration-field-note" role="status">{!playersValid ? playersIssue : secondIssue || shirtIssue}</p>}
        {step < 2 ? <button type="button" className="primary" disabled={!playersValid || (step > 0 && !secondValid) || busy} onClick={() => goToStep(step + 1)}>{step === 0 ? "Continue to entries & shirts" : "Continue to review & payment"}<ArrowRight size={20} aria-hidden="true" /></button> : <button type="button" className="primary" disabled={!playersValid || !secondValid || busy} onClick={() => void submit()}>{busy ? "Saving…" : mode === "new" ? "Submit Registration" : "Save Changes"}</button>}
      </footer>
    </div></div>
  </section>;
}

function StandingsTable({ state, division }: { state: TournamentState; division: Division }) {
  const rows = standingsFor(state, division.id);
  return <div className="table-wrap"><table><thead><tr><th>#</th><th>Entry</th><th>P</th><th>W</th><th>L</th><th>PF</th><th>PA</th><th>Diff</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={row.entryId}><td>{index + 1}</td><td><strong>{row.name}</strong></td><td>{row.played}</td><td>{row.wins}</td><td>{row.losses}</td><td>{row.pointsFor}</td><td>{row.pointsAgainst}</td><td className={row.difference >= 0 ? "positive" : "negative"}>{row.difference > 0 ? "+" : ""}{row.difference}</td></tr>)}</tbody></table></div>;
}

function TournamentProgress({ state, onPrintAll }: { state: TournamentState; onPrintAll?: (perSheet: MatchCardsPerSheet) => void }) {
  const stageOrder: Match["stage"][] = ["round_64", "round_32", "round_16", "quarterfinal", "semifinal", "bronze", "gold"];
  return <div className="stack tournament-progress"><section className="scoreboard-hero progress-hero"><div><p className="eyebrow">Live tournament tracker</p><h2>Group stage to championship</h2><p>See every pool, possible qualifier, knockout matchup, and advancing winner in one stage-by-stage view.</p></div>{onPrintAll && <BulkMatchCardPrint count={state.matches.length} onPrint={onPrintAll} label="Print all scorecards" buttonClass="ghost" />}</section>{state.divisions.map((division) => {
    const entryMap = new Map(division.entries.map((entry) => [entry.id, entry]));
    const divisionMatches = state.matches.filter((match) => match.divisionId === division.id);
    const groupMatches = divisionMatches.filter((match) => match.stage === "regular");
    const championship = divisionMatches.filter((match) => match.stage !== "regular");
    const pools = distributeEntriesToPools(division);
    const stages = stageOrder.filter((stage) => championship.some((match) => match.stage === stage));
    const groupComplete = groupMatches.length > 0 && groupGamesSettled(groupMatches, division);
    return <section className="card progress-summary" key={division.id}><div className="section-head"><div><p className="eyebrow">{division.entries.length} entries · {division.championshipFormat === "ladderized" ? "Ladderized knockout" : "Medal rounds"}</p><h2>{division.name}</h2></div><span className="rule-pill">{divisionMatches.filter((match) => match.validated).length} / {divisionMatches.length} games complete</span></div><div className="stage-flow-scroll"><div className="stage-flow-board"><section className="stage-panel group-stage-panel"><header><span>Stage 1</span><h3>Group Stage</h3><small>{groupMatches.filter((match) => match.validated).length} / {groupMatches.length} games validated</small></header><div className="pool-progress-list">{pools.map((poolEntries, poolIndex) => { const rows = standingsFor(state, division.id, pools.length > 1 ? poolIndex : undefined); const poolGames = groupMatches.filter((match) => (match.subBracket ?? 0) === poolIndex); return <article className="pool-progress" key={poolIndex}><div><strong>{subBracketName(poolIndex)}</strong><small>{poolGames.filter((match) => match.validated).length}/{poolGames.length} complete · top {division.qualifiersPerSubBracket} advance</small></div>{poolEntries.map((entry) => { const position = rows.findIndex((row) => row.entryId === entry.id); const qualifier = position >= 0 && position < division.qualifiersPerSubBracket; return <p className={qualifier ? "possible-qualifier" : ""} key={entry.id}><b>{position >= 0 ? position + 1 : "–"}</b><span>{displayName(entry)}</span>{qualifier && <em>{groupComplete ? "Qualified" : "Possible"}</em>}</p>; })}</article>; })}</div></section>{stages.map((stage, stageIndex) => { const matches = championship.filter((match) => match.stage === stage); const previousStage = stage === "bronze" ? stages.includes("semifinal") ? "semifinal" : null : stages.slice(0, stageIndex).filter(item => item !== "bronze").at(-1); const feeder = stage === "bronze" ? "Loser of" : "Winner of"; const previousMatches = previousStage ? championship.filter((match) => match.stage === previousStage) : []; const possibleIds = [...new Set(matches.flatMap((match) => [match.entryAId, match.entryBId]).filter((id): id is string => Boolean(id)))]; return <section className={`stage-panel knockout-stage ${stage === "gold" ? "championship-stage" : ""}`} key={stage}><header><span>Stage {stageIndex + 2}</span><h3>{stage === "gold" ? "Championship Final" : stageLabel(stage)}</h3><small>{matches.filter((match) => match.validated).length} / {matches.length} games validated</small></header><div className="possible-entrants"><b>Possible entrants</b>{possibleIds.length ? possibleIds.map((id) => <span key={id}>{displayName(entryMap.get(id))}</span>) : previousMatches.length ? previousMatches.map((match) => <span key={match.id}>{feeder} {match.label}</span>) : <span>Pool qualifiers pending</span>}</div><div className="stage-match-list">{matches.map((match, matchIndex) => { const winnerId = match.validated ? matchWinner(match) : null; const sourceA = previousMatches[matchIndex * 2]?.label; const sourceB = previousMatches[matchIndex * 2 + 1]?.label; const ready = championshipPrerequisitesMet(state, match, division); const bye = ready && !matchupIsLocked(match) && !match.hold && !division.manualChampionshipMatchups && division.championshipFormat === "ladderized" && stage !== "bronze" && Boolean(match.entryAId) !== Boolean(match.entryBId); return <article className={winnerId ? "stage-match-complete" : ""} key={match.id}><small>{match.label}</small><p className={winnerId && winnerId === match.entryAId ? "winner" : ""}><span>{match.entryAId ? displayName(entryMap.get(match.entryAId)) : bye ? "Bye" : sourceA ? `${feeder} ${sourceA}` : "Qualifier / TBD"}</span><b>{(matchResultSets(match).map((set) => set.a).join(" · ") || "–") + (match.forfeit ? " · Forfeit" : "")}</b></p><p className={winnerId && winnerId === match.entryBId ? "winner" : ""}><span>{match.entryBId ? displayName(entryMap.get(match.entryBId)) : bye ? "Bye" : sourceB ? `${feeder} ${sourceB}` : "Qualifier / TBD"}</span><b>{(matchResultSets(match).map((set) => set.b).join(" · ") || "–") + (match.forfeit ? " · Forfeit" : "")}</b></p><em>{winnerId ? `${displayName(entryMap.get(winnerId))} advances` : match.forfeit?.winnerId === null ? "No winner" : bye ? "Advances by bye" : match.entryAId && match.entryBId ? ready ? "Matchup confirmed" : "Provisional matchup" : "Awaiting prior stage"}</em></article>; })}</div></section>; })}</div></div>{championship.length === 0 && <div className="empty-state"><strong>Championship path not generated yet</strong><span>Use Setup to generate the selected ladderized or medal-round format.</span></div>}</section>;
  })}</div>;
}

function PrintSheet({ state, mode }: { state: TournamentState; mode: Exclude<PrintMode, null> }) {
  if (mode.type === "registration-payments") return <RegistrationPaymentPrintSheet tournamentName={mode.tournamentName} report={mode.report} />;
  const entries = new Map(state.divisions.flatMap((division) => division.entries).map((entry) => [entry.id, entry]));
  if (mode.type === "schedule") return <section className="print-sheet print-schedule"><header><p>RACKETEERS</p><h1>{state.tournamentName}</h1><span>Tournament Match Schedule</span></header><table><thead><tr><th>Date & time</th><th>Court</th><th>Division / Round</th><th>Matchup</th><th>Umpire</th></tr></thead><tbody>{[...state.matches].sort((a, b) => (a.scheduledAt ?? "z").localeCompare(b.scheduledAt ?? "z")).map((match) => <tr key={match.id}><td>{fmtDate(match.scheduledAt)}</td><td>{match.court ? `Court ${match.court}` : "TBD"}</td><td>{state.divisions.find((division) => division.id === match.divisionId)?.name}<br />{match.label}</td><td>{displayName(entries.get(match.entryAId ?? ""))}<br /><b>vs</b><br />{displayName(entries.get(match.entryBId ?? ""))}</td><td></td></tr>)}</tbody></table></section>;
  return <PrintMatchCards state={state} matchId={mode.type === "scorecard" ? mode.matchId : undefined} perSheet={mode.type === "scorecards" ? mode.perSheet : undefined} number={mode.type === "scorecard" ? mode.number : undefined} />;
}

function MatchCard({ match, state, organizer = false, scoreEditable = false, onChange, onScoreStep, onCompleteSet, onUncompleteSet, onValidate, onUnvalidate, onReset, onPrint }: { match: Match; state: TournamentState; organizer?: boolean; scoreEditable?: boolean; onChange?: (match: Match) => void; onScoreStep?: (setIndex: number, side: "a" | "b", delta: number) => void; onCompleteSet?: (setIndex: number) => void; onUncompleteSet?: (setIndex: number) => void; onValidate?: () => void; onUnvalidate?: () => void; onReset?: () => void; onPrint?: () => void }) {
  const division = state.divisions.find((item) => item.id === match.divisionId);
  const entries = new Map(division?.entries.map((entry) => [entry.id, entry]) ?? []);
  const a = match.entryAId ? entries.get(match.entryAId) : null;
  const b = match.entryBId ? entries.get(match.entryBId) : null;
  const editable = (organizer || scoreEditable) && !match.validated && !match.hold && !match.forfeit;
  const setCount = match.forfeit ? matchResultSets(match).length : match.format === "best_of_3_21" ? 3 : 1;
  const sets = Array.from({ length: setCount }, (_, index) => matchResultSets(match)[index] ?? { a: 0, b: 0, complete: false });
  const updateSet = (index: number, side: "a" | "b", value: number) => {
    if (!onChange) return;
    const nextSets = sets.map((set, setIndex) => {
      if (setIndex !== index) return set;
      const nextSet = { ...set, [side]: Math.max(0, Math.min(matchScoreLimit(match, set, side), value)) };
      return { ...nextSet, complete: nextSet.complete && isSetWon(nextSet, match.stage, match.format, match.scoring) };
    });
    onChange({ ...match, sets: nextSets, status: "live", courtInUse: courtInUseAfterScore(match, nextSets) });
  };
  const scoreControl = (side: "a" | "b", set: typeof sets[number], index: number, name: string) => scoreEditable ? <div className="score-stepper" key={`${side}-${index}`}>
    <button type="button" disabled={set.complete || !editable || set[side] === 0} aria-label={`Subtract one point from ${name}, set ${index + 1}`} onClick={() => onScoreStep?.(index, side, -1)}>−</button>
    <strong aria-label={`${name} set ${index + 1} score`}><small>Set {index + 1}</small>{set[side]}</strong>
    <button type="button" disabled={set.complete || !editable || isSetWon(set, match.stage, match.format, match.scoring) || set[side] >= matchScoreLimit(match, set, side)} aria-label={`Add one point to ${name}, set ${index + 1}`} onClick={() => onScoreStep?.(index, side, 1)}>+</button>
  </div> : organizer && editable ? <DraftNumberInput key={`${side}-${index}`} ariaLabel={`${name} set ${index + 1}`} min={0} max={matchScoreLimit(match, set, side)} value={set[side]} onCommit={(value) => updateSet(index, side, value)} /> : <b key={`${side}-${index}`}>{set[side]}</b>;
  return <article className={`match-card ${match.status === "live" ? "live-card" : ""}`}>
    <div className="match-head"><div><span className="stage">{division?.name}</span><h3>{match.label}</h3></div><Status match={match} /></div>
    <div className="match-meta"><span>{scoringRule(match.format, match.scoring).mode === "first_to_target" ? "First to" : "Win by two · target"} {scoringRule(match.format, match.scoring).target}{scoringRule(match.format, match.scoring).mode === "capped_win_by_two" ? ` · cap ${scoringRule(match.format, match.scoring).cap}` : ""}</span><span>{match.court ? `Court ${match.court}` : "Court TBD"}</span><span>{fmtDate(match.scheduledAt)}</span></div>
    {match.forfeit && <p className="lock-note">{matchScoreText(match)} · {match.forfeit.winnerId === null ? "No winner" : `Winner: ${displayName(entries.get(match.forfeit.winnerId))}`}</p>}
    <div className="score-lines">
      <div className="entry-name"><strong>{displayName(a)}</strong>{a?.teamName && <small>{a.players.filter(Boolean).join(" · ")}</small>}</div>
      <div className="sets">{sets.map((set, index) => scoreControl("a", set, index, displayName(a)))}</div>
      <div className="entry-name"><strong>{displayName(b)}</strong>{b?.teamName && <small>{b.players.filter(Boolean).join(" · ")}</small>}</div>
      <div className="sets">{sets.map((set, index) => scoreControl("b", set, index, displayName(b)))}</div>
    </div>
    {editable && <div className="set-actions">{sets.map((set, index) => set.complete ? scoreEditable ? <button className="unlock-set" type="button" key={index} onClick={() => onUncompleteSet?.(index)}>Unlock Set {index + 1} to Edit</button> : <span className="set-complete" key={index}>✓ Set {index + 1} complete</span> : isSetWon(set, match.stage, match.format, match.scoring) ? <button className="secondary" type="button" key={index} onClick={() => onCompleteSet ? onCompleteSet(index) : onChange?.(completeMatchSet(match, index))}>Complete Set {index + 1}</button> : null)}</div>}
    {organizer && <div className="card-actions">
      {!match.validated && <><select aria-label="Court assignment" value={match.court ?? ""} disabled={match.status === "finished" || Boolean(match.hold || match.forfeit)} onChange={(event) => { const court = Number(event.target.value) || null; if (!court || !courtOccupant({ ...state, matches: state.matches.filter(m => m.id !== match.id) }, court)) onChange?.({ ...match, court }); else alert(`Court ${court} is reserved by another unfinished game.`); }}><option value="">Court TBD</option>{Array.from({ length: state.courts }, (_, index) => { const court = index + 1; const available = !courtOccupant({ ...state, matches: state.matches.filter(m => m.id !== match.id) }, court); return <option key={court} value={court} disabled={!available}>Court {court}{available ? "" : " · In use / reserved"}</option>; })}</select>
        <button className="primary" onClick={onValidate} disabled={!matchWinner(match)}>Validate Result</button>
        <button className="ghost danger" disabled={Boolean(match.hold || match.forfeit)} onClick={onReset}>Reset This Game</button></>}
      <button className="ghost" onClick={onPrint}>Print Scorecard</button>
      {match.validated && <><p className="lock-note">Result locked by organizer validation</p><button className="secondary" onClick={onUnvalidate}>Un-validate Result</button></>}
    </div>}
  </article>;
}

function RegistrationDetails({ player, state, registrationBlocked, busy, organizerPin, onClose, onUpdate, onPayment, onMove, onEntryLevel, onSecondEntry, onPinChanged, onRemove, paymentControls }: {
  player: PlayerRegistration;
  state: TournamentState;
  registrationBlocked: boolean;
  busy: boolean;
  organizerPin: string;
  onClose: () => void;
  onUpdate: (patch: Partial<PlayerRegistration>) => void;
  onPayment: (paid: boolean) => void;
  onMove: (divisionId: string) => void;
  onEntryLevel: (divisionId: string, entryId: string, level: string | undefined) => void;
  onSecondEntry: () => void;
  onPinChanged: () => void;
  onRemove: () => void;
  paymentControls: ReceiptPaymentControls;
}) {
  const [registrationDetail, setRegistrationDetail] = useState<"payment" | "player">("payment");
  const division = state.divisions.find(item => item.id === player.divisionId);
  if (!division) return null;
  const availablePartners = state.registrations.filter(candidate => candidate.divisionId === division.id &&
    candidate.id !== player.id && (!candidate.partnerId || candidate.partnerId === player.id));
  const pair = state.registrations.find(candidate => candidate.id === player.partnerId && candidate.partnerId === player.id && candidate.divisionId === division.id);
  const moveOptions = state.divisions.filter(candidate => candidate.mode === "doubles" && candidate.id !== division.id);
  const covered = registrationPaymentEntries(state.registrations, player, division.mode);
  const sharedPayment = covered.length > 1;
  const paymentConfirmed = covered.every(entry => entry.paid);
  const partialPayment = !paymentConfirmed && covered.some(entry => entry.paid);
  const trackedIds = trackedPaymentIds(state);
  const tracked = covered.some(entry => trackedIds.has(entry.id));
  const entry = division.entries.find(candidate => candidate.registrationIds?.includes(player.id));

  return <PrepareDetails key={player.id} title={player.name} context={pair ? `${division.name} · Partner: ${pair.name}` : division.name}
    onClose={onClose}>
    <div className="prepare-segments" aria-label="Player details">
      <button type="button" aria-pressed={registrationDetail === "payment"} onClick={() => setRegistrationDetail("payment")}>Payment &amp; shirt</button>
      <button type="button" aria-pressed={registrationDetail === "player"} onClick={() => setRegistrationDetail("player")}>Player &amp; pairing</button>
    </div>
    <fieldset className="phase-fieldset prepare-detail-fields" disabled={registrationBlocked} hidden={registrationDetail !== "payment"}>
      <div className="payment-confirmation"><strong>{paymentConfirmed ? "Payment confirmed" : tracked ? "Partially paid" : partialPayment ? "Payment partially confirmed" : "Payment not confirmed"}</strong>{sharedPayment && <small>Shared payment for {covered.map(entry => entry.name).join(" and ")}</small>}{!tracked && <details><summary>Manual payment confirmation</summary><button type="button" className={paymentConfirmed ? "ghost" : "secondary"} onClick={() => onPayment(!paymentConfirmed)}>{paymentConfirmed ? "Undo payment confirmation" : sharedPayment ? "Confirm payment for both players" : "Confirm payment received"}</button>{partialPayment && <button type="button" className="ghost" onClick={() => onPayment(false)}>Undo existing confirmation</button>}</details>}</div><label className="check-field"><input type="checkbox" checked={player.shirtReceived} disabled={player.secondShirt === "none"} onChange={(event) => onUpdate({ shirtReceived: event.target.checked })} /><span>{player.secondShirt === "none" ? "No shirt requested for this entry" : "Game shirt received"}</span></label>
      <label>Shirt size<select disabled={player.secondShirt === "none"} value={player.shirtSize} onChange={(event) => onUpdate({ shirtSize: event.target.value })}>{["XS", "S", "M", "L", "XL", "2XL", "3XL"].map((size) => <option key={size}>{size}</option>)}</select></label>
      {player.secondShirt && <label>Second-entry shirt<select value={player.secondShirt} onChange={event => onUpdate({ secondShirt: event.target.value as "black" | "tournament" | "none" })}>{player.secondShirt === "black" && <option value="black">Black shirt (existing selection)</option>}<option value="tournament">Second tournament shirt</option><option value="none">No shirt</option></select></label>}
      <PaymentProof registrationId={player.id} pin={organizerPin} organizer canUpload paymentControls={paymentControls} />
    </fieldset>
    <fieldset className="phase-fieldset prepare-detail-fields" disabled={registrationBlocked} hidden={registrationDetail !== "player"}>
      <label>Club / group<input required maxLength={80} value={player.club || ""} onChange={event => onUpdate({ club: event.target.value })} /></label>{player.personId && <p>Linked player: {player.personId}</p>}<label>Player name<input value={player.name} onChange={(event) => onUpdate({ name: event.target.value })} /></label>{division.mode !== "singles" && <label>Partner / Pair<select value={player.partnerId ?? ""} onChange={(event) => onUpdate({ partnerId: event.target.value || null, partnerName: "" })}><option value="">Unpaired</option>{availablePartners.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></label>}{division.mode === "team" && <label>Team name<input value={player.teamName} onChange={(event) => onUpdate({ teamName: event.target.value })} /></label>}<label>Organizer&apos;s final level<select value={player.playerLevel} onChange={(event) => onUpdate({ playerLevel: event.target.value })}>{cleanLevelNames([...divisionLevelOptions(division), player.playerLevel, player.desiredLevel]).map((level) => <option key={level}>{level}</option>)}</select></label><ContactFields facebookProfile={player.facebookProfile} phone={player.phone} onChange={patch => onUpdate(patch)} />{division.subBracketCount > 1 && <label>Pool override<select value={player.poolOverride ?? ""} onChange={(event) => onUpdate({ poolOverride: event.target.value === "" ? null : Number(event.target.value) })}><option value="">Automatic balancing</option>{Array.from({ length: division.subBracketCount }, (_, pool) => <option key={pool} value={pool}>{subBracketName(pool)}</option>)}</select></label>}
      {pair && <label>Move pair to division<select defaultValue="" disabled={busy || !moveOptions.length} onChange={event => { const destination = event.target.value; event.target.value = ""; if (destination) onMove(destination); }}><option value="">Choose a division…</option>{moveOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label>}
      {entry && <label>{division.mode === "singles" ? "Draw entry level" : "Pair or team level"}<select value={entry.levelOverride ?? ""}
        onChange={event => onEntryLevel(division.id, entry.id, event.target.value || undefined)}>
        <option value="">Automatic from player levels</option>
        {cleanLevelNames([...divisionLevelOptions(division), entry.levelOverride || ""]).map(level => <option key={level}>{level}</option>)}
      </select></label>}
      <details className="prepare-tools"><summary>More player actions</summary>
        <button type="button" className="secondary" disabled={busy || state.registrations.filter(r => (r.personId || r.id) === (player.personId || player.id)).length >= 2} onClick={onSecondEntry}>Add second entry</button><RegistrationPin key={`${player.id}-${organizerPin}`} registrationId={player.id} organizerPin={organizerPin} disabled={busy} onChanged={onPinChanged} />
        <button type="button" className="danger" onClick={() => {
          if (confirm(`Remove ${player.name} from registration?`)) {
            onRemove();
          }
        }}>Remove {player.name}</button>
      </details>
    </fieldset>
  </PrepareDetails>;
}


export default function Home({ demo = false, onOpenDemoCourts }: { demo?: boolean; onOpenDemoCourts?: () => void } = {}) {
  const [state, setState] = useState<TournamentState>(() => initialTournament());
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  const [phaseMessage, setPhaseMessage] = useState("");
  const [revision, setRevision] = useState(1);
  const [view, setView] = useState<View>(demo ? "organizer" : "register");
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessMessage, setAccessMessage] = useState("");
  const [umpireAccessPin, setUmpireAccessPin] = useState("");
  const [newUmpirePin, setNewUmpirePin] = useState("");
  const [confirmUmpirePin, setConfirmUmpirePin] = useState("");
  const [umpirePinMessage, setUmpirePinMessage] = useState("");
  const [registrationDialog, setRegistrationDialog] = useState<{ divisionId: string; player?: PlayerRegistration } | null>(null);
  const [tab, setTab] = useState<Tab>("setup");
  const [registrationDivisionFilter, setRegistrationDivisionFilter] = useState("all");
  const [prepareDivisionId, setPrepareDivisionId] = useState("");
  const [selectedRegistrationId, setSelectedRegistrationId] = useState("");
  const registrationTrigger = useRef<HTMLElement | null>(null);
  const [registrationExportBusy, setRegistrationExportBusy] = useState(false);
  const [registrationExportMessage, setRegistrationExportMessage] = useState("");
  const [organizerPin, setOrganizerPin] = useState(demo ? "98765432" : "");
  const courtWindow = useCourtWindow(organizerPin);
  const [organizerReadOnly, setOrganizerReadOnly] = useState(false);
  const [organizerSessionExpired, setOrganizerSessionExpired] = useState(false);
  const organizerAuthPaused = useRef(false);
  useEffect(()=>{if(organizerSessionExpired)organizerAuthPaused.current=true;},[organizerSessionExpired]);
  const [newOrganizerPin, setNewOrganizerPin] = useState("");
  const [confirmOrganizerPin, setConfirmOrganizerPin] = useState("");
  const [pinChangeMessage, setPinChangeMessage] = useState("");
  const [pinChangeBusy, setPinChangeBusy] = useState(false);
  const [unlocked, setUnlocked] = useState(demo);
  const [sync, setSync] = useState<SyncStatus>("connecting");
  const [lastConfirmedAt, setLastConfirmedAt] = useState(0);
  const [syncClock, setSyncClock] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saveConflict, setSaveConflict] = useState<{ state: TournamentState; revision: number; error: string } | null>(null);
  const conflictRef = useRef(false);
  const [selectedMatch, setSelectedMatch] = useState("");
  const [umpirePin, setUmpirePin] = useState("");
  const [umpireUnlocked, setUmpireUnlocked] = useState(false);
  const [umpireFocused, setUmpireFocused] = useState(true);
  const [courtHelp, setCourtHelp] = useState<Record<string, CourtHelpRequest>>({});
  const [helpBusyCourt, setHelpBusyCourt] = useState<number | null>(null);
  const [helpMessage, setHelpMessage] = useState("");
  const [personalUmpireFocus, setPersonalUmpireFocus] = useState(false);
  const [personalScorePending, setPersonalScorePending] = useState(false);
  const [printMode, setPrintMode] = useState<PrintMode>(null);
  const [gameActionBusy, setGameActionBusy] = useState(false);
  const gameActionInFlight = useRef(false);
  const [gameActionMessage, setGameActionMessage] = useState("");
  const [projectorFullscreen, setProjectorFullscreen] = useState(false);
  const [projectorPreviewOpen, setProjectorPreviewOpen] = useState(false);
  useEffect(() => { if (!gameActionMessage) return; const timer = setTimeout(() => setGameActionMessage(""), 8000); return () => clearTimeout(timer); }, [gameActionMessage]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const umpireTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const umpirePending = useRef<Match | null>(null);
  const umpireFailed = useRef<Match | null>(null);
  const umpireSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const umpireSaveVersion = useRef(0);
  const refreshRequests = useRef(0);
  const refreshVersion = useRef(0);
  const refreshRetry = useRef({ failures: 0, retryAt: 0 });
  const refreshSnapshot = useRef<{ pin: string; revision: number } | null>(null);
  const privateDraft = useRef(demo);
  const removedRegistrations = useRef(new Set<string>());
  const themeOverride = useRef<TournamentState["theme"] | null>(null);
  const stateRef = useRef(state);
  const revisionRef = useRef(revision);
  const dirtyRef = useRef(false);
  const localVersionRef = useRef(0);
  const saveInFlight = useRef(false);
  const saveLatestRef = useRef<() => Promise<void>>(async () => undefined);
  const touchedMatchIds = useRef(new Set<string>());
  const pollingMs = unlocked || view === "spectator" || view === "projector" ? STAFF_POLL_MS : 60000;
  const refreshInterval = sync === "connecting" || sync === "offline" ? STAFF_POLL_MS : pollingMs;
  const displaySync = syncDisplayState(sync, lastConfirmedAt, syncClock, pollingMs);
  const waitingForTournament = !lastConfirmedAt;
  useEffect(() => { const timer = setInterval(() => setSyncClock(Date.now()), 5000); return () => clearInterval(timer); }, []);

  const fetchState = useCallback(async (pin = organizerPin, staffPin = umpireAccessPin, incremental = false) => {
    refreshRequests.current += 1;
    const version = ++refreshVersion.current;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), POLL_TIMEOUT_MS);
    let retryAfter: string | null = null;
    const snapshot = refreshSnapshot.current;
    const since = incremental && pin && snapshot?.pin === pin && snapshot.revision === revisionRef.current ? snapshot.revision : null;
    if (!incremental) refreshSnapshot.current = null;
    try {
      const path = since === null ? "/api/state" : `/api/state?sinceRevision=${since}`;
      const response = await fetch(path, { signal: controller.signal, headers: pin ? { "x-organizer-pin": pin } : staffPin ? { "x-umpire-pin": staffPin } : {} });
      if (version !== refreshVersion.current) return false;
      if (pin === "session" && (response.status === 401 || response.status === 403)) {
        organizerAuthPaused.current = true;
        setOrganizerSessionExpired(true);
        setSync("offline");
        return false;
      }
      if (response.status === 429 || response.status === 503) retryAfter = response.headers.get("Retry-After");
      if (since !== null && response.status === 204) {
        refreshRetry.current = { failures: 0, retryAt: 0 };
        setLastConfirmedAt(Date.now());
        if (!dirtyRef.current && !saveInFlight.current && !umpireFailed.current && !umpirePending.current) setSync("saved");
        return true;
      }
      const data = await readStateResponse(response);
      if (version !== refreshVersion.current) return false;
      refreshRetry.current = { failures: 0, retryAt: 0 };
      setLastConfirmedAt(Date.now());
      if (!dirtyRef.current && !saveInFlight.current && !umpireFailed.current && !umpirePending.current && data.revision >= revisionRef.current) {
        const incoming = { ...data.state, theme: themeOverride.current ?? data.state.theme };
        stateRef.current = incoming;
        setState(incoming);
        revisionRef.current = data.revision;
        setRevision(data.revision);
        refreshSnapshot.current = data.organizer && pin ? { pin, revision: data.revision } : null;
        privateDraft.current = Boolean(data.organizer && pin);
        setSync("saved");
        return privateDraft.current;
      }
      return false;
    } catch {
      if (version === refreshVersion.current) {
        const retry = pollFailure(refreshRetry.current.failures, Date.now(), retryAfter);
        refreshRetry.current = retry;
        if (!dirtyRef.current && !saveInFlight.current) {
          setSync(current => current === "connecting" || retry.unavailable || !navigator.onLine ? "offline" : current);
        }
      }
    }
    finally { clearTimeout(timeout); refreshRequests.current -= 1; }
    return false;
  }, [organizerPin, umpireAccessPin]);

  useEffect(() => { const timer = setTimeout(() => void fetchState(), 0); return () => clearTimeout(timer); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (view === "umpire" && umpireUnlocked) return;
    const refresh = () => {
      if (!organizerAuthPaused.current && !dirtyRef.current && !refreshRequests.current &&
          document.visibilityState !== "hidden" && Date.now() >= refreshRetry.current.retryAt) void fetchState(undefined, undefined, true);
    };
    const timer = setInterval(refresh, refreshInterval);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [view, fetchState, refreshInterval, umpireUnlocked]);
  useEffect(() => {
    if (!printMode) return;
    const finish = () => setPrintMode(null);
    window.addEventListener("afterprint", finish, { once: true });
    const timer = setTimeout(() => window.print(), 120);
    return () => { clearTimeout(timer); window.removeEventListener("afterprint", finish); };
  }, [printMode]);

  const saveLatest = useCallback(async () => {
    if (organizerAuthPaused.current || !organizerPin || !privateDraft.current || saveInFlight.current || !dirtyRef.current || conflictRef.current) return;
    saveInFlight.current = true;
    const next = stateRef.current;
    const saveVersion = localVersionRef.current;
    setSync("saving");
    try {
      const deletions = [...removedRegistrations.current];
      const data = await writeOrganizerDraft(next, revisionRef.current, organizerPin, undefined, deletions);
      if (data.kind === "conflict") {
        conflictRef.current = true;
        setSaveConflict({ state: data.state, revision: data.revision, error: data.error || "Another device changed the tournament." });
        setSync("offline"); return;
      }
      for (const id of deletions) removedRegistrations.current.delete(id);
      revisionRef.current = data.revision; setRevision(data.revision);
      if (localVersionRef.current === saveVersion) { stateRef.current = data.state; setState(data.state); touchedMatchIds.current.clear(); dirtyRef.current = false; setDirty(false); setSync("saved"); setLastConfirmedAt(Date.now()); }
    } catch (error) {
      if (error instanceof OrganizerSessionExpiredError) { organizerAuthPaused.current = true; setOrganizerSessionExpired(true); }
      setSync("offline");
    }
    finally {
      saveInFlight.current = false;
      if (dirtyRef.current && !conflictRef.current && !organizerAuthPaused.current) {
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => void saveLatestRef.current(), 2500);
      }
    }
  }, [organizerPin]);
  useEffect(() => { saveLatestRef.current = saveLatest; }, [saveLatest]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const acceptLatestState = async () => {
    if (!saveConflict || !confirm("Load the latest tournament and discard this unsaved draft? Download the draft first if you need to reapply your changes.")) return;
    try {
      const data = await readStateResponse(await fetch("/api/state", { headers: { "x-organizer-pin": organizerPin }, signal: AbortSignal.timeout(10000) }));
      if (!data.organizer) throw new Error();
      privateDraft.current = true;
      removedRegistrations.current.clear();
      stateRef.current = data.state; setState(data.state); revisionRef.current = data.revision; setRevision(data.revision);
      dirtyRef.current = false; setDirty(false); touchedMatchIds.current.clear(); conflictRef.current = false; setSaveConflict(null); setSync("saved"); setLastConfirmedAt(Date.now());
    } catch { setGameActionMessage("Could not load the latest tournament. Your unsaved draft is retained."); }
  };

  useEffect(() => {
    if (!dirty || !organizerPin) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void saveLatest(), 2500);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [dirty, organizerPin, saveLatest, state]);

  const changeOrganizerPin = async () => {
    setPinChangeMessage("");
    if (!/^\d{8,10}$/.test(newOrganizerPin)) return setPinChangeMessage("Use 8–10 numbers for the new organizer PIN.");
    if (newOrganizerPin !== confirmOrganizerPin) return setPinChangeMessage("The new PIN entries do not match.");
    setPinChangeBusy(true);
    if (dirtyRef.current) await saveLatest();
    if (dirtyRef.current) { setPinChangeBusy(false); return setPinChangeMessage("Please wait for the current tournament changes to finish saving, then try again."); }
    try {
      const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "changeOrganizerPin", pin: organizerPin, newPin: newOrganizerPin }) });
      const data = await response.json();
      if (!response.ok) return setPinChangeMessage(data.error || "The organizer PIN could not be changed.");
      setOrganizerPin(newOrganizerPin);
      revisionRef.current = data.revision;
      setRevision(data.revision);
      setNewOrganizerPin("");
      setConfirmOrganizerPin("");
      setPinChangeMessage("Organizer PIN changed successfully.");
    } catch { setPinChangeMessage("The organizer PIN could not be changed while the site is offline."); }
    finally { setPinChangeBusy(false); }
  };

  const commit = (next: TournamentState | ((current: TournamentState) => TournamentState), deletions: string[] = []) => {
    if (conflictRef.current || !privateDraft.current) return;
    for (const id of deletions) removedRegistrations.current.add(id);
    localVersionRef.current += 1;
    dirtyRef.current = true;
    setSync("saving");
    setState((current) => { const updated = typeof next === "function" ? next(current) : next; stateRef.current = updated; return updated; });
    setDirty(true);
  };
  const updateGameDaySettings = (patch: Partial<GameDaySettings>) => commit(current => ({ ...current, gameDay: { ...gameDaySettings(current), ...patch } }));
  const { roster: umpireRoster, personalAccessConfigured } = useUmpireRoster(organizerPin, unlocked && view === "organizer" && (tab === "scores" || tab === "umpires"));
  const umpireOrganizerAction = async (body: WorkflowInput) => {
    if (gameActionInFlight.current || dirtyRef.current || saveInFlight.current || organizerReadOnly) throw new Error("Wait for tournament changes to save, then try again.");
    gameActionInFlight.current = true;
    setGameActionBusy(true);
    try { return await umpireRequest({ ...body, expectedRevision: revisionRef.current }, organizerPin); }
    finally {
      await fetchState(organizerPin);
      gameActionInFlight.current = false;
      setGameActionBusy(false);
    }
  };
  const gameCourtAction = async (action: GameDayAction, matchId: string, details: { court?: number; reason?: string; forfeitingEntryId?: string } = {}): Promise<string | null> => {
    if (gameActionInFlight.current || dirtyRef.current || saveInFlight.current) return "Wait for tournament changes to save, then retry.";
    gameActionInFlight.current = true;
    setGameActionBusy(true); setGameActionMessage("");
    try {
      const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json", "x-organizer-pin": organizerPin }, body: JSON.stringify({ action, matchId, ...details, expectedRevision: revisionRef.current }) });
      const data = await response.json();
      if (data.state && data.revision >= revisionRef.current) {
        const incoming = dirtyRef.current ? { ...stateRef.current, gameDay: { ...gameDaySettings(stateRef.current), nextBracketKey: data.state.gameDay?.nextBracketKey, bracketCourts: data.state.gameDay?.bracketCourts }, matches: data.state.matches.map((match: Match) => touchedMatchIds.current.has(match.id) ? stateRef.current.matches.find(local => local.id === match.id) ?? match : match) } : { ...data.state, theme: themeOverride.current ?? data.state.theme };
        stateRef.current = incoming; setState(incoming); revisionRef.current = data.revision; setRevision(data.revision);
        setCourtHelp(data.state.courtHelp ?? {});
      }
      if (!response.ok) throw new Error(data.error || "Game change could not be saved.");
      if (!dirtyRef.current) setSync("saved");
      setLastConfirmedAt(Date.now());
      const messages: Record<GameDayAction, string> = { dispatchGame: `Assigned to Court ${details.court}. ${stateRef.current.managedUmpires ? "The game is on the umpire dashboard." : "Give the game PIN to the umpire before play."}`, releaseGameCourt: "Court assignment removed.", holdGame: "Game placed on hold. Its reserved court is available.", resumeGame: "Game returned to the queue. Player readiness is checked again.", forfeitGame: "No-show forfeiture recorded. Review and validate the result.", clearForfeit: "Forfeiture cleared. Recorded points were kept." };
      setGameActionMessage(messages[action]); return null;
    } catch (error) { const message = error instanceof Error ? error.message : "Game change could not be saved."; setGameActionMessage(message); return message; }
    finally { gameActionInFlight.current = false; setGameActionBusy(false); }
  };
  const unlock = async (pin: string) => {
    const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "verifyOrganizer", pin }) });
    if (!response.ok) return false;
    if (pin === "session") { const accountResponse = await fetch("/api/organizers"); const accountData = await accountResponse.json(); if (!accountResponse.ok) return false; if(accountData.actor.read_only && (dirtyRef.current || umpireFailed.current || umpirePending.current)) return false; setOrganizerReadOnly(Boolean(accountData.actor.read_only)); } else setOrganizerReadOnly(false);
    const renewing = organizerAuthPaused.current;
    if (!(renewing && dirtyRef.current && privateDraft.current) && !await fetchState(pin)) {
      throw new Error("Organizer data could not be loaded. Check your connection and sign in again.");
    }
    organizerAuthPaused.current=false;setOrganizerSessionExpired(false);
    setOrganizerPin(pin); setUnlocked(true);
    if (renewing && dirtyRef.current && !conflictRef.current) await saveLatest();
    setTab(tournamentEditingLocked(stateRef.current.status) ? "scores" : "setup"); return true;
  };
  const enterOrganizer = async (pin = "session") => {
    if (!await unlock(pin)) throw new Error(pin === "session" ? "Unable to load organizer access." : "Organizer PIN did not match.");
    setView(umpireUnlocked && view === "umpire" ? "umpire" : "organizer");
    setAccessOpen(false);
  };
  const enterStaffPin = async (role: "organizer" | "umpire", pin: string) => {
    if (role === "organizer") return enterOrganizer(pin);
    if (state.managedUmpires) {
      await umpireRequest({ action: "login", pin });
    } else {
      const response = await fetch("/api/state", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "verifyAccess", pin }),
      });
      const data = await response.json();
      if (!response.ok && response.status !== 401) throw new Error(data.error || "Unable to check the staff PIN.");
      if (!response.ok || data.role !== "umpire") throw new Error("Umpire staff PIN did not match.");
      setUmpireAccessPin(pin);
      await fetchState("", pin);
    }
    setView("umpire");
    setAccessOpen(false);
  };
  const signOut = async () => {
    try {
      if (state.managedUmpires) {
        const official = await umpireRequest();
        if (official.authenticated) await umpireRequest({ action: "logout" });
      }
      if (organizerPin === "session") {
        const response = await fetch("/api/organizers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "logout" }) });
        if (!response.ok) throw new Error("Sign-out failed. Retry while connected.");
      }
    } catch (error) {
      setAccessMessage(error instanceof Error ? error.message : "Sign-out failed. Retry while connected.");
      return;
    }
    privateDraft.current = false;
    setOrganizerPin(""); setUnlocked(false); setUmpireAccessPin(""); setUmpireUnlocked(false); setUmpirePin("");
    setView("register"); setAccessMessage(""); setAccessOpen(true);
    void fetchState("", "");
  };
  const saveProjectorSettings = async (projector: ProjectorPreferences) => {
    if (dirtyRef.current) await saveLatest();
    if (dirtyRef.current || saveInFlight.current) throw new Error("Wait for tournament changes to save, then retry.");
    const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json", "x-organizer-pin": organizerPin }, body: JSON.stringify({ action: "updateProjectorSettings", projector, expectedRevision: revisionRef.current }) });
    const data = await response.json();
    if (!response.ok) { if (response.status === 409) await fetchState(); throw new Error(data.error || "Unable to save projector settings. Please retry."); }
    if (data.revision < revisionRef.current) return;
    revisionRef.current = data.revision; setRevision(data.revision);
    // Keep edits made while the preferences request was in flight.
    const incoming = dirtyRef.current ? { ...stateRef.current, projector: data.state.projector } : { ...data.state, theme: themeOverride.current ?? data.state.theme };
    stateRef.current = incoming; setState(incoming);
  };
  const changeUmpireAccessPin = async () => {
    if (!/^\d{8,10}$/.test(newUmpirePin) || newUmpirePin !== confirmUmpirePin) return setUmpirePinMessage("Enter matching 8–10 digit PINs.");
    setPinChangeBusy(true); setUmpirePinMessage("");
    try {
      if (dirtyRef.current) await saveLatest();
      if (dirtyRef.current) { setUmpirePinMessage("Wait for tournament changes to save, then try again."); return; }
      const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json", "x-organizer-pin": organizerPin }, body: JSON.stringify({ action: "changeUmpirePin", newPin: newUmpirePin }) });
      const data = await response.json();
      if (!response.ok) return setUmpirePinMessage(data.error || "Unable to save PIN.");
      revisionRef.current = data.revision; setRevision(data.revision);
      setNewUmpirePin(""); setConfirmUmpirePin(""); setUmpirePinMessage("Umpire access PIN saved. Previous PINs no longer work.");
    } catch { setUmpirePinMessage("Unable to save PIN. Please try again."); }
    finally { setPinChangeBusy(false); }
  };
  const updateDivision = (divisionId: string, patch: Partial<Division>) => commit((current) => ({ ...current, divisions: current.divisions.map((division) => division.id === divisionId ? { ...division, ...patch } : division), matches: current.matches.map(match => match.divisionId === divisionId && patch.stageScoring && !matchupIsLocked(match) ? { ...match, scoring: scoringRule(match.format, patch.stageScoring[match.stage]) } : match) }));
  const updateMatch = (nextMatch: Match) => { touchedMatchIds.current.add(nextMatch.id); commit((current) => ({ ...current, matches: current.matches.map((match) => match.id === nextMatch.id ? nextMatch : match) })); };
  const validateMatch = (matchId: string) => { touchedMatchIds.current.add(matchId); commit((current) => validateTournamentMatch(current, matchId)); };
  const unvalidateMatch = (matchId: string) => { touchedMatchIds.current.add(matchId); commit((current) => unvalidateTournamentMatch(current, matchId)); };
  const resetMatch = (matchId: string) => { const match = stateRef.current.matches.find(m => m.id === matchId); if (!match || match.validated || match.hold || match.forfeit || !confirm(`Reset ${match.label}? Scores will be cleared. The PIN, players and court will be kept.`)) return; touchedMatchIds.current.add(matchId); commit((current) => ({ ...current, matches: current.matches.map((match) => match.id === matchId ? { ...match, sets: [{ a: 0, b: 0, complete: false }], status: "ready" as const, courtInUse: false, dispatchedAt: match.court ? new Date().toISOString() : undefined, completedAt: undefined, nearCapNotified: false, validated: false } : match) })); };
  const renewMatchPin = (matchId: string) => { if (!confirm("Replace this game PIN? The old PIN will stop working. Scores will be kept.")) return; touchedMatchIds.current.add(matchId); commit((current) => regenerateMatchPin(current, matchId)); };
  const runSetupAction = async (body: Record<string, unknown>, expectedRevision: number, showOverlay = true) => {
    if (dirtyRef.current || saveInFlight.current || gameActionInFlight.current || organizerReadOnly || organizerSessionExpired) throw new Error("Wait for tournament changes to save, then try again.");
    if (revisionRef.current !== expectedRevision && body.action !== "convertLiveRoundRobin") throw new Error("The tournament changed. Review the latest state and try again.");
    gameActionInFlight.current = true;
    setGameActionBusy(true);
    if (showOverlay) setResetBusy(true);
    try {
      const headers = { "content-type": "application/json", "x-organizer-pin": organizerPin };
      const reconcileReset = async () => {
        if (!body.resetId) throw new Error("The tournament change could not be saved.");
        const latest = await fetch("/api/state", { headers, signal: AbortSignal.timeout(8000) }).then(readStateResponse).catch(() => null);
        if (latest?.organizer && latest.state.lastGameResetId === body.resetId) return latest;
        throw new Error("The reset outcome could not be confirmed. Reload and check Game Day before starting another reset.");
      };
      const response = await fetch("/api/state", {
        method: "POST", headers, body: JSON.stringify({ ...body, expectedRevision }), signal: AbortSignal.timeout(15000),
      }).catch(() => null);
      if (response && !response.ok && response.status < 500) {
        const data = await response.json().catch(() => null);
        if (response.status === 409 || response.status === 401 || response.status === 403) await fetchState(organizerPin);
        throw new Error(data?.error || "The tournament change could not be saved.");
      }
      const data = response?.ok ? await readStateResponse(response).catch(reconcileReset) : await reconcileReset();
      if (!dirtyRef.current && data.revision >= revisionRef.current) {
        const updated = { ...data.state, theme: themeOverride.current ?? data.state.theme };
        stateRef.current = updated;
        revisionRef.current = data.revision;
        setState(updated);
        setRevision(data.revision);
        setCourtHelp(updated.courtHelp ?? {});
        setLastConfirmedAt(Date.now());
      }
    } finally {
      if (showOverlay) setResetBusy(false);
      gameActionInFlight.current = false;
      setGameActionBusy(false);
    }
  };
  const changePhase = async (phase: TournamentState["status"]) => {
    if (phase === stateRef.current.status) return;
    setPhaseMessage("");
    try {
      await runSetupAction({ action: "changeTournamentPhase", phase }, revisionRef.current);
      setPhaseMessage(`Tournament phase saved as ${PHASES.find(item => item.id === phase)?.label}.`);
    } catch (error) {
      setPhaseMessage(error instanceof Error ? error.message : "The tournament phase could not be changed.");
    }
  };
  const resetAll = async (backupRevision: number, backupDigest: string, confirmation: string, reopenRegistration: boolean) => {
    setPhaseMessage("");
    await runSetupAction({ action: "resetGames", resetId: crypto.randomUUID(), backupDigest, confirmation, reopenRegistration }, backupRevision);
  };
  const updateRegistration = (registrationId: string, patch: Partial<PlayerRegistration>) => commit((current) => {
    let registrations = current.registrations.map((registration) => registration.id === registrationId ? { ...registration, ...patch } : registration);
    if ("facebookProfile" in patch || "phone" in patch) registrations = syncPlayerContacts(registrations, registrations.filter(r => r.id === registrationId));
    if (Object.prototype.hasOwnProperty.call(patch, "partnerId")) {
      registrations = registrations.map((registration) => registration.id !== registrationId && registration.partnerId === registrationId ? { ...registration, partnerId: null } : registration);
      if (patch.partnerId) registrations = registrations.map((registration) => registration.id === patch.partnerId ? { ...registration, partnerId: registrationId } : registration);
    }
    if (Object.prototype.hasOwnProperty.call(patch, "poolOverride")) {
      const linked = registrations.find((registration) => registration.id === registrationId)?.partnerId;
      if (linked) registrations = registrations.map((registration) => registration.id === linked ? { ...registration, poolOverride: patch.poolOverride } : registration);
    }
    return syncRegistrationsToEntries({ ...current, registrations });
  });

  const setRegistrationPayment = (player: PlayerRegistration, paid: boolean) => {
    const registrations = stateRef.current.registrations;
    const latest = registrations.find(entry => entry.id === player.id);
    if (!latest) return;
    const division = stateRef.current.divisions.find(item => item.id === latest.divisionId);
    const covered = registrationPaymentEntries(registrations, latest, division?.mode);
    if (covered.every(entry => entry.paid === paid)) return;
    const names = covered.map(entry => entry.name).join(" and ");
    const label = division ? `${names} in ${division.name}` : names;
    if (!confirm(paid ? `Confirm that payment for ${label} has been received?` : `Remove payment confirmation for ${label}?`)) return;
    const ids = new Set(covered.map(entry => entry.id));
    commit(current => ({ ...current, registrations: current.registrations.map(entry => ids.has(entry.id) ? { ...entry, paid } : entry) }));
  };

  const downloadRegistrationExport = async (format: "xlsx" | "csv") => {
    if (registrationExportBusy) return;
    const includesUnsavedChanges = dirty;
    setRegistrationExportBusy(true);
    setRegistrationExportMessage("");
    try {
      const { sheets, totals, warning } = await prepareRegistrationExport({ state, divisionId: registrationScope, pin: organizerPin, includePaymentData: !dirty && sync === "saved" });
      const selected = { name: "Registrations", rows: sheets.flatMap(sheet => sheet.rows) };

      const blob = format === "csv"
        ? new Blob([registrationSheetCsv(selected, totals)], { type: "text/csv;charset=utf-8" })
        : new Blob([new Uint8Array(buildRegistrationWorkbook(sheets))], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `racketeers-registrations-${new Date().toISOString().slice(0, 10)}${format === "csv" ? ".csv" : ".xlsx"}`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setRegistrationExportMessage([includesUnsavedChanges ? "Export includes unsaved changes shown here." : "Export ready.", warning || "Billing totals appear once per scope. Legacy review amounts can repeat across linked players. Proof links expire after 7 days."].join(" "));
    } catch (error) {
      setRegistrationExportMessage(error instanceof Error ? error.message : "Unable to export registrations.");
    } finally {
      setRegistrationExportBusy(false);
    }
  };

  const moveRegisteredPair = (playerId: string, targetDivisionId: string) => {
    const player = state.registrations.find(item => item.id === playerId);
    const partner = player && state.registrations.find(item => item.id === player.partnerId && item.partnerId === player.id && item.divisionId === player.divisionId);
    const sourceDivision = player && state.divisions.find(item => item.id === player.divisionId);
    const targetDivision = state.divisions.find(item => item.id === targetDivisionId);
    if (!player || !partner || !sourceDivision || !targetDivision || targetDivision.mode !== "doubles") return;
    const confirmed = window.confirm(`Move ${player.name} and ${partner.name} from ${sourceDivision.name} to ${targetDivision.name}? Existing matchups, scores, and schedules in both divisions will be cleared so they can be rebuilt. Player details and payment records will be kept.`);
    if (!confirmed) return;
    const affected = new Set([player.divisionId, targetDivisionId]);
    commit(current => syncRegistrationsToEntries({
      ...current,
      registrations: current.registrations.map(item => item.id === player.id || item.id === partner.id ? { ...item, divisionId: targetDivisionId, poolOverride: null } : item),
      matches: current.matches.filter(match => !affected.has(match.divisionId)),
    }));
  };

  const resetRegistrationScope = async (divisionId?: string) => {
    if (dirty || sync !== "saved" || resetBusy) return;
    const scope = divisionId ? state.divisions.find(d => d.id === divisionId)?.name : "ALL divisions";
    const count = state.registrations.filter(r => !divisionId || r.divisionId === divisionId).length;
    const confirmation = prompt(`Reset registration for ${scope}? This permanently removes ${count} player records and the affected matchups, scores and schedules. Division settings and the tournament phase stay unchanged. Other divisions are kept when resetting one division. Stored payment photos are not deleted. This cannot be undone. Type RESET to continue.`);
    if (confirmation !== "RESET") return;
    setResetBusy(true); setResetMessage("");
    try {
      const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json", "x-organizer-pin": organizerPin }, body: JSON.stringify({ action: "resetRegistrations", divisionId, expectedRevision: revisionRef.current, confirmation }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Registration reset failed.");
      await fetchState(organizerPin);
      setResetMessage(`Registration reset for ${scope}. Open the Registration phase in Setup when you are ready to accept players.`);
    } catch (error) { setResetMessage(error instanceof Error ? error.message : "Unable to reset registration."); }
    finally { setResetBusy(false); }
  };
  const removeRegistration = (registrationId: string) => commit((current) => syncRegistrationsToEntries({ ...current, registrations: current.registrations.filter((item) => item.id !== registrationId).map((item) => item.partnerId === registrationId ? { ...item, partnerId: null } : item) }), [registrationId]);
  const updateChampionshipMatchup = (matchId: string, side: "entryAId" | "entryBId", entryId: string) => commit((current) => ({ ...current, matches: current.matches.map((match) => match.id === matchId && !matchupIsLocked(match) ? { ...match, [side]: entryId || null } : match) }));
  const addNewDivision = () => commit((current) => addDivision(current));
  const copyDivision = (divisionId: string) => commit((current) => duplicateDivision(current, divisionId));
  const deleteDivision = (divisionId: string) => commit((current) => removeDivision(current, divisionId),
    stateRef.current.registrations.filter(player => player.divisionId === divisionId).map(player => player.id));
  const updateEntry = (divisionId: string, entryId: string, patch: Partial<Entry>) => updateDivision(divisionId, { entries: state.divisions.find((division) => division.id === divisionId)?.entries.map((entry) => entry.id === entryId ? { ...entry, ...patch } : entry) ?? [] });

  const queueUmpireSave = (match: Match) => {
    if (organizerAuthPaused.current) { umpireFailed.current=match;setSync("offline");return; }
    umpirePending.current = match;
    const saveVersion = ++umpireSaveVersion.current;
    setSync("saving");
    if (umpireTimer.current) clearTimeout(umpireTimer.current);
    umpireTimer.current = setTimeout(() => {
      const snapshot = umpirePending.current;
      if (!snapshot) return;
      umpirePending.current = null;
      umpireSaveQueue.current = umpireSaveQueue.current.then(async () => {
        const completingGame = snapshot.status === "finished";
        const response = await fetch("/api/state", { method: "PATCH", headers: { "content-type": "application/json", ...(unlocked ? { "x-organizer-pin": organizerPin } : { "x-umpire-pin": umpireAccessPin }) }, body: JSON.stringify({ matchId: snapshot.id, pin: umpirePin, sets: snapshot.sets, ...(completingGame ? { action: "completeGame" } : { status: snapshot.status, finishSeparately: true }) }) });
        const data = await response.json();
        if (!response.ok) {
          if (response.status === 409 && (data.gameLocked || data.error === "Organizer-validated games are locked")) {
            umpirePending.current = null; umpireFailed.current = null; umpireSaveVersion.current += 1;
            if (umpireTimer.current) clearTimeout(umpireTimer.current);
            setUmpireUnlocked(false);
            await fetchState("");
            alert(completingGame ? data.error || "The game was not completed." : `${data.error || "This game was locked by the organizer."} Unsaved taps were not applied.`);
            return;
          }
          throw new Error(data.error || "Score update failed");
        }
        revisionRef.current = data.revision;
        setRevision(data.revision);
        if (umpireSaveVersion.current === saveVersion && !umpirePending.current) {
          if (completingGame) {
            const completed = (data.state?.matches as Match[] | undefined)?.find(match => match.id === snapshot.id);
            if (completed?.status !== "finished") throw new Error("Game completion was not confirmed");
            setState(current => ({ ...current, matches: current.matches.map(match => match.id === completed.id ? completed : match) }));
          }
          umpireFailed.current = null; setSync("saved"); setLastConfirmedAt(Date.now());
        }
      }).catch(() => { if (umpireSaveVersion.current === saveVersion) { umpireFailed.current = snapshot; setSync("offline"); } });
    }, 1000);
  };
  const toggleCourtHelp = async (court: number, help: boolean) => {
    if (helpBusyCourt !== null) return;
    setHelpBusyCourt(court); setHelpMessage("");
    try {
      const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json", ...(unlocked ? { "x-organizer-pin": organizerPin } : { "x-umpire-pin": umpireAccessPin }) }, body: JSON.stringify({ action: "courtHelp", court, help, matchId: selectedMatch, pin: umpirePin }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Help status was not saved.");
      setCourtHelp(data.courtHelp);
    } catch (error) { setHelpMessage(error instanceof Error ? error.message : "Help status was not saved. Please try again."); }
    finally { setHelpBusyCourt(null); }
  };
  const changeUmpireScore = (setIndex: number, side: "a" | "b", delta: number) => {
    const currentMatch = umpirePending.current ?? state.matches.find((match) => match.id === selectedMatch);
    if (!currentMatch || currentMatch.validated || currentMatch.hold || currentMatch.forfeit) return;
    const nextMatch = adjustMatchScore(currentMatch, setIndex, side, delta);
    setState((current) => ({ ...current, matches: current.matches.map((match) => match.id === nextMatch.id ? nextMatch : match) }));
    queueUmpireSave(nextMatch);
  };
  const finishUmpireSet = (setIndex: number) => {
    const currentMatch = umpirePending.current ?? state.matches.find((match) => match.id === selectedMatch);
    if (!currentMatch || currentMatch.validated || currentMatch.hold || currentMatch.forfeit) return;
    if (!confirm(`Complete set ${setIndex + 1} at ${currentMatch.sets[setIndex]?.a}–${currentMatch.sets[setIndex]?.b}? Scoring will be locked for this set.`)) return;
    const scored = completeMatchSet(currentMatch, setIndex);
    if (scored === currentMatch) return;
    const nextMatch = applyUmpireSets(currentMatch, scored.sets, true);
    setState((current) => ({ ...current, matches: current.matches.map((match) => match.id === nextMatch.id ? nextMatch : match) }));
    queueUmpireSave(nextMatch);
  };
  const finishUmpireGame = () => {
    const match = state.matches.find(item => item.id === selectedMatch);
    if (sync !== "saved" || !match || match.status === "finished" || match.validated || match.hold || match.forfeit || !matchWinner(match)) return;
    // Keep the court in use until the server acknowledges the handoff.
    queueUmpireSave({ ...match, status: "finished" });
  };
  const unlockUmpireSet = (setIndex: number) => {
    const currentMatch = umpirePending.current ?? state.matches.find((match) => match.id === selectedMatch);
    if (!currentMatch || currentMatch.validated || currentMatch.hold || currentMatch.forfeit) return;
    if (!confirm(`Unlock set ${setIndex + 1} to correct its score?`)) return;
    const nextMatch = uncompleteMatchSet(currentMatch, setIndex);
    if (nextMatch === currentMatch) return;
    setState((current) => ({ ...current, matches: current.matches.map((match) => match.id === nextMatch.id ? nextMatch : match) }));
    queueUmpireSave(nextMatch);
  };

  useEffect(() => {
    if (!umpireUnlocked || sync === "saved") return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [umpireUnlocked, sync]);

  const entryMap = useMemo(() => new Map(state.divisions.flatMap((division) => division.entries).map((entry) => [entry.id, entry])), [state.divisions]);
  const publicMatches = state.matches.filter((match) => match.entryAId && match.entryBId);
  const liveMatches = publicMatches.filter((match) => match.status === "live" && (!isProvisionalMatch(match) || isMatchUsingCourt(match)));
  const finishedMatches = publicMatches.filter((match) => match.status === "finished" && !match.voidedResult && match.umpireWorkflow?.phase !== "voided");

  const renderStandings = () => <div className="stack">{state.divisions.map((division) => <section className="card standings-card" key={division.id}><div className="section-head"><div><p className="eyebrow">Regular stage</p><h2>{division.name} Standings</h2></div><span className="tie-note">Wins → Point Difference → Points For</span></div><StandingsTable state={state} division={division} /></section>)}</div>;

  const registrationLocked = tournamentEditingLocked(state.status);
  const registrationBlocked = registrationLocked || organizerReadOnly || organizerSessionExpired;
  const paymentControls: ReceiptPaymentControls = {
    state,
    disabled: registrationBlocked || dirty || sync !== "saved" || gameActionBusy,
    change: (registrationId, mutation) => runSetupAction({ ...mutation, registrationId }, revisionRef.current, false),
  };
  const registrationScope = state.divisions.some(division => division.id === registrationDivisionFilter) ? registrationDivisionFilter : "all";
  const paymentReport = view === "organizer" && tab === "registration" && unlocked
    ? registrationPaymentReport(state, registrationScope)
    : null;
  const prepareDivision = state.divisions.find(division => division.id === prepareDivisionId) ?? state.divisions[0];
  const selectPrepareDivision = (divisionId: string) => {
    setPrepareDivisionId(divisionId);
    setRegistrationDivisionFilter(current => current === "all" ? current : divisionId);
    setSelectedRegistrationId("");
  };
  const divisionOrder = prepareDivision && <DivisionOrder
    divisions={state.divisions} selected={prepareDivision.id} locked={registrationBlocked || gameActionBusy}
    onSelect={selectPrepareDivision} onMove={(divisionId, direction) => {
      if (registrationBlocked || gameActionBusy || conflictRef.current || !privateDraft.current) return;
      setPrepareDivisionId(divisionId);
      commit(current => moveDivision(current, divisionId, direction));
    }} />;
  const registrationDivisions = state.divisions.filter(division => registrationScope === "all" || division.id === registrationScope);
  const visibleRegistrations = state.registrations.filter(player => registrationScope === "all" || player.divisionId === registrationScope);
  const selectedRegistration = visibleRegistrations.find(player => player.id === selectedRegistrationId);

  const organizerContent = !unlocked ? <PinGate onUnlock={unlock} title={tab === "scores" ? "Group Scores & PINs" : "Organizer access"} /> : <>
    {tab === "accounts" && <OrganizerAccounts blocked={organizerReadOnly || organizerSessionExpired || dirty || sync !== "saved"} pin={organizerPin} configured={Boolean(state.organizerAccountsEnabled)} onSignOut={()=>{setOrganizerReadOnly(false);setOrganizerPin("");setUnlocked(false);setView("register");setAccessOpen(true);void fetchState("", "");}} />}
    {tab === "setup" && <div className="stack">{!demo && <section className="card organizer-demo-link"><h2>Practice in demo mode</h2><p>Try features with fictional data in a separate tab. Sign in with organizer access. Demo changes stay in the practice tab.</p><a className="secondary" href="/demo" target="_blank" rel="noopener noreferrer">Open organizer demo</a></section>}<TournamentBackup pin={organizerPin} disabled={dirty || sync !== "saved"} /><PhaseTracker state={state} onChange={dirty || sync !== "saved" || gameActionBusy ? undefined : changePhase} />{phaseMessage && <p className="phase-lock-note" role="status">{phaseMessage}</p>}{tournamentEditingLocked(state.status) && <p className="phase-lock-note">Registration and bracket regeneration are locked during Live and Completed.</p>}{state.status === "live" && <LiveStageScoring divisions={state.divisions} busy={dirty || sync !== "saved" || gameActionBusy || organizerReadOnly || organizerSessionExpired} onSave={(divisionId, stage, scoring, expectedScoring) => runSetupAction({ action: "updateLiveStageScoring", divisionId, stage, scoring, expectedScoring }, revisionRef.current, false)} />}{state.status === "live" && <LiveRoundRobin state={state} pin={organizerPin} busy={dirty || sync !== "saved" || gameActionBusy || organizerReadOnly || organizerSessionExpired} onApply={(backupRevision, backupDigest, confirmation, additions) => runSetupAction({ action: "convertLiveRoundRobin", backupDigest, confirmation, additions }, backupRevision, false)} />}<section className="card game-day-settings"><div className="section-head"><div><p className="eyebrow">Game day operations</p><h2>Queue & player notifications</h2><p>Keep players ready while each court approaches the end of a match.</p></div></div><div className="form-grid"><label className="check-field"><input type="checkbox" checked={gameDaySettings(state).evenRotation} onChange={e => updateGameDaySettings({ evenRotation: e.target.checked })} />Rotate evenly across brackets</label><label>Minimum player rest (minutes)<DraftNumberInput min={0} max={120} value={gameDaySettings(state).restMinutes} onCommit={restMinutes => updateGameDaySettings({ restMinutes })} /></label><label className="check-field"><input type="checkbox" checked={gameDaySettings(state).nearCapEnabled} onChange={e => updateGameDaySettings({ nearCapEnabled: e.target.checked })} />Notify next players near the cap</label><label>Notify when X points from cap<DraftNumberInput min={1} max={99} value={gameDaySettings(state).nearCapPoints} onCommit={nearCapPoints => updateGameDaySettings({ nearCapPoints })} /></label></div><p className="desk-settings-help">Warnings appear on the organizer board, Spectator and Projector views. Uses the current stage’s score cap (the target for first-to-score games). Multi-set warnings appear only when the set could finish the match. Rest is tracked from newly completed games.</p><ResetGames gameCount={state.matches.length} revision={revision} pin={organizerPin} managedUmpires={Boolean(state.managedUmpires)} canReopenRegistration={state.status !== "registration"} disabled={dirty || sync !== "saved" || gameActionBusy || resetBusy} onReset={resetAll} /></section><fieldset className="phase-fieldset" disabled={tournamentEditingLocked(state.status)}><div className="stack"><section className="card"><div className="section-head"><div><p className="eyebrow">Tournament controls</p><h2>Badminton Setup</h2></div><span className="rule-pill">Badminton only</span></div>
      <div className="form-grid"><label>Tournament name<input value={state.tournamentName} onChange={(event) => commit({ ...state, tournamentName: event.target.value })} /></label><label className="venue-field">Location / venue<input maxLength={200} placeholder="Venue name and address" value={state.venue || ""} onChange={event => commit({ ...state, venue: event.target.value })} /></label><RegistrationContactInput value={state.registrationContactUrl || ""} onCommit={value => commit({ ...state, registrationContactUrl: value })} /><label>Number of courts<DraftNumberInput min={1} max={20} value={state.courts} onCommit={(value) => commit({ ...state, courts: value })} /></label><label>Start date<input type="date" value={state.startDate} onChange={(event) => commit({ ...state, startDate: event.target.value })} /></label><label>End date<input type="date" value={state.endDate} onChange={(event) => commit({ ...state, endDate: event.target.value })} /></label><label>Daily start (Philippine time)<input type="time" value={state.dayStart} onChange={(event) => commit({ ...state, dayStart: event.target.value })} /></label><label>Daily end<input type="time" value={state.dayEnd} onChange={(event) => commit({ ...state, dayEnd: event.target.value })} /></label><label>Estimated game duration<DraftNumberInput min={5} value={state.gameDuration} onCommit={(value) => commit({ ...state, gameDuration: value })} /></label></div>
      <div className="info-strip"><b>Badminton presets</b><span>Regular: 1 game to 31, win by 2, cap 35</span><span>Medal rounds: best of 3 to 21, win by 2, cap 30</span></div></section>
      <RegistrationDeadlineInput value={state.registrationClosesAt || ""} onCommit={registrationClosesAt => commit(current => ({ ...current, registrationClosesAt }))} />
      <PaymentSettings organizerPin={organizerPin} />
      <section className="division-toolbar"><div><p className="eyebrow">Custom competition structure</p><h2>Divisions</h2><p>Add as many divisions as the event needs. Every division can use a different name, competition type, bracket, and scoring format.</p></div><button className="primary" onClick={addNewDivision}>Add Division</button></section>
      {state.divisions.length > 1 && <section className="card" aria-label="Division order">{divisionOrder}</section>}
      {state.divisions.map((division) => <section className="card" key={division.id}><div className="section-head"><label className="division-name-field">Division name<input className="title-input" value={division.name} onChange={(event) => updateDivision(division.id, { name: event.target.value })} /></label><div className="division-actions"><span className="mode-badge">{division.mode}</span><button className="ghost" onClick={() => copyDivision(division.id)}>Duplicate</button><button className="danger" disabled={state.divisions.length === 1} onClick={() => { if (confirm(`Remove ${division.name}? Its registrations and matches will also be removed.`)) deleteDivision(division.id); }}>Remove</button></div></div><div className="form-grid compact">
        <label>Who can enter this division?<textarea maxLength={300} value={division.eligibilityHint || ""} placeholder="Eligibility, level or invitation requirements" onChange={event => updateDivision(division.id, { eligibilityHint: event.target.value })} /></label>
        <fieldset className="division-pricing"><legend>Registration prices per player (PHP)</legend><p>Enter 0 for an included shirt or free entry. Blank means players must confirm pricing. First and second entry fees exclude the separately listed shirt charge.</p>{([["entry", "First entry"], ["additionalEntry", "Second entry with tournament shirt"], ["additionalEntryNoShirt", "Second entry without shirt"], ["tournamentShirt", "Tournament shirt surcharge"], ["blackShirt", "Black shirt (existing records)"]] as const).map(([key, label]) => <RegistrationPriceInput key={key} label={label} value={division.registrationPricing?.[key] ?? ""} onCommit={value => updateDivision(division.id, { registrationPricing: { ...(division.registrationPricing || emptyPricing()), [key]: value } })} />)}</fieldset>
        <label>Competition type<select value={division.mode} onChange={(event) => updateDivision(division.id, { mode: event.target.value as Division["mode"] })}><option value="singles">Singles</option><option value="doubles">Standard Pairing</option><option value="team">Team Game</option></select></label>
        {division.mode === "singles" && <label>Number of players<DraftNumberInput min={2} value={division.playerCount} onCommit={(value) => updateDivision(division.id, { playerCount: value })} /></label>}
        {division.mode === "doubles" && <label>Number of pairs<DraftNumberInput min={1} value={division.pairCount} onCommit={(value) => updateDivision(division.id, { pairCount: value, playerCount: value * 2, teamCount: value })} /></label>}
        {division.mode === "team" && <><label>Number of teams<DraftNumberInput min={2} value={division.teamCount} onCommit={(value) => updateDivision(division.id, { teamCount: value })} /></label><label>Players per team<DraftNumberInput min={2} value={division.playersPerTeam} onCommit={(value) => updateDivision(division.id, { playersPerTeam: value })} /></label><label>Players per pair<DraftNumberInput min={1} value={division.playersPerPair} onCommit={(value) => updateDivision(division.id, { playersPerPair: value })} /></label></>}
        <label>Group-stage bracket<select value={division.bracketFormat} onChange={(event) => updateDivision(division.id, { bracketFormat: event.target.value as Division["bracketFormat"] })}><option value="round_robin">Round Robin</option><option value="double_round_robin">Double Round Robin</option><option value="single_elimination">Single Elimination</option><option value="custom">Custom Match List</option></select></label>
        {division.bracketFormat === "custom" && <label>Number of group matches<DraftNumberInput min={1} value={division.customGroupGameCount} onCommit={(value) => updateDivision(division.id, { customGroupGameCount: value })} /></label>}
        <label>Number of sub-brackets<DraftNumberInput min={1} max={16} value={division.subBracketCount} onCommit={(value) => updateDivision(division.id, { subBracketCount: value })} /></label>
        {division.subBracketCount > 1 && <label>Qualifiers from each sub-bracket<DraftNumberInput min={1} max={8} value={division.qualifiersPerSubBracket} onCommit={(value) => updateDivision(division.id, { qualifiersPerSubBracket: value })} /></label>}
        <label>Group-stage match type<select value={division.groupMatchFormat} onChange={(event) => updateDivision(division.id, { groupMatchFormat: event.target.value as Division["groupMatchFormat"] })}><option value="single_31">1 Game to 31</option><option value="single_21">1 Game to 21</option><option value="best_of_3_21">Best of 3 to 21</option></select></label>
        <label>Championship format<select value={division.championshipFormat} onChange={(event) => updateDivision(division.id, { championshipFormat: event.target.value as Division["championshipFormat"] })}><option value="ladderized">Ladderized Knockout</option><option value="semifinals_final">Semifinals → Championship</option><option value="direct_medals">Top 2 Gold/Silver + Top 3/4 Bronze</option></select></label>
        {division.championshipFormat === "ladderized" && <label>Championship starts at<select value={division.knockoutSize} onChange={(event) => updateDivision(division.id, { knockoutSize: Number(event.target.value) as Division["knockoutSize"] })}><option value={64}>Round of 64</option><option value={32}>Round of 32</option><option value={16}>Round of 16</option><option value={8}>Quarterfinals</option><option value={4}>Semifinals</option><option value={2}>Final</option></select></label>}
        <label>Championship match type<select value={division.championshipMatchFormat} onChange={(event) => updateDivision(division.id, { championshipMatchFormat: event.target.value as Division["championshipMatchFormat"] })}><option value="single_31">1 Game to 31</option><option value="single_21">1 Game to 21</option><option value="best_of_3_21">Best of 3 to 21</option></select></label>
      </div>{state.status !== "live" && <details className="stage-scoring"><summary>Tie-break rules by stage</summary><p>First to the winning score ends the set immediately. With slide scoring, win by a two-point lead after the winning score, or be the first to reach the maximum score.</p>{MATCH_STAGES.map(stage => { const format = stage === "regular" ? division.groupMatchFormat : division.championshipMatchFormat; const rule = scoringRule(format, division.stageScoring?.[stage]); const change = (patch: Partial<TieBreakRule>) => updateDivision(division.id, { stageScoring: { ...division.stageScoring, [stage]: scoringRule(format, { ...rule, ...patch }) } }); return <div className="form-grid" key={stage}><h3>{stageLabel(stage)}</h3><label>Tie-break rule<select value={rule.mode} onChange={event => change({ mode: event.target.value as TieBreakRule["mode"] })}><option value="first_to_target">First to the winning score</option><option value="capped_win_by_two">Win by two (slide, with score cap)</option></select></label><label>Winning score<DraftNumberInput min={1} max={99} value={rule.target} onCommit={target => change({ target })} /></label>{rule.mode === "capped_win_by_two" && <label>Maximum score<DraftNumberInput min={rule.target} max={199} value={rule.cap} onCommit={cap => change({ cap })} /></label>}</div>; })}</details>}</section>)}
      <div className="sticky-actions"><RegenerateBrackets state={state} revision={revision} pin={organizerPin} disabled={dirty || sync !== "saved"} onSaved={() => void fetchState()} /><button className="secondary" onClick={() => commit(assignSchedule(state))}>Generate Schedule</button></div></div></fieldset>{!state.managedUmpires && <section className="card"><h2>Umpire page access</h2><p>Set or change the shared umpire PIN. Umpires can open only Umpire and Spectator views. Match PINs still protect individual scorecards.</p><div className="pin-change-form"><label>New umpire PIN<input type="password" inputMode="numeric" value={newUmpirePin} onChange={e => setNewUmpirePin(e.target.value.replace(/\D/g, "").slice(0, 10))} /></label><label>Confirm umpire PIN<input type="password" inputMode="numeric" value={confirmUmpirePin} onChange={e => setConfirmUmpirePin(e.target.value.replace(/\D/g, "").slice(0, 10))} /></label><button className="secondary" disabled={pinChangeBusy} onClick={() => void changeUmpireAccessPin()}>Save umpire PIN</button><p role="status">{umpirePinMessage}</p></div></section>}{!demo && organizerPin !== "session" && <section className="card organizer-security"><div><p className="eyebrow">Organizer security</p><h2>Change Organizer PIN</h2><p>Use 8–10 numbers. The new PIN will be required the next time the organizer area is opened.</p></div><div className="pin-change-form"><label>New PIN<input type="password" inputMode="numeric" autoComplete="new-password" value={newOrganizerPin} onChange={(event) => setNewOrganizerPin(event.target.value.replace(/\D/g, "").slice(0, 10))} /></label><label>Confirm new PIN<input type="password" inputMode="numeric" autoComplete="new-password" value={confirmOrganizerPin} onChange={(event) => setConfirmOrganizerPin(event.target.value.replace(/\D/g, "").slice(0, 10))} /></label><button type="button" className="secondary" disabled={pinChangeBusy || !newOrganizerPin || !confirmOrganizerPin} onClick={() => void changeOrganizerPin()}>{pinChangeBusy ? "Changing…" : "Change PIN"}</button>{pinChangeMessage && <p className={pinChangeMessage.includes("successfully") ? "success" : "error"}>{pinChangeMessage}</p>}</div></section>}</div>}
    {tab === "registration" && <div className="stack prepare-page">
      {registrationLocked && <p className="phase-lock-note">Registration changes are available during Setup and Registration.</p>}
      <div className="prepare-context">
        <label>Division<select value={registrationScope} onChange={event => {
          const divisionId = event.target.value;
          setRegistrationDivisionFilter(divisionId);
          if (divisionId !== "all") setPrepareDivisionId(divisionId);
          setSelectedRegistrationId("");
        }}><option value="all">All divisions</option>{state.divisions.map(division =>
          <option key={division.id} value={division.id}>{division.name}</option>)}</select></label>
        <button type="button" className="primary" disabled={registrationBlocked || dirty || sync !== "saved" || !prepareDivision}
          onClick={() => { if (prepareDivision) setRegistrationDialog({ divisionId: prepareDivision.id }); }}>Add player</button>
      </div>
      {paymentReport && <RegistrationPaymentSummary totals={paymentReport.totals} />}
      <div className="prepare-metrics">
        <span><strong>{visibleRegistrations.length}</strong> Player entries</span>
        <span><strong>{visibleRegistrations.filter(player => !player.paid).length}</strong> Unconfirmed entries</span>
        <span><strong>{visibleRegistrations.filter(player => player.secondShirt !== "none" && !player.shirtReceived).length}</strong> Shirts to hand out</span>
      </div>
      <div className="prepare-workspace prepare-registration-workspace">
        <RegistrationRoster divisions={registrationDivisions} registrations={visibleRegistrations} trackedPayments={trackedPaymentIds(state)}
          locked={registrationLocked} canEdit={!organizerReadOnly && !organizerSessionExpired}
          selectedId={selectedRegistrationId} onSelect={id => {
            registrationTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            setSelectedRegistrationId(id);
          }}
          onShirtReceived={(id, shirtReceived) => updateRegistration(id, { shirtReceived })} />
        {!registrationDialog && selectedRegistration && <RegistrationDetails key={selectedRegistration.id}
          player={selectedRegistration} state={state} registrationBlocked={registrationBlocked} busy={dirty || sync !== "saved"}
          organizerPin={organizerPin}
          onClose={() => {
            setSelectedRegistrationId("");
            requestAnimationFrame(() => registrationTrigger.current?.focus());
          }}
          onUpdate={patch => updateRegistration(selectedRegistration.id, patch)}
          onPayment={paid => setRegistrationPayment(selectedRegistration, paid)}
          paymentControls={paymentControls}
          onMove={destination => moveRegisteredPair(selectedRegistration.id, destination)}
          onEntryLevel={(divisionId, entryId, levelOverride) => updateEntry(divisionId, entryId, { levelOverride })}
          onSecondEntry={() => setRegistrationDialog({ divisionId: selectedRegistration.divisionId, player: selectedRegistration })}
          onPinChanged={() => void fetchState(organizerPin)}
          onRemove={() => { removeRegistration(selectedRegistration.id); setSelectedRegistrationId(""); }} /> }
      </div>
      <details className="card prepare-tools">
        <summary>Registration tools</summary>
        <section className="card registration-export">
          <div className="section-head">
            <div><p className="eyebrow">Validation files</p><h2>Export registered players</h2><p>CSV and PDF include payment totals for the selected division or all divisions. Excel keeps each division on its own sheet. Connected CSV and Excel exports include private evidence links.</p></div>
            <div className="action-row">
              <button type="button" className="secondary" disabled={registrationExportBusy || organizerReadOnly || organizerSessionExpired} onClick={() => void downloadRegistrationExport("csv")}>{registrationExportBusy ? "Preparing…" : "Download CSV"}</button>
              <button type="button" className="secondary" disabled={!paymentReport || organizerReadOnly || organizerSessionExpired} onClick={() => { if (paymentReport) setPrintMode({ type: "registration-payments", tournamentName: state.tournamentName, report: paymentReport }); }}>Print / Save PDF</button>
              <button type="button" className="primary" disabled={registrationExportBusy || organizerReadOnly || organizerSessionExpired} onClick={() => void downloadRegistrationExport("xlsx")}>{registrationExportBusy ? "Preparing…" : "Download Excel"}</button>
            </div>
          </div>
          {registrationExportMessage && <p role="status">{registrationExportMessage}</p>}
        </section>
        <fieldset className="phase-fieldset stack" disabled={registrationBlocked}>
          <PaymentReviewQueue state={state} pin={organizerPin} paymentControls={paymentControls} />
          <ReceiptBatchReview registrations={state.registrations} pin={organizerPin} locked={registrationLocked} />
          {registrationDivisions.some(division => division.entries.some(entry => !entry.registrationIds?.length)) &&
            <section className="card"><h3>Draw entry levels</h3>
              {registrationDivisions.flatMap(division => division.entries.filter(entry => !entry.registrationIds?.length).map(entry =>
                <label key={entry.id}>{division.name} · {displayName(entry)}
                  <select value={entry.levelOverride ?? ""} onChange={event => updateEntry(division.id, entry.id, { levelOverride: event.target.value || undefined })}>
                    <option value="">Automatic from player levels</option>
                    {cleanLevelNames([...divisionLevelOptions(division), entry.levelOverride || ""]).map(level => <option key={level}>{level}</option>)}
                  </select>
                </label>))}
            </section>}
          <section className="card registration-reset"><h3>Reset registrations</h3>
            <p>Clear registrations, matchups, scores and schedules in the selected scope. Division settings are kept.</p>
            <div className="action-row">
              <button className="danger" disabled={dirty || sync !== "saved" || resetBusy}
                onClick={() => void resetRegistrationScope()}>Reset all registrations</button>
              {registrationDivisions.map(division => <button className="danger" key={division.id}
                disabled={dirty || sync !== "saved" || resetBusy}
                onClick={() => void resetRegistrationScope(division.id)}>Reset {division.name} registrations</button>)}
            </div>
          </section>
        </fieldset>
      </details>
      {resetMessage && <p role="status">{resetMessage}</p>}
    </div>}
    {tab === "draw" && <div className="stack prepare-page">
      {prepareDivision ? <>
        <div className="prepare-context">{divisionOrder}</div>
        <PrepareDraw key={prepareDivision.id} division={prepareDivision}
          matches={state.matches.filter(match => match.divisionId === prepareDivision.id)}
          locked={organizerReadOnly || organizerSessionExpired}
          onAssign={updateChampionshipMatchup}
          onManual={manualChampionshipMatchups => updateDivision(prepareDivision.id, { manualChampionshipMatchups })}
          tools={<details className="card prepare-tools draw-tools"><summary>Draw tools</summary>
            <div className="action-row"><button className="secondary" type="button" onClick={() => setTab("setup")}>Draw settings in Setup</button>
            <RegenerateBrackets state={state} revision={revision} pin={organizerPin} disabled={registrationBlocked || dirty || sync !== "saved"} onSaved={() => void fetchState()} /></div>
          </details>} />
      </> : <p>No divisions have been added yet.</p>}
    </div>}
    {tab === "umpires" && <UmpireRoster state={state} roster={umpireRoster} personalAccessConfigured={personalAccessConfigured} busy={dirty || gameActionBusy || sync !== "saved"} demo={demo} onAction={umpireOrganizerAction} />}
    {tab === "scores" && <>{courtWindow.url && <a className="court-tab-fallback" href={courtWindow.url} target="_blank" rel="noopener">Open court view in a tab</a>}{courtWindow.error && <p role="alert">{courtWindow.error}</p>}<GameDayDesk umpireRoster={umpireRoster} connectionLabel={saveConflict ? "Review save conflict" : SYNC_LABELS[displaySync]} onOpenCourtView={demo ? onOpenDemoCourts ?? courtWindow.open : courtWindow.open} state={state} busy={dirty || sync !== "saved" || gameActionBusy || helpBusyCourt !== null} help={courtHelp} onAssign={async (id, court) => { await gameCourtAction("dispatchGame", id, { court }); }} onRelease={async id => { await gameCourtAction("releaseGameCourt", id); }} onAction={gameCourtAction} onSaveQualifierPairings={(divisionId, pairings) => runSetupAction({ action: "setGroupQualifierPairings", divisionId, pairings }, revision, false)} onSaveProgressionGame={(divisionId, input) => runSetupAction({ action: "saveProgressionGame", divisionId, ...input }, revision, false)} onSettings={updateGameDaySettings} onSettingsPage={() => setTab("setup")} onPin={renewMatchPin} onReset={resetMatch} onPrint={id => setPrintMode({ type: "scorecard", matchId: id })} onPrintAll={perSheet => setPrintMode({ type: "scorecards", perSheet })} onValidate={validateMatch} onUnvalidate={unvalidateMatch} onUpdate={updateMatch} onHelp={(court, help) => void toggleCourtHelp(court, help)} renderScoreEditor={match => <MatchCard match={match} state={state} organizer onChange={updateMatch} onValidate={() => validateMatch(match.id)} onUnvalidate={() => unvalidateMatch(match.id)} onReset={() => resetMatch(match.id)} onPrint={() => setPrintMode({ type: "scorecard", matchId: match.id })} />} />{state.managedUmpires && <OrganizerUmpireReviews state={state} roster={umpireRoster} busy={dirty || gameActionBusy || sync !== "saved"} onAction={umpireOrganizerAction} />}{(gameActionMessage || helpMessage) && <p className="desk-action-message" role="status">{gameActionMessage || helpMessage}</p>}</>}
    {tab === "schedule" && <section className="card"><div className="section-head"><div><p className="eyebrow">Court plan</p><h2>Tournament Schedule</h2></div><div className="action-row"><button className="ghost" onClick={() => setPrintMode({ type: "schedule" })}>Print Schedule</button><button className="secondary" onClick={() => commit(assignSchedule(state))}>Regenerate Schedule</button></div></div>{state.matches.some(match => !match.scheduledAt) && <p role="status">{state.matches.filter(match => !match.scheduledAt).length} games have no scheduled time. Review daily hours and court capacity.</p>}<div className="schedule-list editable-schedule">{[...state.matches].sort((a, b) => (a.scheduledAt ?? "z").localeCompare(b.scheduledAt ?? "z")).map((match) => <div className="schedule-row" key={match.id}><input aria-label={`${match.label} scheduled time`} type="datetime-local" value={inputDateTime(match.scheduledAt)} disabled={match.validated} onChange={(event) => { const nextMatch = { ...match, scheduledAt: event.target.value ? new Date(event.target.value).toISOString() : null }; const candidate = { ...state, matches: state.matches.map((item) => item.id === match.id ? nextMatch : item) }; if (nextMatch.court && !isCourtAvailable(candidate, nextMatch.court, nextMatch.id)) alert(`Court ${nextMatch.court} is already assigned at that time.`); else updateMatch(nextMatch); }} /><select aria-label={`${match.label} scheduled court`} value={match.court ?? ""} disabled={match.validated} onChange={(event) => { const court = Number(event.target.value) || null; if (!court || isCourtAvailable(state, court, match.id)) updateMatch({ ...match, court }); else alert(`Court ${court} is already assigned at this time.`); }}><option value="">Court TBD</option>{Array.from({ length: state.courts }, (_, index) => { const court = index + 1; const available = isCourtAvailable(state, court, match.id); return <option key={court} value={court} disabled={!available}>Court {court}{available ? "" : " · In use"}</option>; })}</select><span>{match.label}</span><strong>{displayName(entryMap.get(match.entryAId ?? ""))} vs {displayName(entryMap.get(match.entryBId ?? ""))}</strong><Status match={match} /></div>)}</div></section>}
    {tab === "standings" && <TournamentProgress state={state} onPrintAll={perSheet => setPrintMode({ type: "scorecards", perSheet })} />}
  </>;

  const umpireMatch = state.matches.find((match) => match.id === selectedMatch);
  const umpireContent = state.managedUmpires ? <UmpireDashboard onSignIn={() => setAccessOpen(true)} onFocusChange={setPersonalUmpireFocus} onScorePending={setPersonalScorePending} onPrint={(match, division, number) => setPrintMode({ type: "scorecard", matchId: match.id, number, snapshot: { ...state, divisions: division ? [division] : [], matches: state.matches.some(item => item.id === match.id) ? state.matches.map(item => item.id === match.id ? match : item) : [match] } })} /> : !umpireUnlocked ? <section className="gate card"><div className="gate-icon"><Key size={30} aria-hidden="true" /></div><p className="eyebrow">Umpire console</p><h2>Open a Match</h2><p>Enter the four-digit match PIN. The correct scorecard will open automatically.</p><form onSubmit={async (event) => { event.preventDefault(); const response = await fetch("/api/state", { method: "POST", headers: { "content-type": "application/json", ...(unlocked ? { "x-organizer-pin": organizerPin } : { "x-umpire-pin": umpireAccessPin }) }, body: JSON.stringify({ action: "verifyMatch", pin: umpirePin }) }); const data = await response.json(); if (!response.ok || !data.match) return alert(data.error || "Match PIN did not match an available game."); setSelectedMatch(data.match.id); setState((current) => ({ ...current, matches: [...current.matches.filter((match) => match.id !== data.match.id), data.match] })); setUmpireFocused(true); setUmpireUnlocked(true); }}><input aria-label="Match PIN" type="password" inputMode="numeric" autoComplete="off" placeholder="Match PIN" value={umpirePin} onChange={(event) => setUmpirePin(event.target.value.replace(/\D/g, "").slice(0, 4))} /><button className="primary" disabled={umpirePin.length !== 4}>Open Scorecard</button></form></section> : umpireMatch ? <UmpireScorecard key={umpireMatch.id} match={umpireMatch} state={state} sync={sync} focused={umpireFocused} helpRequested={Boolean(umpireMatch.court && courtHelp[umpireMatch.court])} helpBusy={helpBusyCourt !== null} helpMessage={helpMessage} onToggleHelp={() => umpireMatch.court && void toggleCourtHelp(umpireMatch.court, !courtHelp[umpireMatch.court])} onToggleFocus={() => setUmpireFocused(value => !value)} onPrint={() => setPrintMode({ type: "scorecard", matchId: umpireMatch.id })} onExit={() => setUmpireUnlocked(false)} onRetry={() => { const match = umpireFailed.current; if (match) queueUmpireSave(match); }} onScoreStep={changeUmpireScore} onCompleteSet={finishUmpireSet} onCompleteGame={finishUmpireGame} onUnlockSet={unlockUmpireSet} /> : null;

  const spectatorContent = <div className="stack"><NextGameNotice state={state} /><section className="scoreboard-hero"><p className="eyebrow">Live tournament</p><h2>{state.tournamentName}</h2>{state.venue?.trim() && <p className="event-venue">{state.venue}</p>}<p>{liveMatches.length} live · {finishedMatches.length} finished · {state.courts} courts</p></section><div className="live-grid">{(liveMatches.length ? liveMatches : publicMatches.filter((match) => match.status !== "finished").slice(0, 6)).map((match) => <MatchCard key={match.id} match={match} state={state} />)}</div>{renderStandings()}</div>;
  const projectorContent = <Projector state={state} onFullscreenChange={setProjectorFullscreen} />;
  const organizerArea = tab === "scores" || tab === "schedule" || tab === "projector" || tab === "umpires" ? "run" : tab === "standings" ? "results" : "prepare";

  return <main className={`clubhouse-site ${state.theme === "black" ? "dark oled" : state.theme === "dark" ? "dark" : ""} ${view === "register" ? "registration-view" : ""} ${view === "umpire" && (state.managedUmpires ? personalUmpireFocus : umpireUnlocked && umpireFocused) ? "umpire-focused" : ""} ${view === "organizer" && unlocked ? "desk-organizer" : ""} ${view === "projector" && projectorFullscreen ? "projector-fullscreen" : ""}`}>
    {!(view === "umpire" && (state.managedUmpires ? personalUmpireFocus : umpireUnlocked && umpireFocused)) && !(view === "projector" && projectorFullscreen) && <header className="topbar" inert={Boolean(registrationDialog) || resetBusy || projectorPreviewOpen}><div className="brand"><div className="mark">R</div><div><p>Racketeers Badminton Club</p><h1>Badminton Tournament Tracker</h1></div></div>{view === "organizer" && unlocked ? <><nav className="desk-primary-nav" aria-label="Organizer workflow"><button className={organizerArea === "prepare" ? "active" : ""} aria-current={organizerArea === "prepare" ? "page" : undefined} onClick={() => setTab("setup")}>Prepare</button><button className={organizerArea === "run" ? "active" : ""} aria-current={organizerArea === "run" ? "page" : undefined} onClick={() => setTab("scores")}>Run tournament</button><button className={organizerArea === "results" ? "active" : ""} aria-current={organizerArea === "results" ? "page" : undefined} onClick={() => setTab("standings")}>Results</button></nav><details className="desk-public-views"><summary>Public views</summary><div>{(["register", "umpire", "spectator", "projector"] as View[]).map(role => <button key={role} disabled={organizerReadOnly && role === "umpire"} onClick={() => setView(role)}>{role === "register" ? "Registration" : role[0].toUpperCase() + role.slice(1)}</button>)}<button disabled={waitingForTournament || personalScorePending || dirty || sync === "saving" || (umpireUnlocked && sync === "offline")} onClick={signOut}>Sign out / switch access</button></div></details></> : <nav className="view-switch" aria-label="View">{(unlocked ? ["organizer", "register", "umpire", "spectator", "projector"] : umpireAccessPin ? ["umpire", "spectator"] : ["register", "spectator"]).map(item => <button key={item} disabled={personalScorePending && item !== "umpire"} aria-current={view === item ? "page" : undefined} className={view === item ? "active" : ""} onClick={() => setView(item as View)}>{item === "register" ? "Registration" : item[0].toUpperCase() + item.slice(1)}</button>)}<button disabled={waitingForTournament || personalScorePending || dirty || sync === "saving" || (umpireUnlocked && sync === "offline")} onClick={unlocked || umpireAccessPin ? signOut : () => setAccessOpen(true)}>{unlocked || umpireAccessPin ? "Sign out / switch access" : "Staff access"}</button></nav>}<div className="header-tools"><span className={`sync ${displaySync}`} role="status" title={lastConfirmedAt ? `Last confirmed update: ${new Date(lastConfirmedAt).toLocaleTimeString()}` : "Waiting for the first server response"}>● {saveConflict ? "Review conflict" : SYNC_LABELS[displaySync]}</span><button type="button" aria-label={`Color mode: ${THEME_LABELS[state.theme]}. Switch to ${THEME_LABELS[nextTheme(state.theme)]}`} disabled={waitingForTournament || unlocked && (organizerReadOnly || organizerSessionExpired)} title="Cycle Light, Dark and Pure black" className="theme" onClick={() => setState(current => { const theme = nextTheme(current.theme); themeOverride.current = theme; return { ...current, theme }; })}>{state.theme === "light" ? <Sun size={20} aria-hidden="true" /> : state.theme === "dark" ? <Moon size={20} aria-hidden="true" /> : <Circle size={20} weight="fill" aria-hidden="true" />}<span>{THEME_LABELS[state.theme]}</span></button></div></header>}
    {view === "organizer" && organizerArea !== "results" && <nav className="tabs" aria-label="Organizer sections" inert={Boolean(registrationDialog) || resetBusy || projectorPreviewOpen}>{organizerTabs.filter(item => !demo || item.id !== "accounts").filter(item => organizerArea === "prepare" ? ["setup", "registration", "draw", "accounts"].includes(item.id) : ["scores", "schedule", "projector", "umpires"].includes(item.id)).map((item) => <button key={item.id} aria-pressed={tab === item.id} className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}>{item.label}</button>)}</nav>}
    {!organizerSessionExpired && (unlocked || umpireAccessPin) && view !== "projector" && !projectorPreviewOpen && <fieldset className="organizer-view-only-scope" disabled={unlocked && organizerReadOnly}><StaffCourtUpdates gameDayVisible={view === "organizer" && tab === "scores"} onSessionExpired={setOrganizerSessionExpired} key={organizerPin || umpireAccessPin} organizerPin={unlocked ? organizerPin : ""} umpirePin={umpireAccessPin} onStatus={setCourtHelp} onClearHelp={court => void toggleCourtHelp(court, false)} busyCourt={helpBusyCourt} /></fieldset>}
    {organizerSessionExpired && unlocked && <section className="card" role="alert"><h2>Sign in again</h2><p>Organizer access has expired or changed. Saving is paused; your complete unsaved draft is retained. Signing in keeps the original revision checks.</p><button className="primary" onClick={()=>setAccessOpen(true)}>Renew organizer sign-in</button></section>}
    {saveConflict && unlocked && <section className="card save-conflict" role="alert"><h2>Review changes before continuing</h2><p>{saveConflict.error} Automatic saving is paused and your unsaved draft is retained.</p><p>Differences: {conflictingSections(state, saveConflict.state).join(", ") || "server validation"}. Latest snapshot: {saveConflict.state.registrations.length} player entries, {saveConflict.state.matches.length} games.</p><div className="action-row"><button type="button" onClick={() => downloadJson({ format: "racketeers-unsaved-draft", revision: revisionRef.current, state: stateRef.current }, "racketeers-unsaved-draft.json")}>Download my unsaved draft</button><button type="button" className="primary" onClick={() => void acceptLatestState()}>Load latest and reapply changes</button></div><small>The draft is a private reference file, not an automatic restore. Loading latest preserves other devices’ saved changes.</small></section>}
    <div inert={Boolean(registrationDialog) || resetBusy || Boolean(saveConflict)} className={view === "projector" ? "projector-container" : "content"}>{waitingForTournament ? <section className="tournament-connection" aria-label="Tournament connection">
      <p role="status">{sync === "offline" ? "Tournament information is temporarily unavailable." : "Loading tournament information…"}</p>
      {sync === "offline" && <button type="button" className="secondary" onClick={() => {
        if (refreshRequests.current) return;
        setSync("connecting");
        void fetchState();
      }}>Try again</button>}
    </section> : view === "organizer" ? (tab === "projector" && unlocked ? <>{organizerReadOnly && <p className="view-only-notice">View-only organizer access — changes are disabled.</p>}<fieldset className="organizer-view-only-scope" disabled={organizerReadOnly || organizerSessionExpired} onClickCapture={event=>{if(organizerReadOnly && event.target instanceof Element && event.target.closest("a"))event.preventDefault();}}><ProjectorSettings state={state} organizerPin={organizerPin} onSave={saveProjectorSettings} onPreviewChange={setProjectorPreviewOpen} /></fieldset></> : <>{organizerReadOnly && <p className="view-only-notice" role="status">View-only organizer access — changes are disabled.</p>}<fieldset className="organizer-view-only-scope" disabled={(organizerReadOnly || organizerSessionExpired) && !["registration", "draw", "accounts"].includes(tab)} onClickCapture={event=>{if(organizerReadOnly && event.target instanceof Element && event.target.closest("a"))event.preventDefault();}}>{organizerContent}</fieldset></>) : view === "register" ? <PublicRegistration state={state} onSaved={() => void fetchState(unlocked ? organizerPin : "")} /> : view === "umpire" ? umpireContent : view === "spectator" ? (!unlocked && !umpireAccessPin && !tournamentEditingLocked(state.status) ? <TournamentCountdown state={state} /> : spectatorContent) : projectorContent}</div>
    {helpMessage && view !== "organizer" && view !== "umpire" && <p className="staff-updates-warning" role="alert">{helpMessage}</p>}
    {resetBusy && <div className="modal-backdrop"><section className="card" role="dialog" aria-modal="true" aria-label="Resetting registration"><p role="status">Resetting registration…</p></section></div>}
    {accessMessage && <p role="alert">{accessMessage}</p>}
    {accessOpen && <StaffAccessDialog
      accountsEnabled={Boolean(state.organizerAccountsEnabled)}
      personalUmpirePin={Boolean(state.managedUmpires)}
      renewingOrganizer={organizerSessionExpired && unlocked}
      onClose={() => setAccessOpen(false)}
      onOrganizerLogin={enterOrganizer}
      onPinLogin={enterStaffPin}
    />}
    {registrationDialog && unlocked && <div className="modal-backdrop"><section className="registration-dialog" role="dialog" aria-modal="true" aria-label="Register player"><button className="secondary" onClick={() => setRegistrationDialog(null)}>Close registration form</button><PublicRegistration key={registrationDialog.player?.id || registrationDialog.divisionId} state={state} initialDivisionId={registrationDialog.divisionId} initialRegistration={registrationDialog.player} organizerPin={organizerPin} onSaved={() => void fetchState(organizerPin)} /></section></div>}
    {printMode && <PrintSheet state={printMode.type === "scorecard" ? printMode.snapshot ?? state : state} mode={printMode} />}
  </main>;
}
