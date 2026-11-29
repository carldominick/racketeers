import { appendStaffNotification, recordCourtCompletions } from "./staff-events";
import { courtOccupant, gameDayAction, matchupReadiness, type GameDayAction } from "./game-day";
import { normalizeProjectorSettings } from "./projector-settings";
import { accountActor, organizerRequestMatches } from "./organizer-accounts";
import { organizerPinMatches } from "./organizer-auth";
import { regenerationIssue, isTournamentPhase, phaseChangeIssue, resetTournamentGames, RESET_GAMES_CONFIRMATION } from "./organizer-safety";
import { freezeAssignedScoring, gameDaySettings, gameHasStarted, MATCH_STAGES, matchupIsLocked, publishedQualificationChanged, regenerateMatches, registrationDeadlineTime, reseedChampionships, type TieBreakRule } from "./tournament";
import { createLiveRoundRobinGames, createProgressionGame, liveRoundRobinPlan, ROUND_ROBIN_CONFIRMATION, setGroupQualifierPairings, type GroupQualifierPairing } from "./tournament";
import { courtPresence, handleUmpire } from "./umpire-service";
import { staffingIssue, type WorkflowInput } from "./umpire-workflow";
import { provisionalWorkflow } from "./umpire-types";
import { changesConfirmedBillingScope, confirmPaymentTransfer, trackedPaymentIds, undoPaymentTransfer, type PaymentPhoto, type ReceiptPaymentChange } from "./registration-payment";
import { matchWinner, isMatchUsingCourt, applyUmpireSets, completeUmpireGame, tournamentEditingLocked, setupConfiguration, contactError, syncPlayerContacts, resetRegistrations, hydrateTournament, initialTournament, isSetWon, scoringRule, matchScoreLimit, makeRegistration, makeUniqueRegistration, makeRegistrationEditPin, syncRegistrationsToEntries, type PlayerRegistration, type TournamentState } from "./tournament";

export type StateDatabase = { prepare(sql: string): { run(): Promise<{meta: {changes: number}}>; bind(...values: unknown[]): { first<T>(): Promise<T | null>; run(): Promise<{meta: {changes: number}}> } } };
export function createStateHandlers(dependencies: { database: () => Promise<StateDatabase>; initialPin: () => Promise<string | undefined>; umpireSecret?: () => Promise<string>; paymentProof?: (request: Request) => Promise<Response> }) {
const ROW_ID = "racketeers";
const billingScopeError = "This change would detach a confirmed payment. Review the transfer and its allocation before changing these registrations.";
const comparable = (value: unknown) => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
type EntryForm = Partial<PlayerRegistration> & { partnerFacebookProfile?: string; partnerPhone?: string; partnerShirtSize?: string; partnerDesiredLevel?: string; partnerClub?: string; sourceRegistrationId?: string; samePartner?: boolean; partnerSecondShirt?: "black" | "tournament" | "none" };
type RegistrationForm = EntryForm & { secondEntry?: EntryForm & { owner?: "primary" | "partner" } };
function organizerState(state: TournamentState, readOnly = false) {
  const safe = { ...state, registrations: state.registrations.map(({ registrationPinRecovery, ...registration }) => {
    void registrationPinRecovery;
    if (readOnly) delete registration.registrationPinHash;
    return registration;
  }) };
  delete safe.paymentProofShareKey;
  delete safe.organizerAccountsActivation;
  delete safe.umpireDirectory;
  if (readOnly) {
    delete safe.organizerPinHash;
    delete safe.umpirePinHash;
    safe.matches = state.matches.map(match => ({ ...match, pin: "" }));
  }
  return safe;
}
function registrationsForHash(state: TournamentState, hash?: string) {
  return hash ? state.registrations.filter(r => r.registrationPinHash === hash).map(r => editableRegistration(r, state)) : [];
}

const database = dependencies.database;
const stateTables = new WeakSet<StateDatabase>();

async function sha(value: string) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function ensureRow() {
  const db = await database();
  if (!stateTables.has(db)) {
    await db.prepare(`CREATE TABLE IF NOT EXISTS tournament_state (
      id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 1,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`).run();
    stateTables.add(db);
  }
  let row = await db.prepare("SELECT revision, payload, updated_at FROM tournament_state WHERE id = ?").bind(ROW_ID).first<{ revision: number; payload: string; updated_at: string }>();
  if (!row) {
    const state = initialTournament();
    const initialPin = await dependencies.initialPin();
    if (typeof initialPin !== "string" || !/^\d{4,10}$/.test(initialPin)) {
      throw new Error("Set the INITIAL_ORGANIZER_PIN Worker secret to 4–10 digits before first use.");
    }
    state.organizerPinHash = await sha(initialPin);
    await db.prepare("INSERT INTO tournament_state (id, revision, payload, updated_at) VALUES (?, 1, ?, ?)").bind(ROW_ID, JSON.stringify(state), state.updatedAt).run();
    row = { revision: 1, payload: JSON.stringify(state), updated_at: state.updatedAt };
  }
  return row;
}

function publicState(state: TournamentState, staff = false) {
  const safe = structuredClone(state);
  delete safe.organizerPinHash;
  delete safe.umpirePinHash;
  delete safe.umpireDirectory;
  delete safe.paymentProofShareKey;
  delete safe.paymentTransfers;
  delete safe.lastGameResetId;
  delete safe.organizerAccountsActivation;
  safe.registrations = [];
  delete safe.staffNotifications;
  delete safe.courtHelp;
  if (safe.gameDay) delete safe.gameDay.bracketCourts;
  if (!staff && !tournamentEditingLocked(state.status)) {
    safe.matches = [];
    safe.divisions = safe.divisions.map(division => ({ ...division, entries: [] }));
  }
  const publicIds = new Map<string, Map<string, string>>();
  safe.divisions = safe.divisions.map(division => {
    const ids = new Map(division.entries.map((entry, index) => [entry.id, `${division.id}-entrant-${index + 1}`]));
    publicIds.set(division.id, ids);
    return { ...division, entries: division.entries.map(entry => ({
      id: ids.get(entry.id)!, name: entry.name, players: entry.players, teamName: entry.teamName,
    })) };
  });
  safe.matches = safe.matches.map(({ umpireWorkflow, umpireHistory, resetUmpireHistoryCount, ...match }) => {
    void umpireHistory;
    void resetUmpireHistoryCount;
    const ids = publicIds.get(match.divisionId);
    const a = match.entryAId ? ids?.get(match.entryAId) ?? null : null;
    const b = match.entryBId ? ids?.get(match.entryBId) ?? null : null;
    const winnerId = match.forfeit?.winnerId ? ids?.get(match.forfeit.winnerId) : match.forfeit?.winnerId;
    return { ...match, entryAId: a, entryBId: b, forfeit: match.forfeit && winnerId !== undefined ? { ...match.forfeit, winnerId } : undefined, provisionalResult: provisionalWorkflow(umpireWorkflow) || undefined, voidedResult: umpireWorkflow?.phase === "voided" || undefined, pin: "", ...(match.hold ? { hold: { ...match.hold, reason: "" } } : {}) };
  });
  return safe;
}

async function authorized(pin: string | null, state: TournamentState) {
  return !state.organizerAccountsEnabled && organizerPinMatches(pin, state.organizerPinHash);
}

async function requestAuthorized(request: Request, state: TournamentState, pin = request.headers.get("x-organizer-pin"), readOnlyAction?: string) { return organizerRequestMatches(request, await database(), state, pin, readOnlyAction); }

async function umpireAuthorized(request: Request, state: TournamentState) {
  if (state.managedUmpires) return false;
  if (await requestAuthorized(request, state)) return true;
  const pin = request.headers.get("x-umpire-pin");
  return Boolean(pin && state.umpirePinHash && await sha(pin) === state.umpirePinHash);
}

function clean(value: unknown, max = 80) {
  return String(value ?? "").trim().slice(0, max);
}

function validStageRule(value: unknown): value is TieBreakRule {
  if (!value || typeof value !== "object") return false;
  const { mode, target, cap } = value as TieBreakRule;
  return (mode === "first_to_target" || mode === "capped_win_by_two") &&
    Number.isInteger(target) && target >= 1 && target <= 99 &&
    Number.isInteger(cap) && cap >= target && cap <= 199;
}

function editableRegistration(registration: PlayerRegistration, state?: TournamentState) {
  const { registrationPinHash: _secret, registrationPinRecovery: _recovery, ...safe } = registration;
  void _secret; void _recovery;
  const partner = state?.registrations.find((candidate) => candidate.id === registration.partnerId);
  return { ...safe, partnerFacebookProfile: partner?.facebookProfile || "", partnerPhone: partner?.phone || "", partnerName: partner?.name ?? safe.partnerName, partnerShirtSize: partner?.shirtSize ?? "M", partnerDesiredLevel: partner?.desiredLevel ?? safe.desiredLevel, partnerClub: partner?.club ?? "", partnerSecondShirt: partner?.secondShirt, partnerId: partner?.id ?? null, partnerEntryCount: partner ? state?.registrations.filter(r => (r.personId || r.id) === (partner.personId || partner.id)).length : 0, entryCount: state?.registrations.filter(r => (r.personId || r.id) === (registration.personId || registration.id)).length ?? 1 };
}

async function registrationForPin(state: TournamentState, value: string, registrationId?: string) {
  const pinHash = await sha(value);
  return state.registrations.find((registration) => registration.registrationPinHash === pinHash && (!registrationId || registration.id === registrationId));
}

async function saveStateAtRevision(state: TournamentState, revision: number, preserveGames = false) {
  const nextRevision = revision + 1;
  const next = { ...(preserveGames ? state : freezeAssignedScoring(state)), updatedAt: new Date().toISOString() };
  const db = await database();
  const result = await db.prepare("UPDATE tournament_state SET revision = ?, payload = ?, updated_at = ? WHERE id = ? AND revision = ?").bind(nextRevision, JSON.stringify(next), next.updatedAt, ROW_ID, revision).run();
  return result.meta.changes === 1 ? { state: next, revision: nextRevision } : null;
}

async function UMPIRE(request: Request, demoSession?: { token?: string; setToken: (token: string) => void }) {
  const db = await database();
  const body = request.method === "POST" ? await request.json() as WorkflowInput : undefined;
  const pin = request.headers.get("x-organizer-pin");
  const secret = await dependencies.umpireSecret?.() ?? "";
  for (let attempt = 0; ; attempt++) {
    const row = await ensureRow();
    const state = hydrateTournament(JSON.parse(row.payload));
    let organizer: string | null = null;
    if (pin && await requestAuthorized(request, state, pin)) {
      const actor = state.organizerAccountsEnabled ? await accountActor(request, db) : null;
      organizer = actor ? actor.username : "Legacy organizer";
    }
    let revisionChanged = false;
    const result = await handleUmpire(request, { state, db, organizer, revision: row.revision, secret, demoSession, save: async next => {
      const saved = await saveStateAtRevision(next, row.revision);
      revisionChanged = !saved;
      return saved;
    } }, body);
    // A score can retry after an unrelated court writes. The same match version
    // and owner must still pass validation on each new snapshot.
    if (!revisionChanged || body?.action !== "score" || attempt >= 2) return result;
  }
}

function backupPayload(state: TournamentState, raw: string) {
  if (!state.umpireDirectory) return raw;
  // Keep roster credentials and history while excluding live sessions.
  const members = state.umpireDirectory.members.map(member => ({ ...member, session: undefined, onDuty: false }));
  return JSON.stringify({ ...state, umpireDirectory: { ...state.umpireDirectory, members } });
}

async function GET(request: Request) {
  const row = await ensureRow();
  const rawState = JSON.parse(row.payload) as TournamentState;
  const params = new URL(request.url).searchParams;
  const marker = request.headers.get("x-organizer-pin");
  const actor = rawState.organizerAccountsEnabled && marker === "session" ? await accountActor(request, await database()) : null;
  const isOrganizer = rawState.organizerAccountsEnabled ? Boolean(actor && !actor.must_change) : await authorized(marker, rawState);
  const readOnly = Boolean(actor?.read_only);
  if (request.headers.has("x-organizer-pin") && !isOrganizer) return Response.json({ error: "Organizer PIN did not match." }, { status: 401 });
  if (params.has("backup")) {
    if (!isOrganizer) return Response.json({ error: "Organizer access required." }, { status: 401 });
    if (readOnly) return Response.json({ error: "Account manager access is required for backups." }, { status: 403 });
    const payload = backupPayload(rawState, row.payload);
    return Response.json({ format: "racketeers-state-backup-v1", revision: row.revision, digest: await sha(payload), payload, exportedAt: new Date().toISOString() }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (params.has("staffUpdates")) {
    if (!isOrganizer && !(await umpireAuthorized(request, rawState))) return Response.json({ error: "Staff access required." }, { status: 401 });
    return Response.json({ courtHelp: rawState.courtHelp ?? {}, notifications: isOrganizer ? rawState.staffNotifications ?? [] : [], revision: row.revision }, { headers: { "Cache-Control": "no-store" } });
  }
  if (isOrganizer && params.get("sinceRevision") === String(row.revision)) {
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  }
  const state = hydrateTournament(rawState);
  return Response.json({ state: isOrganizer ? organizerState(state, readOnly) : publicState(state, await umpireAuthorized(request, state)), revision: row.revision, organizer: isOrganizer, updatedAt: row.updated_at });
}

async function POST(request: Request) {
  const row = await ensureRow();
  const rawState = JSON.parse(row.payload) as TournamentState;
  const state = hydrateTournament(rawState);
  const body = (await request.json()) as { action?: string; phase?: unknown; reopenRegistration?: boolean; backupDigest?: string; resetId?: string; reason?: string; forfeitingEntryId?: string; projector?: unknown; court?: number; help?: boolean; divisionId?: string; expectedRevision?: number; confirmation?: string; pin?: string; newPin?: string; matchId?: string; registrationId?: string; registration?: RegistrationForm; stage?: unknown; scoring?: unknown; expectedScoring?: unknown };
  if (body.action === "confirmReceiptTransfer" || body.action === "undoReceiptTransfer") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer write access is required." }, { status: 401 });
    if (tournamentEditingLocked(state.status)) return Response.json({ error: "Payment edits are locked during Live and Completed." }, { status: 423 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "The tournament changed. Reload the latest registration and review again." }, { status: 409 });
    const registrationId = typeof body.registrationId === "string" ? body.registrationId : "";
    if (!state.registrations.some(entry => entry.id === registrationId)) return Response.json({ error: "Registration not found." }, { status: 404 });
    const mutation = body as unknown as ReceiptPaymentChange;
    let next: TournamentState | null;
    if (mutation.action === "confirmReceiptTransfer") {
      if (!dependencies.paymentProof) return Response.json({ error: "Screenshot storage is unavailable." }, { status: 503 });
      if (![1, 2, 3, 4].includes(mutation.slot)) return Response.json({ error: "Choose a payment screenshot." }, { status: 400 });
      const url = new URL("/api/payment-proof", request.url);
      url.search = new URLSearchParams({ registrationId, metadata: "1", slot: String(mutation.slot) }).toString();
      const proof = await dependencies.paymentProof(new Request(url, { headers: {
        "x-organizer-pin": request.headers.get("x-organizer-pin") || "",
        cookie: request.headers.get("cookie") || "",
      } }));
      if (!proof.ok) return proof;
      const { receiptGroupId, linkedRegistrationIds, photos } = await proof.json() as { receiptGroupId: string; linkedRegistrationIds: string[]; photos: PaymentPhoto[] };
      const photo = photos.find(item => item.slot === mutation.slot);
      if (!photo?.proofVersion || photo.proofVersion !== mutation.proofVersion) return Response.json({ error: "The payment screenshot changed. Reload it before confirming." }, { status: 409 });
      const result = confirmPaymentTransfer(state, { groupId: receiptGroupId, ids: linkedRegistrationIds, photo }, mutation);
      if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
      next = result.state;
    } else {
      next = undoPaymentTransfer(state, registrationId, mutation.transferId);
    }
    if (!next) return Response.json({ error: "This transfer has already changed. Reload the review." }, { status: 409 });
    const saved = await saveStateAtRevision(next, row.revision);
    return saved ? Response.json({ state: organizerState(saved.state), revision: saved.revision }) : Response.json({ error: "Another organizer saved changes. Reload and review before retrying." }, { status: 409 });
  }
  if (body.action === "changeTournamentPhase") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access required." }, { status: 401 });
    if (!isTournamentPhase(body.phase)) return Response.json({ error: "Choose a valid tournament phase." }, { status: 400 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "The tournament changed. Review the current phase and try again." }, { status: 409 });
    const issue = phaseChangeIssue(state, body.phase);
    if (issue) return Response.json({ error: issue }, { status: 409 });
    if (body.phase === state.status) return Response.json({ state: organizerState(state), revision: row.revision });
    const saved = await saveStateAtRevision({ ...state, status: body.phase }, row.revision);
    return saved ? Response.json({ state: organizerState(saved.state), revision: saved.revision }) : Response.json({ error: "The tournament changed. Review the current phase and try again." }, { status: 409 });
  }
  if (body.action === "updateLiveStageScoring") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access required." }, { status: 401 });
    const stage = MATCH_STAGES.find(item => item === body.stage);
    const { scoring, expectedScoring } = body;
    if (!stage || !validStageRule(scoring) || !validStageRule(expectedScoring)) {
      return Response.json({ error: "Choose a stage and enter valid winning and maximum scores." }, { status: 400 });
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const source = attempt === 0 ? row : await ensureRow();
      const current = attempt === 0 ? state : hydrateTournament(JSON.parse(source.payload) as TournamentState);
      if (attempt > 0 && !(await requestAuthorized(request, current))) return Response.json({ error: "Organizer access required." }, { status: 401 });
      if (current.status !== "live") return Response.json({ error: "This editor is available during Live." }, { status: 423 });
      const division = current.divisions.find(item => item.id === body.divisionId);
      if (!division) return Response.json({ error: "Division not found." }, { status: 404 });
      const format = stage === "regular" ? division.groupMatchFormat : division.championshipMatchFormat;
      const applied = scoringRule(format, division.stageScoring?.[stage]);
      const rule = scoringRule(format, scoring);
      if (comparable(applied) === comparable(rule)) return Response.json({ state: organizerState(current), revision: source.revision });
      if (comparable(applied) !== comparable(scoringRule(format, expectedScoring))) {
        return Response.json({ error: "Another organizer changed this rule. Review the current rule before saving again." }, { status: 409 });
      }
      const saved = await saveStateAtRevision({
        ...current,
        divisions: current.divisions.map(item => item === division ? { ...item, stageScoring: { ...item.stageScoring, [stage]: rule } } : item),
        matches: current.matches.map(match => match.divisionId === division.id && match.stage === stage && !matchupIsLocked(match)
          ? { ...match, scoring: rule } : match),
      }, source.revision);
      if (saved) return Response.json({ state: organizerState(saved.state), revision: saved.revision });
      // A concurrent score or assignment does not invalidate the editor's rule.
      // Retry against the latest games while rechecking the expected stage rule.
    }
    return Response.json({ error: "Games are updating quickly. Try saving the rule again." }, { status: 409 });
  }
  if (body.action === "saveProgressionGame") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access required." }, { status: 401 });
    if (state.status !== "live") return Response.json({ error: "This control is available during Live." }, { status: 423 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "The tournament changed. Review the current sources and try again." }, { status: 409 });
    const division = state.divisions.find(item => item.id === body.divisionId);
    const stage = MATCH_STAGES.find(item => item === body.stage);
    const { slotId, newId, sideA, sideB } = body as typeof body & { slotId?: unknown; newId?: unknown; sideA?: unknown; sideB?: unknown };
    if (!division || !stage || stage === "regular" || slotId !== undefined && typeof slotId !== "string" ||
      typeof newId !== "string" || !/^[a-f0-9-]{36}$/.test(newId) || typeof sideA !== "string" || typeof sideB !== "string") {
      return Response.json({ error: "Choose a division, championship stage and two entries." }, { status: 400 });
    }
    const result = createProgressionGame(state, division, { stage, slotId, newId, sideA, sideB });
    if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
    const { match } = result;
    const matches = slotId ? rawState.matches.map(game => game.id === slotId ? {
      ...game, entryAId: match.entryAId, entryBId: match.entryBId, manualGroupQualifiers: undefined, manualProgression: match.manualProgression,
    } : game) : [...rawState.matches, match];
    const saved = await saveStateAtRevision({ ...rawState, matches }, row.revision, true);
    return saved ? Response.json({ state: organizerState(hydrateTournament(saved.state)), revision: saved.revision }) :
      Response.json({ error: "The tournament changed. Review the current sources and try again." }, { status: 409 });
  }
  if (body.action === "setGroupQualifierPairings") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access required." }, { status: 401 });
    if (state.status !== "live") return Response.json({ error: "This control is available during Live." }, { status: 423 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "The tournament changed. Review the current standings and matchups before saving again." }, { status: 409 });
    const division = state.divisions.find(item => item.id === body.divisionId);
    const { pairings } = body as typeof body & { pairings?: unknown };
    if (!division || !Array.isArray(pairings) || pairings.some((item: Partial<GroupQualifierPairing> | null) =>
      !item || typeof item.matchId !== "string" || typeof item.entryAId !== "string" || typeof item.entryBId !== "string")) {
      return Response.json({ error: "Choose a division, opening games and two qualifiers for each game." }, { status: 400 });
    }
    const result = setGroupQualifierPairings(state, division, pairings);
    if (result.error || !result.state) return Response.json({ error: result.error }, { status: 409 });
    const edits = new Map((pairings as GroupQualifierPairing[]).map(pairing => [pairing.matchId, pairing]));
    const saved = await saveStateAtRevision({
      ...rawState,
      matches: rawState.matches.map(game => {
        const edit = edits.get(game.id);
        return edit ? { ...game, manualGroupQualifiers: true as const, entryAId: edit.entryAId, entryBId: edit.entryBId } : game;
      }),
    }, row.revision, true);
    return saved ? Response.json({ state: organizerState(hydrateTournament(saved.state)), revision: saved.revision }) :
      Response.json({ error: "The tournament changed. Review the current standings and matchups before saving again." }, { status: 409 });
  }
  if (body.action === "convertLiveRoundRobin") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access required." }, { status: 401 });
    if (state.status !== "live") return Response.json({ error: "This conversion is available during Live." }, { status: 423 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "The tournament changed. Download a fresh backup and try again." }, { status: 409 });
    const plan = liveRoundRobinPlan(state);
    if ("error" in plan) return Response.json({ error: plan.error }, { status: 409 });
    if (!plan.divisionIds.size) return Response.json({ state: organizerState(state), revision: row.revision });
    const { additions } = body as typeof body & { additions?: number };
    if (additions !== plan.additions.length || body.confirmation !== ROUND_ROBIN_CONFIRMATION ||
      body.backupDigest !== await sha(backupPayload(rawState, row.payload))) {
      return Response.json({ error: "Review the current draw, download its backup and confirm the conversion." }, { status: 400 });
    }
    const newGames = createLiveRoundRobinGames(state, plan.additions);
    if (!newGames) return Response.json({ error: "Could not allocate distinct game IDs or PINs. Try again." }, { status: 409 });
    const saved = await saveStateAtRevision({
      ...rawState,
      divisions: rawState.divisions.map(division => plan.divisionIds.has(division.id) ? { ...division, bracketFormat: "round_robin" } : division),
      matches: [...rawState.matches, ...newGames],
    }, row.revision, true);
    return saved ? Response.json({ state: organizerState(hydrateTournament(saved.state)), revision: saved.revision }) :
      Response.json({ error: "The tournament changed. Download a fresh backup and try again." }, { status: 409 });
  }
  if (body.action === "resetGames") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access required." }, { status: 401 });
    if (body.resetId !== undefined && (typeof body.resetId !== "string" || !/^[a-f0-9-]{36}$/.test(body.resetId))) return Response.json({ error: "Invalid reset reference." }, { status: 400 });
    if (body.resetId && body.resetId === state.lastGameResetId) return Response.json({ state: organizerState(state), revision: row.revision });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "The tournament changed. Download a new backup and review again." }, { status: 409 });
    if (body.confirmation !== RESET_GAMES_CONFIRMATION || body.backupDigest !== await sha(backupPayload(JSON.parse(row.payload), row.payload))) return Response.json({ error: "Download the current recovery backup and type RESET GAMES." }, { status: 400 });
    if (!state.matches.length) return Response.json({ error: "There are no games to reset." }, { status: 409 });
    const next = resetTournamentGames(state);
    if (!next) return Response.json({ error: "There are too few unused match PINs to safely reset every game." }, { status: 409 });
    const saved = await saveStateAtRevision({ ...next, lastGameResetId: body.resetId, status: body.reopenRegistration === true ? "registration" : next.status }, row.revision);
    return saved ? Response.json({ state: organizerState(saved.state), revision: saved.revision }) : Response.json({ error: "The tournament changed. Download a new backup and review again." }, { status: 409 });
  }
  if (body.action === "regenerateBrackets") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access required." }, { status: 401 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "Tournament changed. Reload and download a new backup before regenerating." }, { status: 409 });
    const issue = regenerationIssue(state);
    if (issue) return Response.json({ error: issue }, { status: 423 });
    if (body.confirmation !== "REGENERATE" || body.backupDigest !== await sha(backupPayload(JSON.parse(row.payload), row.payload))) return Response.json({ error: "Download the current recovery backup and confirm regeneration." }, { status: 400 });
    const rebuilt = hydrateTournament(regenerateMatches(state));
    const saved = await saveStateAtRevision({ ...rebuilt, gameDay: { ...gameDaySettings(rebuilt), bracketCourts: undefined } }, row.revision);
    return saved ? Response.json({ state: organizerState(saved.state), revision: saved.revision }) : Response.json({ error: "Tournament changed. Reload and review again." }, { status: 409 });
  }
  if (body.action === "updateProjectorSettings") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access is required." }, { status: 401 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "Tournament changed. Review your settings and save again.", state: organizerState(state), revision: row.revision }, { status: 409 });
    if (!body.projector || typeof body.projector !== "object" || Array.isArray(body.projector)) return Response.json({ error: "Projector settings are required." }, { status: 400 });
    const projector = normalizeProjectorSettings(body.projector);
    if (!projector.slides.some(slide => slide.enabled)) return Response.json({ error: "Choose at least one projector slide." }, { status: 400 });
    const saved = await saveStateAtRevision({ ...state, projector }, row.revision);
    return saved ? Response.json({ state: organizerState(saved.state), revision: saved.revision }) : Response.json({ error: "Tournament changed. Review your settings and save again." }, { status: 409 });
  }
  if (["dispatchGame", "releaseGameCourt", "holdGame", "resumeGame", "forfeitGame", "clearForfeit"].includes(body.action ?? "")) {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access is required." }, { status: 401 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "Court or game data changed. Review the latest queue and try again.", state: organizerState(state), revision: row.revision }, { status: 409 });
    const match = state.matches.find(item => item.id === body.matchId);
    const beforePlay = match?.umpireWorkflow && ["assigned", "seen"].includes(match.umpireWorkflow.phase);
    const activeForfeit = match?.umpireWorkflow?.phase === "playing" && body.action === "forfeitGame";
    if (match?.umpireWorkflow && body.action !== "clearForfeit" && !activeForfeit && !(beforePlay && ["releaseGameCourt", "holdGame", "forfeitGame"].includes(body.action ?? ""))) return Response.json({ error: "Use the umpire workflow controls for this game." }, { status: 409 });
    const umpire = body.action === "dispatchGame" && state.managedUmpires ? state.umpireDirectory?.members.find(member => member.court === body.court && !member.inactive) : undefined;
    if (body.action === "dispatchGame" && state.managedUmpires) {
      if (state.status !== "live") return Response.json({ error: "Move the tournament to Live before assigning staffed games." }, { status: 409 });
      const issue = staffingIssue(state, body.court ?? 0, await courtPresence(await database(), state));
      if (issue || !umpire) return Response.json({ error: issue || "Assign an umpire to this court." }, { status: 409 });
    }
    const actor = body.action === "clearForfeit" && match?.umpireWorkflow && state.organizerAccountsEnabled ? await accountActor(request, await database()) : null;
    const result = gameDayAction(state, body.action as GameDayAction, body.matchId ?? "", { court: body.court, reason: clean(body.reason, 160), forfeitingEntryId: body.forfeitingEntryId, actor: actor?.username });
    if (!result.state) return Response.json({ error: result.error, state: organizerState(state), revision: row.revision }, { status: 409 });
    if (umpire || beforePlay || activeForfeit) {
      result.state.matches = result.state.matches.map(item => item.id !== body.matchId ? item : {
        ...item,
        umpireHistory: (beforePlay || activeForfeit) && match?.umpireWorkflow ? [...(item.umpireHistory ?? []), { ...match.umpireWorkflow, releasedAt: new Date().toISOString() }] : item.umpireHistory,
        umpireWorkflow: umpire ? { phase: "assigned", umpireId: umpire.id, court: body.court!, version: (item.umpireHistory?.at(-1)?.version ?? 0) + 1, assignedAt: new Date().toISOString() } : undefined,
      });
    }
    const saved = await saveStateAtRevision(recordCourtCompletions(state, result.state), row.revision);
    return saved ? Response.json({ state: organizerState(saved.state), revision: saved.revision }) : Response.json({ error: "Tournament changed. Review the latest queue and try again." }, { status: 409 });
  }
  if (body.action === "courtHelp") {
    const organizer = await requestAuthorized(request, state);
    if (!organizer && !(await umpireAuthorized(request, state))) return Response.json({ error: "Staff access required." }, { status: 401 });
    const match = organizer ? state.matches.find(item => item.court === body.court && (item.id === body.matchId || isMatchUsingCourt(item))) : state.matches.find(item => item.id === body.matchId);
    if (!organizer && (!match || !body.pin || match.pin !== body.pin)) return Response.json({ error: "Valid match PIN required." }, { status: 401 });
    const court = organizer ? body.court : match?.court;
    if (!Number.isInteger(court) || !court || court < 1 || court > state.courts || typeof body.help !== "boolean") return Response.json({ error: "Assign a valid court before requesting help." }, { status: 400 });
    const help = { ...(state.courtHelp ?? {}) };
    if (Boolean(help[court]) === body.help) return Response.json({ courtHelp: help, revision: row.revision });
    if (body.help) help[court] = { id: crypto.randomUUID(), court, requestedAt: new Date().toISOString(), ...(match ? { matchId: match.id } : {}) };
    else delete help[court];
    const next = appendStaffNotification({ ...state, courtHelp: help }, { kind: body.help ? "help_requested" : "help_cleared", court, ...(match ? { matchId: match.id, matchLabel: match.label } : {}) });
    const saved = await saveStateAtRevision(next, row.revision);
    if (!saved) return Response.json({ error: "Court status changed. Please try again." }, { status: 409 });
    return Response.json({ courtHelp: help, revision: saved.revision });
  }
  if (body.action === "resetRegistrations") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access is required." }, { status: 401 });
    if (tournamentEditingLocked(state.status)) return Response.json({ error: "Return to Setup or Registration before resetting registrations." }, { status: 423 });
    if (body.confirmation !== "RESET") return Response.json({ error: "Type RESET to confirm removal." }, { status: 400 });
    if (body.divisionId !== undefined && !state.divisions.some(d => d.id === body.divisionId)) return Response.json({ error: "Division not found." }, { status: 404 });
    if (body.expectedRevision !== row.revision) return Response.json({ error: "Tournament data changed. Refresh and review the reset again." }, { status: 409 });
    const next = resetRegistrations(state, body.divisionId);
    if (changesConfirmedBillingScope(state, next)) return Response.json({ error: billingScopeError }, { status: 409 });
    const saved = await saveStateAtRevision(next, row.revision);
    return saved ? Response.json({ ok: true, revision: saved.revision }) : Response.json({ error: "Tournament data changed. Refresh and review the reset again." }, { status: 409 });
  }
  if (body.action === "viewRegistrationPin" || body.action === "replaceRegistrationPin") {
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer access is required." }, { status: 401 });
    const selected = state.registrations.find(r => r.id === body.registrationId);
    if (!selected) return Response.json({ error: "Registration not found." }, { status: 404 });
    const owner = selected.registrationPinHash ? selected : state.registrations.find(r => r.id === selected.partnerId && r.partnerId === selected.id && r.registrationPinHash) || selected;
    if (body.action === "viewRegistrationPin") return Response.json({ pin: owner.registrationPinRecovery || null, canReplace: true }, { headers: { "Cache-Control": "private, no-store" } });
    let replacement = "", replacementHash = "";
    for (let n = 0; n < 20; n++) { replacement = makeRegistrationEditPin(); replacementHash = await sha(replacement); if (!state.registrations.some(r => r.registrationPinHash === replacementHash)) break; }
    if (state.registrations.some(r => r.registrationPinHash === replacementHash)) return Response.json({ error: "Could not create a unique PIN. Try again." }, { status: 503 });
    const registrations = state.registrations.map(r => r.id === owner.id || Boolean(owner.registrationPinHash && r.registrationPinHash === owner.registrationPinHash) ? { ...r, registrationPinHash: replacementHash, registrationPinRecovery: replacement } : r);
    const saved = await saveStateAtRevision({ ...state, registrations }, row.revision);
    if (!saved) return Response.json({ error: "Registration changed. Please try again." }, { status: 409 });
    return Response.json({ pin: replacement, revision: saved.revision }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (body.action === "verifyAccess") {
    if (await requestAuthorized(request, state, body.pin ?? null, "verifyAccess")) return Response.json({ role: "organizer" });
    if (!state.managedUmpires && body.pin && state.umpirePinHash && await sha(body.pin) === state.umpirePinHash) return Response.json({ role: "umpire" });
    return Response.json({ error: "Access PIN did not match." }, { status: 401 });
  }
  if (body.action === "changeUmpirePin") {
    if (state.managedUmpires) return Response.json({ error: "Use the umpire roster to manage personal PINs." }, { status: 409 });
    if (!(await requestAuthorized(request, state))) return Response.json({ error: "Organizer PIN required." }, { status: 401 });
    const newPin = body.newPin ?? "";
    if (!/^\d{8,10}$/.test(newPin)) return Response.json({ error: "Use 8–10 digits for the umpire PIN." }, { status: 400 });
    if (await authorized(newPin, state)) return Response.json({ error: "Use a different PIN from the organizer PIN." }, { status: 400 });
    const saved = await saveStateAtRevision({ ...state, umpirePinHash: await sha(newPin) }, row.revision);
    return saved ? Response.json({ ok: true, revision: saved.revision }) : Response.json({ error: "Settings changed. Try again." }, { status: 409 });
  }
  if (body.action === "verifyOrganizer") {
    const ok = await requestAuthorized(request, state, body.pin ?? null, "verifyOrganizer");
    return Response.json({ ok }, { status: ok ? 200 : 401 });
  }
  if (body.action === "changeOrganizerPin") {
    if (state.organizerAccountsEnabled) return Response.json({error:"Use User management to change account credentials."},{status:403});
    if (!(await requestAuthorized(request, state, body.pin ?? null))) return Response.json({ error: "Current organizer PIN did not match." }, { status: 401 });
    const newPin = clean(body.newPin, 10);
    if (!/^\d{8,10}$/.test(newPin)) return Response.json({ error: "The new organizer PIN must contain 8–10 digits." }, { status: 400 });
    if (await sha(newPin) === state.umpirePinHash) return Response.json({ error: "Use a different PIN from the umpire PIN." }, { status: 400 });
    const saved = await saveStateAtRevision({ ...state, organizerPinHash: await sha(newPin), paymentProofShareKey: undefined }, row.revision);
    if (!saved) return Response.json({ error: "Tournament settings changed at the same time. Please try again." }, { status: 409 });
    return Response.json({ ok: true, revision: saved.revision });
  }
  if (body.action === "verifyMatch") {
    if (!(await umpireAuthorized(request, state))) return Response.json({ error: "Umpire page access is required." }, { status: 401 });
    const matches = state.matches.filter((item) => item.pin === body.pin && !item.validated);
    if (matches.length > 1) return Response.json({ error: "This PIN matches more than one game. Ask the organizer to regenerate the match PINs." }, { status: 409 });
    const match = matches[0];
    if (!match) return Response.json({ error: "Match PIN did not match an available game." }, { status: 401 });
    if (match.hold || match.forfeit) return Response.json({ error: match.hold ? "This game is on hold. Ask the organizer to return it to the queue." : "This game ended by forfeiture. Ask the organizer to review the result." }, { status: 409 });
    const finished = Boolean(matchWinner(match)) || match.status === "finished";
    if (finished) return Response.json({ ok: true, match: { ...match, pin: "" } });
    if (match.stage !== "regular" && !gameHasStarted(match)) {
      const readiness = matchupReadiness(state, match);
      if (!readiness.ready) return Response.json({ error: readiness.reason }, { status: 409 });
    }
    if (match.court && courtOccupant({ ...state, matches: state.matches.filter(other => other.id !== match.id) }, match.court)) return Response.json({ error: `Court ${match.court} is already in use. Ask the organizer to assign an available court.` }, { status: 409 });
    const opened = { ...match, status: "live" as const, courtInUse: true };
    const saved = await saveStateAtRevision({ ...state, matches: state.matches.map(item => item.id === match.id ? opened : item) }, row.revision);
    if (!saved) return Response.json({ error: "Tournament changed. Please open the scorecard again." }, { status: 409 });
    return Response.json({ ok: true, match: { ...opened, pin: "" }, revision: saved.revision });
  }
  if (body.action === "lookupRegistration") {
    const registration = body.pin ? await registrationForPin(state, body.pin, body.registrationId) : null;
    return Response.json({ ok: Boolean(registration), registration: registration ? editableRegistration(registration, state) : null, registrations: registration ? registrationsForHash(state, registration.registrationPinHash) : [] }, { status: registration ? 200 : 401 });
  }
  if (body.action === "registerPlayer") {
    const isOrganizer = await requestAuthorized(request, state);
    if (request.headers.has("x-organizer-pin") && !isOrganizer) return Response.json({ error: "Organizer PIN did not match." }, { status: 401 });
    if (tournamentEditingLocked(state.status) || (!isOrganizer && state.status !== "registration")) return Response.json({ error: "Player registration is not currently open." }, { status: 423 });
    const deadline = registrationDeadlineTime(state.registrationClosesAt);
    if (!isOrganizer && deadline !== null && Date.now() >= deadline) return Response.json({ error: "The registration deadline has passed. New entries are closed." }, { status: 423 });
    const form = body.registration ?? {};
    const division = state.divisions.find((item) => item.id === form.divisionId);
    if (!division || !clean(form.name)) return Response.json({ error: "A player name and division are required." }, { status: 400 });
    if (division.mode === "doubles" && !clean(form.partnerName)) return Response.json({ error: "Both player names are required." }, { status: 400 });
    const source = form.sourceRegistrationId ? state.registrations.find(r => r.id === form.sourceRegistrationId) : null;
    const sourceOwner = source && state.registrations.find(r => r.id === source.partnerId && r.partnerId === source.id);
    if (form.sourceRegistrationId && (!source || !isOrganizer && (!body.pin || ![source.registrationPinHash, sourceOwner?.registrationPinHash].filter(Boolean).includes(await sha(body.pin))))) return Response.json({ error: "The original registration PIN is required to add a second entry." }, { status: 401 });
    const sourcePartner = source && form.samePartner && division.mode !== "singles" ? state.registrations.find(r => r.id === source.partnerId && r.partnerId === source.id) : null;
    for (const person of [source, sourcePartner]) {
      if (person && state.registrations.filter(r => (r.personId || r.id) === (person.personId || person.id)).length >= 2) return Response.json({ error: "This player already has two entries." }, { status: 409 });
    }
    if (source && !["black", "tournament", "none"].includes(form.secondShirt || "")) return Response.json({ error: "Choose a second tournament shirt or no shirt." }, { status: 400 });
    if (sourcePartner && !["black", "tournament", "none"].includes(form.partnerSecondShirt || "")) return Response.json({ error: "Choose the second shirt for the partner." }, { status: 400 });
    const second = form.secondEntry;
    const secondDivision = second && state.divisions.find(d => d.id === second.divisionId);
    if (second && (source || !secondDivision || typeof second !== "object" || Array.isArray(second))) return Response.json({ error: "Choose a valid division for the second entry. Only two entries are allowed." }, { status: 400 });
    if (second?.owner !== undefined && second.owner !== "primary" && second.owner !== "partner") return Response.json({ error: "Choose which player will have the second entry." }, { status: 400 });
    if (second?.owner === "partner" && (division.mode === "singles" || !clean(form.partnerName))) return Response.json({ error: "The first entry has no second player to select." }, { status: 400 });
    if (second && !["black", "tournament", "none"].includes(second.secondShirt || "")) return Response.json({ error: "Choose the second-entry shirt." }, { status: 400 });
    if (second && secondDivision?.mode === "doubles" && !clean(second.samePartner ? form.partnerName : second.partnerName)) return Response.json({ error: "Enter a partner for the second entry." }, { status: 400 });
    if (second?.samePartner && (!clean(form.partnerName) || division.mode === "singles")) return Response.json({ error: "The first entry has no partner to reuse." }, { status: 400 });
    if (second?.samePartner && secondDivision?.mode !== "singles" && !["black", "tournament", "none"].includes(second.partnerSecondShirt || "")) return Response.json({ error: "Choose the partner’s second-entry shirt." }, { status: 400 });
    let editPin = "";
    let registrationPinHash = "";
    for (let attempt = 0; attempt < 20; attempt++) {
      editPin = makeRegistrationEditPin();
      registrationPinHash = await sha(editPin);
      if (!state.registrations.some((registration) => registration.registrationPinHash === registrationPinHash)) break;
    }
    if (state.registrations.some(registration => registration.registrationPinHash === registrationPinHash)) return Response.json({ error: "Unable to allocate a unique registration PIN. Please try again." }, { status: 503 });
    const registeredLevel = "";
    const registration = { ...makeUniqueRegistration(division.id, state.registrations.length, state.registrations), facebookProfile: clean(form.facebookProfile ?? source?.facebookProfile, 500), phone: clean(form.phone ?? source?.phone, 30), name: source?.name || clean(form.name), club: clean(form.club ?? source?.club), personId: source ? source.personId || source.id : undefined, secondShirt: source ? form.secondShirt : undefined, partnerName: "", shirtSize: clean(form.shirtSize, 8) || "M", playerLevel: registeredLevel, desiredLevel: registeredLevel, teamName: clean(form.teamName), registrationPinHash, registrationPinRecovery: editPin, selfRegistered: true };
    const newRegistrations: PlayerRegistration[] = [registration];
    const partnerName = division.mode === "singles" ? "" : clean(form.partnerName);
    if (partnerName) {
      const partnerRegisteredLevel = "";
      const partner = { ...makeUniqueRegistration(division.id, state.registrations.length + 1, [...state.registrations, ...newRegistrations]), facebookProfile: clean(form.partnerFacebookProfile ?? sourcePartner?.facebookProfile, 500), phone: clean(form.partnerPhone ?? sourcePartner?.phone, 30), name: sourcePartner?.name || partnerName, club: clean(form.partnerClub ?? sourcePartner?.club), personId: sourcePartner ? sourcePartner.personId || sourcePartner.id : undefined, secondShirt: sourcePartner ? form.partnerSecondShirt : undefined, shirtSize: clean(form.partnerShirtSize, 8) || "M", playerLevel: partnerRegisteredLevel, desiredLevel: partnerRegisteredLevel, teamName: clean(form.teamName), partnerId: registration.id, selfRegistered: true };
      registration.partnerId = partner.id;
      newRegistrations.push(partner);
    }
    const paymentGroupId = source?.paymentGroupId || source?.id || registration.id;
    newRegistrations.forEach(r => { r.paymentGroupId = paymentGroupId; });
    let existingRegistrations = state.registrations;
    if (source && !source.paymentGroupId) existingRegistrations = state.registrations.map(r => r.id === source.id || r.id === sourceOwner?.id ? { ...r, paymentGroupId } : r);
    if (second && secondDivision) {
      const firstPartner = newRegistrations.find(r => r.id === registration.partnerId);
      const secondOwner = second.owner === "partner" ? firstPartner! : registration;
      const originalPartner = second.owner === "partner" ? registration : firstPartner;
      const linked: PlayerRegistration = { ...makeUniqueRegistration(secondDivision.id, state.registrations.length + newRegistrations.length, [...state.registrations, ...newRegistrations]), facebookProfile: secondOwner.facebookProfile, phone: secondOwner.phone, name: secondOwner.name, club: secondOwner.club, personId: secondOwner.id, secondShirt: second.secondShirt, shirtSize: clean(second.shirtSize, 8) || secondOwner.shirtSize, desiredLevel: "", playerLevel: "", teamName: clean(second.teamName), registrationPinHash, registrationPinRecovery: editPin, paymentGroupId, selfRegistered: true };
      newRegistrations.push(linked);
      const secondPartnerName = secondDivision.mode === "singles" ? "" : clean(second.samePartner ? originalPartner?.name : second.partnerName);
      if (secondPartnerName) {
        const partner: PlayerRegistration = { ...makeUniqueRegistration(secondDivision.id, state.registrations.length + newRegistrations.length, [...state.registrations, ...newRegistrations]), facebookProfile: second.samePartner ? originalPartner?.facebookProfile : clean(second.partnerFacebookProfile, 500), phone: second.samePartner ? originalPartner?.phone : clean(second.partnerPhone, 30), name: secondPartnerName, club: second.samePartner ? originalPartner?.club : clean(second.partnerClub), personId: second.samePartner ? originalPartner?.id : undefined, secondShirt: second.samePartner ? second.partnerSecondShirt : undefined, shirtSize: clean(second.partnerShirtSize, 8) || originalPartner?.shirtSize || "M", desiredLevel: "", playerLevel: "", teamName: linked.teamName, partnerId: linked.id, paymentGroupId, selfRegistered: true };
        linked.partnerId = partner.id; newRegistrations.push(partner);
      }
    }
    for (const player of newRegistrations) {
      const error = !player.club?.trim() ? "Enter a club / group name." : contactError(player.facebookProfile, player.phone);
      if (error) return Response.json({ error: player.name + ": " + error }, { status: 400 });
    }
    existingRegistrations = syncPlayerContacts(existingRegistrations, newRegistrations);
    const divisionIds = new Set(newRegistrations.map(r => r.divisionId));
    const next = syncRegistrationsToEntries({ ...state, divisions: state.divisions.map(item => divisionIds.has(item.id) ? { ...item, registrationManaged: true } : item), registrations: [...existingRegistrations, ...newRegistrations] });
    if (changesConfirmedBillingScope(state, next)) return Response.json({ error: billingScopeError }, { status: 409 });
    const saved = await saveStateAtRevision(next, row.revision);
    if (!saved) return Response.json({ error: "Registration changed at the same time. Please submit once more." }, { status: 409 });
    return Response.json({ ok: true, registration: editableRegistration(registration, next), registrations: registrationsForHash(next, registrationPinHash), editPin, revision: saved.revision });
  }
  if (body.action === "updateRegistration") {
    if (state.status !== "registration") return Response.json({ error: "Registration changes are locked once the tournament is no longer in the registration phase." }, { status: 423 });
    const existing = body.pin ? await registrationForPin(state, body.pin, body.registrationId) : null;
    const form = body.registration ?? {};
    if (!existing) return Response.json({ error: "Registration PIN did not match." }, { status: 401 });
    const divisionId = clean(form.divisionId) || existing.divisionId;
    const division = state.divisions.find((item) => item.id === divisionId);
    if (!division || !clean(form.name ?? existing.name)) return Response.json({ error: "A player name and division are required." }, { status: 400 });
    if (division.mode === "doubles" && !clean(form.partnerName ?? state.registrations.find(r => r.id === existing.partnerId)?.name)) return Response.json({ error: "Both player names are required." }, { status: 400 });
    const registeredLevel = existing.desiredLevel;
    if ([form.secondShirt, form.partnerSecondShirt].some(choice => choice !== undefined && !["black", "tournament", "none"].includes(choice))) return Response.json({ error: "Choose a valid second-entry shirt option." }, { status: 400 });
    const existingPartner = state.registrations.find((candidate) => candidate.id === existing.partnerId);
    const partnerRegisteredLevel = existingPartner?.desiredLevel || "";
    const partnerName = division.mode === "singles" ? "" : clean(form.partnerName ?? existingPartner?.name);
    let updatedPartner: PlayerRegistration | null = existingPartner && partnerName ? { ...existingPartner, facebookProfile: clean(form.partnerFacebookProfile ?? existingPartner.facebookProfile, 500), phone: clean(form.partnerPhone ?? existingPartner.phone, 30), divisionId, name: partnerName, club: clean(form.partnerClub ?? existingPartner.club), secondShirt: existingPartner.secondShirt ? ((form.partnerSecondShirt ?? existingPartner.secondShirt) === "black" ? "black" as const : (form.partnerSecondShirt ?? existingPartner.secondShirt) === "none" ? "none" as const : "tournament" as const) : undefined, shirtSize: clean(form.partnerShirtSize ?? existingPartner.shirtSize, 8) || "M", desiredLevel: partnerRegisteredLevel, teamName: clean(form.teamName ?? existingPartner.teamName) } : null;
    if (!updatedPartner && partnerName) updatedPartner = { ...makeRegistration(divisionId, state.registrations.length), facebookProfile: clean(form.partnerFacebookProfile, 500), phone: clean(form.partnerPhone, 30), name: partnerName, club: clean(form.partnerClub), shirtSize: clean(form.partnerShirtSize, 8) || "M", desiredLevel: partnerRegisteredLevel, playerLevel: partnerRegisteredLevel, teamName: clean(form.teamName), partnerId: existing.id, paymentGroupId: existing.paymentGroupId, selfRegistered: true };
    const updated: PlayerRegistration = { ...existing, facebookProfile: clean(form.facebookProfile ?? existing.facebookProfile, 500), phone: clean(form.phone ?? existing.phone, 30), divisionId, name: clean(form.name ?? existing.name), club: clean(form.club ?? existing.club), secondShirt: existing.secondShirt ? ((form.secondShirt ?? existing.secondShirt) === "black" ? "black" : (form.secondShirt ?? existing.secondShirt) === "none" ? "none" : "tournament") : undefined, partnerName: "", partnerId: updatedPartner?.id ?? null, shirtSize: clean(form.shirtSize ?? existing.shirtSize, 8), desiredLevel: registeredLevel, teamName: clean(form.teamName ?? existing.teamName) };
    for (const player of [updated, ...(updatedPartner ? [updatedPartner] : [])]) {
      const error = !player.club?.trim() ? "Enter a club / group name." : contactError(player.facebookProfile, player.phone);
      if (error) return Response.json({ error: player.name + ": " + error }, { status: 400 });
    }
    if (updatedPartner) updatedPartner.partnerId = updated.id;
    let registrations = state.registrations.map((registration) => registration.id === existing.id ? updated : updatedPartner && registration.id === updatedPartner.id ? updatedPartner : registration);
    if (updatedPartner && !registrations.some((registration) => registration.id === updatedPartner!.id)) registrations = [...registrations, updatedPartner];
    if (!updatedPartner && existingPartner) registrations = registrations.filter((registration) => registration.id !== existingPartner.id);
    registrations = syncPlayerContacts(registrations, [updated, ...(updatedPartner ? [updatedPartner] : [])]);
    const next = syncRegistrationsToEntries({ ...state, divisions: state.divisions.map((item) => item.id === divisionId ? { ...item, registrationManaged: true } : item), registrations });
    if (changesConfirmedBillingScope(state, next)) return Response.json({ error: billingScopeError }, { status: 409 });
    const saved = await saveStateAtRevision(next, row.revision);
    if (!saved) return Response.json({ error: "Registration changed at the same time. Please save once more." }, { status: 409 });
    return Response.json({ ok: true, registration: editableRegistration(updated, next), registrations: registrationsForHash(next, updated.registrationPinHash), revision: saved.revision });
  }
  return Response.json({ error: "Unsupported action" }, { status: 400 });
}

async function PUT(request: Request) {
  const row = await ensureRow();
  const current = hydrateTournament(JSON.parse(row.payload) as TournamentState);
  const pin = request.headers.get("x-organizer-pin");
  if (!(await requestAuthorized(request, current, pin))) return Response.json({ error: "Organizer PIN required" }, { status: 401 });
  const body = (await request.json()) as { state?: TournamentState; expectedRevision?: number; removedRegistrationIds?: unknown };
  if (!body.state) return Response.json({ error: "State is required" }, { status: 400 });
  if (body.expectedRevision !== row.revision) return Response.json({ error: "State changed on another device", state: organizerState(current), revision: row.revision }, { status: 409 });
  const registrationClosesAt = body.state.registrationClosesAt === undefined ? current.registrationClosesAt : body.state.registrationClosesAt;
  if (registrationClosesAt !== "" && registrationDeadlineTime(registrationClosesAt) === null) return Response.json({ error: "Enter a valid Philippine date and time for the registration deadline." }, { status: 400 });
  const currentMatches = new Map(current.matches.map(match => [match.id, match]));
  // Older snapshots may have inherited their scoring rule from division defaults.
  // Capture that rule before hydrating a draft that may change those defaults.
  const matches = body.state.matches?.map(match => {
    const before = currentMatches.get(match.id);
    const savedResetCount = before?.resetUmpireHistoryCount;
    return before && matchupIsLocked(before)
      ? { ...match, resetUmpireHistoryCount: savedResetCount, scoring: match.scoring ?? before.scoring, scoringFrozen: true as const }
      : { ...match, resetUmpireHistoryCount: savedResetCount, scoringFrozen: undefined };
  });
  const proposed = hydrateTournament({ ...body.state, matches: matches ?? [], registrationClosesAt });
  const proposedIds = new Set(proposed.registrations.map(player => player.id));
  const confirmedRemovals = new Set(Array.isArray(body.removedRegistrationIds) ? body.removedRegistrationIds : []);
  if (!tournamentEditingLocked(current.status) && current.registrations.some(player => !proposedIds.has(player.id) && !confirmedRemovals.has(player.id))) {
    return Response.json({ error: "This save omitted registrations. Reload the organizer roster before editing.", state: organizerState(current), revision: row.revision }, { status: 409 });
  }
  const phaseIssue = phaseChangeIssue(current, proposed.status);
  if (phaseIssue) return Response.json({ error: phaseIssue, state: organizerState(current), revision: row.revision }, { status: 409 });
  if (proposed.managedUmpires !== current.managedUmpires || body.state.umpireDirectory !== undefined) return Response.json({ error: "Use the umpire roster to change access settings." }, { status: 409 });
  if (current.managedUmpires && proposed.courts < (current.umpireDirectory?.members.reduce((max, member) => Math.max(max, member.court ?? 0), 0) ?? 0)) return Response.json({ error: "Remove umpire assignments before reducing the court count." }, { status: 409 });
  const removedGames = current.matches.filter(match => !proposed.matches.some(next => next.id === match.id));
  if (removedGames.some(match => matchupIsLocked(match) || match.umpireHistory?.length || match.manualProgression) || removedGames.length > 0 && proposed.matches.some(match => !currentMatches.has(match.id))) return Response.json({ error: "Use the reviewed bracket regeneration workflow. Started games cannot be replaced.", state: organizerState(current), revision: row.revision }, { status: 409 });
  const tracked = trackedPaymentIds(current);
  proposed.paymentTransfers = current.paymentTransfers;
  proposed.registrations = proposed.registrations.map(r => { const previous = current.registrations.find(p => p.id === r.id); return { ...r, paid: previous && tracked.has(r.id) ? previous.paid : r.paid, registrationPinHash: previous?.registrationPinHash, registrationPinRecovery: previous?.registrationPinRecovery, paymentGroupId: previous?.paymentGroupId }; });
  if (changesConfirmedBillingScope(current, proposed)) return Response.json({ error: billingScopeError, state: organizerState(current), revision: row.revision }, { status: 409 });
  if (tournamentEditingLocked(current.status)) {
    const registrationsChanged = comparable(proposed.registrations) !== comparable(current.registrations);
    const setupChanged = comparable(setupConfiguration(proposed)) !== comparable(setupConfiguration(current));
    if (registrationsChanged || setupChanged) return Response.json({ error: "Setup and registration are read-only. Change the phase to Setup or Registration and save it before editing." }, { status: 423 });
  }
  if (publishedQualificationChanged(current, proposed)) return Response.json({ error: "A championship has already been assigned. Review its qualifying results before making this change.", state: organizerState(current), revision: row.revision }, { status: 409 });
  const reconciled = reseedChampionships(proposed);
  const reconciledMatches = new Map(reconciled.matches.map(match => [match.id, match]));
  for (const match of proposed.matches) {
    const before = currentMatches.get(match.id);
    if (before && matchupIsLocked(before) && (
      match.entryAId !== before.entryAId || match.entryBId !== before.entryBId || match.divisionId !== before.divisionId ||
      match.stage !== before.stage || match.round !== before.round || match.subBracket !== before.subBracket ||
      match.format !== before.format || comparable(match.scoring) !== comparable(before.scoring)
    )) return Response.json({ error: "The players and scoring rules are locked after a game is assigned or starts.", conflictMatchId: match.id, state: organizerState(current), revision: row.revision }, { status: 409 });
    const matchChanged = comparable({ ...match, scoringFrozen: undefined }) !== comparable(before && { ...before, scoringFrozen: undefined });
    if (comparable(match.umpireWorkflow) !== comparable(before?.umpireWorkflow) || comparable(match.umpireHistory) !== comparable(before?.umpireHistory) || match.provisionalResult !== before?.provisionalResult || match.voidedResult !== before?.voidedResult || before?.umpireWorkflow && matchChanged) return Response.json({ error: "Use the umpire workflow controls to change this game.", state: organizerState(current), revision: row.revision }, { status: 409 });
    if (current.managedUmpires && !before?.umpireWorkflow && (match.status === "live" || match.courtInUse || match.dispatchedAt) && matchChanged) return Response.json({ error: "Use Game Day Desk to assign games to a staffed court.", state: organizerState(current), revision: row.revision }, { status: 409 });
    if (comparable(match.hold) !== comparable(before?.hold) || comparable(match.forfeit) !== comparable(before?.forfeit)) return Response.json({ error: "Use the Game Day Desk hold and forfeiture controls to change this game.", conflictMatchId: match.id, state: organizerState(current), revision: row.revision }, { status: 409 });
    if (before && (before.hold && match.court !== null || before.forfeit && (match.status !== "finished" || match.court !== before.court && match.court !== null))) return Response.json({ error: "Held and forfeited games cannot be assigned a court.", conflictMatchId: match.id, state: organizerState(current), revision: row.revision }, { status: 409 });
    const calculated = reconciledMatches.get(match.id);
    const expected = before?.hold && !matchupIsLocked(before) ? calculated : before;
    const changedSides = match.entryAId !== before?.entryAId || match.entryBId !== before?.entryBId;
    if (comparable(match.manualProgression) !== comparable(before?.manualProgression) || before?.manualProgression &&
      (changedSides || match.divisionId !== before.divisionId || match.stage !== before.stage || match.round !== before.round)) {
      return Response.json({ error: "Use Game Day Desk to update a manual progression game." }, { status: 409 });
    }
    if (match.manualGroupQualifiers !== before?.manualGroupQualifiers || before?.manualGroupQualifiers && changedSides) {
      return Response.json({ error: "Use the Game Day Desk championship matchup selector to change group qualifiers." }, { status: 409 });
    }
    if (before && (before.hold || before.forfeit) && (comparable(match.sets) !== comparable(before.sets) || changedSides && (match.entryAId !== expected?.entryAId || match.entryBId !== expected?.entryBId) || Boolean(match.courtInUse) || Boolean(match.dispatchedAt) || (before.hold && match.status !== "ready"))) return Response.json({ error: "Held and forfeited games are locked for scoring. Return the game to the queue or clear the forfeiture first.", conflictMatchId: match.id, state: organizerState(current), revision: row.revision }, { status: 409 });
    if (match.court && isMatchUsingCourt(match) && (!before || !isMatchUsingCourt(before) || before.court !== match.court) && courtOccupant({ ...proposed, matches: proposed.matches.filter(m => m.id !== match.id) }, match.court)) return Response.json({ error: `Court ${match.court} is already in use or reserved. Choose an available court.`, conflictMatchId: match.id, state: organizerState(current), revision: row.revision }, { status: 409 });
  }
  const gameDay = { ...gameDaySettings(reconciled), bracketCourts: current.gameDay?.bracketCourts };
  const next = freezeAssignedScoring(recordCourtCompletions(current, { ...reconciled, gameDay, lastGameResetId: current.lastGameResetId, umpireDirectory: current.umpireDirectory, courtHelp: current.courtHelp, staffNotifications: current.staffNotifications, organizerAccountsEnabled: current.organizerAccountsEnabled, organizerAccountsActivation: current.organizerAccountsActivation, paymentProofShareKey: current.paymentProofShareKey, organizerPinHash: current.organizerPinHash, umpirePinHash: current.umpirePinHash, updatedAt: new Date().toISOString() }));
  const revision = row.revision + 1;
  const db = await database();
  const saved = await db.prepare("UPDATE tournament_state SET revision = ?, payload = ?, updated_at = ? WHERE id = ? AND revision = ?").bind(revision, JSON.stringify(next), next.updatedAt, ROW_ID, row.revision).run();
  if (saved.meta.changes !== 1) {
    const latest = await db.prepare("SELECT revision, payload FROM tournament_state WHERE id = ?").bind(ROW_ID).first<{ revision: number; payload: string }>();
    return Response.json({ error: "State changed on another device", state: organizerState(latest ? hydrateTournament(JSON.parse(latest.payload) as TournamentState) : current), revision: latest?.revision ?? row.revision }, { status: 409 });
  }
  return Response.json({ state: organizerState(next), revision });
}

async function PATCH(request: Request) {
  const row = await ensureRow();
  const current = hydrateTournament(JSON.parse(row.payload) as TournamentState);
  if (!(await umpireAuthorized(request, current))) return Response.json({ error: "Umpire page access is required." }, { status: 401 });
  const body = (await request.json()) as { action?: "completeGame"; matchId?: string; pin?: string; sets?: Array<{ a: number; b: number; complete: boolean }>; status?: "ready" | "live" | "finished"; finishSeparately?: boolean };
  const match = current.matches.find((item) => item.id === body.matchId);
  if (!match || !body.pin || match.pin !== body.pin) return Response.json({ error: "Valid match PIN required" }, { status: 401 });
  if (match.validated) return Response.json({ error: "Organizer-validated games are locked" }, { status: 409 });
  if (match.hold || match.forfeit) return Response.json({ error: match.hold ? "This game is on hold. Ask the organizer to return it to the queue." : "This game ended by forfeiture. Scores are locked.", gameLocked: true }, { status: 409 });
  if (body.action === "completeGame") {
    const completed = completeUmpireGame(match);
    if (!completed || comparable(body.sets) !== comparable(match.sets)) return Response.json({ error: "The saved result is not ready to complete. Reopen the scorecard and check the sets.", gameLocked: true }, { status: 409 });
    if (completed === match) return Response.json({ state: publicState(current, true), revision: row.revision });
    const next = recordCourtCompletions(current, { ...current, matches: current.matches.map(item => item.id === match.id ? completed : item) });
    const saved = await saveStateAtRevision(next, row.revision);
    if (!saved) return Response.json({ error: "Tournament changed at the same time. Please retry completing the game." }, { status: 409 });
    return Response.json({ state: publicState(saved.state, true), revision: saved.revision });
  }
  if (match.status === "finished") return Response.json({ error: "This game is complete. Ask the organizer to correct its result.", gameLocked: true }, { status: 409 });
  if (match.stage !== "regular" && !gameHasStarted(match)) {
    const readiness = matchupReadiness(current, match);
    if (!readiness.ready) return Response.json({ error: readiness.reason }, { status: 409 });
  }
  const rule = scoringRule(match.format, match.scoring);
  for (const [index, set] of (body.sets ?? []).entries()) {
    const high = Math.max(set.a, set.b), low = Math.min(set.a, set.b);
    const limit = rule.mode === "first_to_target" ? rule.target : Math.min(rule.cap, Math.max(rule.target, low + 2));
    if (![set.a, set.b].every(value => Number.isInteger(value) && value >= 0) || high > limit || high === low && high >= (rule.mode === "first_to_target" ? rule.target : rule.cap)) return Response.json({ error: "Score exceeds this stage's tie-break limits." }, { status: 400 });
    const previous = match.sets[index];
    if (previous && isSetWon(previous, match.stage, match.format, match.scoring) && (set.a > previous.a || set.b > previous.b)) return Response.json({ error: "This set has reached its winning score. Complete it or subtract points to correct it." }, { status: 400 });
  }
  const sets = (body.sets ?? match.sets).slice(0, match.format === "best_of_3_21" ? 3 : 1).map((set, index) => {
    const savedSet = match.sets[index];
    if (savedSet?.complete && set.complete) return savedSet;
    const sanitized = { a: Math.max(0, Math.min(matchScoreLimit(match, set, "a"), Math.floor(Number(set.a) || 0))), b: Math.max(0, Math.min(matchScoreLimit(match, set, "b"), Math.floor(Number(set.b) || 0))), complete: false };
    return { ...sanitized, complete: Boolean(set.complete) && isSetWon(sanitized, match.stage, match.format, match.scoring) };
  });
  const scored = applyUmpireSets(match, sets, body.finishSeparately === true, body.status);
  if (scored.courtInUse && match.court && courtOccupant({ ...current, matches: current.matches.filter(other => other.id !== match.id) }, match.court)) return Response.json({ error: `Court ${match.court} is already in use. Ask the organizer to reassign this game before resuming.` }, { status: 409 });
  const next = freezeAssignedScoring(recordCourtCompletions(current, { ...current, matches: current.matches.map(item => item.id === match.id ? scored : item), updatedAt: new Date().toISOString() }));
  const revision = row.revision + 1;
  const db = await database();
  const saved = await db.prepare("UPDATE tournament_state SET revision = ?, payload = ?, updated_at = ? WHERE id = ? AND revision = ?").bind(revision, JSON.stringify(next), next.updatedAt, ROW_ID, row.revision).run();
  if (saved.meta.changes !== 1) return Response.json({ error: "Tournament changed at the same time. Please retry the score update." }, { status: 409 });
  return Response.json({ state: publicState(next, true), revision });
}

return { GET, POST, PUT, PATCH, UMPIRE };
}
