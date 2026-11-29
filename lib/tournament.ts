import { provisionalWorkflow, type UmpireDirectory, type UmpireWorkflow } from "./umpire-types";
import { normalizePricing } from "./registration-pricing";
import { normalizeProjectorSettings, type ProjectorSettings } from "./projector-settings";
import { normalizeTheme, type TournamentTheme } from "./theme";

export type Mode = "singles" | "doubles" | "team";
export type BracketFormat = "round_robin" | "single_elimination" | "double_round_robin" | "custom";
export type ChampionshipFormat = "semifinals_final" | "direct_medals" | "ladderized";
export type MatchFormat = "single_31" | "single_21" | "best_of_3_21";
export type MatchStage = "regular" | "round_64" | "round_32" | "round_16" | "quarterfinal" | "semifinal" | "gold" | "bronze";
export type ChampionshipStage = Exclude<MatchStage, "regular">;
type ProgressionSource = { matchId: string; outcome: "winner" | "loser" };
export type TieBreakRule = { mode: "first_to_target" | "win_by_two" | "capped_win_by_two"; target: number; cap: number };
export const MATCH_STAGES: MatchStage[] = ["regular", "round_64", "round_32", "round_16", "quarterfinal", "semifinal", "gold", "bronze"];
export type MatchStatus = "ready" | "live" | "finished";
export type TournamentPhase = "setup" | "registration" | "live" | "completed";

export type Entry = {
  id: string;
  name: string;
  teamName?: string;
  players: string[];
  registrationIds?: string[];
  playerLevels?: string[];
  desiredLevels?: string[];
  shirtSizes?: string[];
  levelOverride?: string;
  poolOverride?: number | null;
};

export type PlayerRegistration = {
  facebookProfile?: string;
  phone?: string;
  id: string;
  name: string;
  divisionId: string;
  paid: boolean;
  shirtReceived: boolean;
  shirtSize: string;
  partnerId: string | null;
  partnerName: string;
  teamName: string;
  playerLevel: string;
  desiredLevel: string;
  poolOverride?: number | null;
  registrationPinHash?: string;
  /** Server-only recoverable value; never included in normal state or player responses. */
  registrationPinRecovery?: string;
  paymentGroupId?: string;
  selfRegistered?: boolean;
  club?: string;
  personId?: string;
  secondShirt?: "black" | "tournament" | "none";
};

export const REGISTRATION_LEVELS = ["Beginner", "Intermediate", "Advanced", "Open"];

export function cleanLevelNames(values?: string[]): string[] {
  const seen = new Set<string>();
  return (Array.isArray(values) ? values : []).filter(value => typeof value === "string").map(value => value.trim().slice(0, 30)).filter(value => {
    if (!value || seen.has(value.toLowerCase())) return false;
    seen.add(value.toLowerCase()); return true;
  });
}
export function divisionLevelOptions(division?: Division): string[] {
  return cleanLevelNames([...REGISTRATION_LEVELS, ...(division?.customDesiredLevels || []), ...(division?.allowedDesiredLevels || [])]);
}
export function registrationLevels(division?: Division): string[] {
  const selected = cleanLevelNames(division?.allowedDesiredLevels);
  return selected.length ? selected : divisionLevelOptions(division);
}

export type Division = {
  eligibilityHint?: string;
  registrationPricing?: import("./registration-pricing").RegistrationPricing;
  allowedDesiredLevels?: string[];
  customDesiredLevels?: string[];
  id: string;
  name: string;
  mode: Mode;
  bracketFormat: BracketFormat;
  championshipFormat: ChampionshipFormat;
  teamCount: number;
  playerCount: number;
  pairCount: number;
  playersPerTeam: number;
  playersPerPair: number;
  stageScoring?: Partial<Record<MatchStage, TieBreakRule>>;
  groupMatchFormat: MatchFormat;
  championshipMatchFormat: MatchFormat;
  customGroupGameCount: number;
  subBracketCount: number;
  qualifiersPerSubBracket: number;
  knockoutSize: 2 | 4 | 8 | 16 | 32 | 64;
  manualChampionshipMatchups: boolean;
  registrationManaged: boolean;
  entries: Entry[];
};

export type SetScore = { a: number; b: number; complete: boolean };

export type Match = {
  id: string;
  divisionId: string;
  stage: MatchStage;
  round: number;
  label: string;
  entryAId: string | null;
  entryBId: string | null;
  sets: SetScore[];
  status: MatchStatus;
  court: number | null;
  /** Physical occupancy, separate from a planned court assignment. */
  courtInUse?: boolean;
  awaitingUmpireCompletion?: boolean;
  scheduledAt: string | null;
  validated: boolean;
  pin: string;
  umpireWorkflow?: UmpireWorkflow;
  /** Prior umpire activity when this game is requeued or replayed. */
  umpireHistory?: UmpireWorkflow[];
  resetUmpireHistoryCount?: number;
  /** Public projection of a result that has not been confirmed. */
  provisionalResult?: boolean;
  voidedResult?: boolean;
  format: MatchFormat;
  scoring?: TieBreakRule;
  /** The applied rule was captured when this match was assigned or started. */
  scoringFrozen?: true;
  /** The organizer chose these opening-round entrants from the group standings. */
  manualGroupQualifiers?: true;
  manualProgression?: { added?: true; sourceA?: ProgressionSource; sourceB?: ProgressionSource };
  subBracket?: number;
  dispatchedAt?: string;
  completedAt?: string;
  nearCapNotified?: boolean;
  hold?: { reason: string; heldAt: string; publishedMatchup?: boolean };
  /** Awarded result; sets retain played scores for correction and rest calculations. */
  /** A null winner records a double no-show. */
  forfeit?: { winnerId: string | null; reason: "no_show"; recordedAt: string; points?: number };
};

export type MedalPoints = { gold: number; silver: number; bronze: number; runnerUp: number };

export type CourtHelpRequest = { id: string; court: number; requestedAt: string; matchId?: string };
export type StaffNotification = { id: string; kind: "court_released" | "help_requested" | "help_cleared" | "near_cap"; court: number; createdAt: string; matchId?: string; matchLabel?: string; setNumber?: number; gameComplete?: boolean; available?: boolean; pointsRemaining?: number; nextMatchLabel?: string };

export type GameQueueSelection = { divisionIds?: string[]; schedule?: string };
export type GameDaySettings = { evenRotation: boolean; restMinutes: number; nearCapEnabled: boolean; nearCapPoints: number; nextBracketKey?: string; queue?: GameQueueSelection; bracketCourts?: Record<string, number> };

export type TournamentState = {
  version: number;
  status: TournamentPhase;
  tournamentName: string;
  venue?: string;
  registrationContactUrl?: string;
  /** Philippine wall time (YYYY-MM-DDTHH:mm). Empty leaves the cutoff to the phase tracker. */
  registrationClosesAt?: string;
  organizerPinHash?: string;
  organizerAccountsEnabled?: boolean;
  organizerAccountsActivation?: string;
  /** Server-only signing key for payment links after organizer account activation. */
  paymentProofShareKey?: string;
  umpirePinHash?: string;
  umpireDirectory?: UmpireDirectory;
  managedUmpires?: boolean;
  lastGameResetId?: string;
  theme: TournamentTheme;
  startDate: string;
  endDate: string;
  dayStart: string;
  dayEnd: string;
  gameDuration: number;
  courts: number;
  courtHelp?: Record<string, CourtHelpRequest>;
  staffNotifications?: StaffNotification[];
  gameDay?: GameDaySettings;
  projector?: ProjectorSettings;
  medalPoints: MedalPoints;
  divisions: Division[];
  registrations: PlayerRegistration[];
  /** Organizer-only validated receipt transfers. Writes use the revision-checked receipt action. */
  paymentTransfers?: import("./registration-payment").PaymentTransfer[];
  matches: Match[];
  updatedAt: string;
};

export type Standing = {
  entryId: string;
  name: string;
  played: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  difference: number;
};

const id = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
const pin = () => String(Math.floor(1000 + Math.random() * 9000));

export function makeEntry(index: number, mode: Mode, playersPerTeam = 4, playersPerPair = 2): Entry {
  const count = mode === "singles" ? 1 : mode === "doubles" ? 2 : playersPerTeam;
  const label = mode === "team" ? `Team ${index + 1}` : mode === "doubles" ? `Pair ${index + 1}` : `Player ${index + 1}`;
  return {
    id: id("entry"),
    name: label,
    teamName: mode === "team" ? label : undefined,
    players: Array.from({ length: count }, (_, player) =>
      mode === "team" ? `Pair ${Math.floor(player / playersPerPair) + 1} · Player ${(player % playersPerPair) + 1}` : `Player ${player + 1}`,
    ),
  };
}

export function makeDivision(name: string, mode: Mode): Division {
  const teamCount = 4;
  const playersPerTeam = mode === "team" ? 4 : mode === "doubles" ? 2 : 1;
  const playersPerPair = mode === "singles" ? 1 : 2;
  return {
    id: id("division"),
    name,
    mode,
    bracketFormat: "round_robin",
    championshipFormat: "direct_medals",
    teamCount,
    playerCount: teamCount * playersPerTeam,
    pairCount: mode === "singles" ? 0 : mode === "team" ? teamCount * Math.ceil(playersPerTeam / playersPerPair) : teamCount,
    playersPerTeam,
    playersPerPair,
    groupMatchFormat: "single_31",
    championshipMatchFormat: "best_of_3_21",
    customGroupGameCount: 4,
    subBracketCount: 1,
    qualifiersPerSubBracket: 1,
    knockoutSize: 8,
    manualChampionshipMatchups: false,
    registrationManaged: true,
    entries: [],
  };
}

export function initialTournament(): TournamentState {
  const divisions = [makeDivision("Division 1", "doubles")];
  const base: TournamentState = {
    version: 5,
    status: "setup",
    tournamentName: "Racketeers Badminton Cup",
    venue: "",
    theme: "light",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    dayStart: "09:00",
    dayEnd: "18:00",
    gameDuration: 25,
    courts: 4,
    gameDay: { evenRotation: true, restMinutes: 15, nearCapEnabled: true, nearCapPoints: 5 },
    projector: normalizeProjectorSettings(),
    medalPoints: { gold: 10, silver: 7, bronze: 5, runnerUp: 1 },
    divisions,
    registrations: [],
    matches: [],
    updatedAt: new Date().toISOString(),
  };
  return regenerateMatches(base);
}

export function displayName(entry?: Entry | null) {
  if (!entry) return "TBD";
  return entry.teamName?.trim() || entry.name || entry.players.filter(Boolean).join(" / ") || "Unnamed entry";
}

export function regenerateEntries(division: Division): Division {
  if (division.registrationManaged) return division;
  const wanted = Math.max(2, division.mode === "singles" ? division.playerCount : division.mode === "doubles" ? division.pairCount : division.teamCount);
  const entries = Array.from({ length: wanted }, (_, index) => {
    const old = division.entries[index];
    const fresh = makeEntry(index, division.mode, division.playersPerTeam, division.playersPerPair);
    if (!old) return fresh;
    const playerCount = division.mode === "singles" ? 1 : division.mode === "doubles" ? 2 : division.playersPerTeam;
    return {
      ...old,
      teamName: division.mode === "team" ? old.teamName || `Team ${index + 1}` : undefined,
      players: Array.from({ length: playerCount }, (_, player) => old.players[player] || fresh.players[player]),
    };
  });
  return { ...division, entries };
}

function blankMatch(divisionId: string, stage: MatchStage, round: number, label: string, a: string | null, b: string | null, format: MatchFormat, subBracket?: number): Match {
  return { id: id("match"), divisionId, stage, round, label, entryAId: a, entryBId: b, sets: [{ a: 0, b: 0, complete: false }], status: "ready", court: null, scheduledAt: null, validated: false, pin: pin(), format, subBracket };
}

export type RoundRobinAddition = { divisionId: string; pool: number; entryAId: string; entryBId: string };
export const ROUND_ROBIN_CONFIRMATION = "ADD MISSING GAMES";

export function liveRoundRobinPlan(state: Pick<TournamentState, "divisions" | "matches">): { divisionIds: Set<string>; additions: RoundRobinAddition[] } | { error: string } {
  const divisionIds = new Set<string>();
  const additions: RoundRobinAddition[] = [];
  for (const division of state.divisions) {
    const { id: divisionId, entries, subBracketCount } = division;
    const existing = state.matches.filter(game => game.divisionId === divisionId && game.stage === "regular");
    const entryIds = new Set(entries.map(entry => entry.id));
    const assigned = new Map<string, number>();
    const pairs = new Set<string>();
    const pairKey = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);
    for (const match of existing) {
      const { entryAId: a, entryBId: b } = match;
      const pool = match.subBracket ?? 0;
      if (!a || !b || a === b || !entryIds.has(a) || !entryIds.has(b) || pool < 0 || pool >= subBracketCount ||
        (assigned.has(a) && assigned.get(a) !== pool) || (assigned.has(b) && assigned.get(b) !== pool)) {
        return { error: `${division.name} has unresolved or inconsistent group matchups. Review its draw before converting.` };
      }
      const key = pairKey(a, b);
      if (pairs.has(key)) return { error: `${division.name} has repeat pairings. Review those games before converting.` };
      pairs.add(key);
      assigned.set(a, pool);
      assigned.set(b, pool);
    }
    if (assigned.size !== entryIds.size || !assigned.size) return { error: `${division.name} has entries without an existing group assignment.` };
    const initialCount = additions.length;
    for (let pool = 0; pool < subBracketCount; pool++) {
      const members = entries.filter(entry => assigned.get(entry.id) === pool);
      members.forEach((a, index) => {
        for (const b of members.slice(index + 1)) {
          if (!pairs.has(pairKey(a.id, b.id))) additions.push({ divisionId, pool, entryAId: a.id, entryBId: b.id });
        }
      });
    }
    if (division.bracketFormat === "round_robin" && initialCount === additions.length) continue;
    if (state.matches.some(game => game.divisionId === divisionId && game.stage !== "regular" && matchupIsLocked(game))) {
      return { error: `${division.name} already has an assigned or started championship game.` };
    }
    divisionIds.add(divisionId);
  }
  return { divisionIds, additions };
}

export function createLiveRoundRobinGames(state: TournamentState, additions: RoundRobinAddition[]) {
  let matches = [...state.matches];
  const usedIds = new Set(matches.map(match => match.id));
  for (const { divisionId, pool, entryAId, entryBId } of additions) {
    const division = state.divisions.find(item => item.id === divisionId)!;
    const match = blankMatch(divisionId, "regular", 1, `${subBracketName(pool)} · Group Game`, entryAId, entryBId, division.groupMatchFormat, pool);
    match.scoring = scoringRule(match.format, division.stageScoring?.regular);
    if (usedIds.has(match.id)) return null;
    usedIds.add(match.id);
    if (state.managedUmpires) match.pin = "";
    else if (matches.some(item => item.pin === match.pin)) {
      matches = [...matches, match];
      const updated = regenerateMatchPin({ ...state, matches }, match.id);
      if (updated.matches === matches) return null;
      matches = updated.matches;
      continue;
    }
    matches.push(match);
  }
  return matches.slice(state.matches.length);
}

export function subBracketName(index: number) {
  return `Bracket ${String.fromCharCode(65 + index)}`;
}

export function knockoutStageForSize(size: number): MatchStage {
  if (size >= 64) return "round_64";
  if (size >= 32) return "round_32";
  if (size >= 16) return "round_16";
  if (size >= 8) return "quarterfinal";
  if (size >= 4) return "semifinal";
  return "gold";
}

export function stageLabel(stage: MatchStage) {
  return ({ regular: "Group Stage", round_64: "Round of 64", round_32: "Round of 32", round_16: "Round of 16", quarterfinal: "Quarterfinals", semifinal: "Semifinals", gold: "Final", bronze: "Bronze Match" } as Record<MatchStage, string>)[stage];
}

export function makeRegistrationEditPin() {
  // Rejection sampling avoids modulo bias while retaining the existing eight-digit PIN format.
  const values = new Uint32Array(1);
  const range = 90_000_000;
  const limit = Math.floor(0x100000000 / range) * range;
  do { crypto.getRandomValues(values); } while (values[0] >= limit);
  return String(10_000_000 + values[0] % range);
}

export function regenerateMatchPin(state: TournamentState, matchId: string): TournamentState {
  const used = new Set(state.matches.map((match) => match.pin).filter(Boolean));
  let nextPin = "";
  for (let attempt = 0; attempt < 100; attempt++) {
    const candidate = String(Math.floor(1000 + Math.random() * 9000));
    if (!used.has(candidate)) { nextPin = candidate; break; }
  }
  if (!nextPin) return state;
  return { ...state, matches: state.matches.map((match) => match.id === matchId ? { ...match, pin: nextPin } : match) };
}

export function distributeEntriesToPools(division: Division) {
  const poolCount = Math.max(1, Math.min(division.subBracketCount, Math.max(1, division.entries.length)));
  const pools = Array.from({ length: poolCount }, () => [] as Entry[]);
  const unassigned: Entry[] = [];
  division.entries.forEach((entry) => {
    const chosen = entry.poolOverride;
    if (chosen != null && chosen >= 0 && chosen < poolCount) pools[chosen].push(entry);
    else unassigned.push(entry);
  });
  unassigned.forEach((entry) => {
    const smallest = pools.reduce((best, pool, index) => pool.length < pools[best].length ? index : best, 0);
    pools[smallest].push(entry);
  });
  return pools;
}

export function regenerateMatches(state: TournamentState): TournamentState {
  const matches: Match[] = [];
  for (const rawDivision of state.divisions) {
    const division = regenerateEntries(rawDivision);
    const entries = division.entries;
    const pools = distributeEntriesToPools({ ...division, entries });
    const poolCount = pools.length;
    pools.forEach((pool, poolIndex) => {
      const prefix = poolCount > 1 ? `${subBracketName(poolIndex)} · ` : "";
      if (division.bracketFormat === "single_elimination") {
        for (let i = 0; i < pool.length; i += 2) {
          matches.push(blankMatch(division.id, "regular", 1, `${prefix}Elimination Match ${Math.floor(i / 2) + 1}`, pool[i]?.id ?? null, pool[i + 1]?.id ?? null, division.groupMatchFormat, poolIndex));
        }
      } else if (division.bracketFormat === "custom") {
        const count = Math.max(1, division.customGroupGameCount);
        for (let game = 0; game < count; game++) {
          const a = pool[game % Math.max(1, pool.length)];
          const b = pool[(game + 1 + Math.floor(game / Math.max(1, pool.length))) % Math.max(1, pool.length)];
          matches.push(blankMatch(division.id, "regular", 1, `${prefix}Custom Match ${game + 1}`, a?.id ?? null, a?.id === b?.id ? null : b?.id ?? null, division.groupMatchFormat, poolIndex));
        }
      } else {
        let game = 1;
        const repeats = division.bracketFormat === "double_round_robin" ? 2 : 1;
        for (let repeat = 0; repeat < repeats; repeat++) {
          for (let a = 0; a < pool.length; a++) {
            for (let b = a + 1; b < pool.length; b++) {
              const left = repeat % 2 === 0 ? pool[a] : pool[b];
              const right = repeat % 2 === 0 ? pool[b] : pool[a];
              matches.push(blankMatch(division.id, "regular", repeat + 1, `${prefix}Group Game ${game++}`, left.id, right.id, division.groupMatchFormat, poolIndex));
            }
          }
        }
      }
    });
    if (division.championshipFormat === "ladderized") {
      let participants = division.knockoutSize;
      let round = 1;
      while (participants >= 2) {
        const stage = knockoutStageForSize(participants);
        const matchCount = participants / 2;
        for (let game = 0; game < matchCount; game++) {
          matches.push(blankMatch(division.id, stage, round, `${stageLabel(stage)} ${stage === "gold" ? "" : `Match ${game + 1}`}`.trim(), null, null, division.championshipMatchFormat));
        }
        participants /= 2;
        round++;
      }
      if (division.knockoutSize >= 4) matches.push(blankMatch(division.id, "bronze", round - 1, "Bronze Match", null, null, division.championshipMatchFormat));
    } else if (division.championshipFormat === "semifinals_final") {
      matches.push(blankMatch(division.id, "semifinal", 1, "Semifinal 1", null, null, division.championshipMatchFormat));
      matches.push(blankMatch(division.id, "semifinal", 1, "Semifinal 2", null, null, division.championshipMatchFormat));
      matches.push(blankMatch(division.id, "gold", 2, "Championship", null, null, division.championshipMatchFormat));
      matches.push(blankMatch(division.id, "bronze", 2, "Bronze Match", null, null, division.championshipMatchFormat));
    } else {
      matches.push(blankMatch(division.id, "gold", 1, "Gold & Silver Match", null, null, division.championshipMatchFormat));
      matches.push(blankMatch(division.id, "bronze", 1, "Bronze Match", null, null, division.championshipMatchFormat));
    }
  }
  const usedPins = new Set<string>();
  for (const match of matches) {
    let candidate = match.pin;
    for (let attempts = 0; usedPins.has(candidate) && attempts < 9000; attempts++) candidate = String(1000 + ((Number(candidate) - 999) % 9000));
    match.scoring = scoringRule(match.format, state.divisions.find(d => d.id === match.divisionId)?.stageScoring?.[match.stage]);
    match.pin = candidate;
    usedPins.add(candidate);
  }
  return { ...state, divisions: state.divisions.map(regenerateEntries), matches, updatedAt: new Date().toISOString() };
}

export function scoringRule(format?: MatchFormat, rule?: TieBreakRule): TieBreakRule {
  const target = Math.max(1, Math.min(99, Math.floor(Number(rule?.target) || (format === "single_31" ? 31 : 21))));
  // Older win_by_two selections also use the capped slide system.
  const mode = rule?.mode === "first_to_target" ? "first_to_target" : "capped_win_by_two";
  return { mode, target, cap: Math.max(target, Math.min(199, Math.floor(Number(rule?.cap) || (format === "single_31" ? 35 : 30)))) };
}
export function matchScoreLimit(match: Match, set: SetScore, side: "a" | "b") {
  const rule = scoringRule(match.format, match.scoring);
  if (rule.mode === "first_to_target") return rule.target;
  if (rule.mode === "capped_win_by_two") return Math.min(rule.cap, Math.max(rule.target, set[side === "a" ? "b" : "a"] + 2));
  return Math.max(rule.target, set[side === "a" ? "b" : "a"] + 2);
}
export function isSetWon(set: SetScore, stage: MatchStage, format?: MatchFormat, rule?: TieBreakRule) {
  const resolved = format ?? (stage === "regular" ? "single_31" : "best_of_3_21");
  const scoring = scoringRule(resolved, rule);
  const high = Math.max(set.a, set.b), low = Math.min(set.a, set.b);
  if (high === low) return false;
  return scoring.mode === "first_to_target" ? high >= scoring.target :
    (scoring.mode === "capped_win_by_two" && high >= scoring.cap) || (high >= scoring.target && high - low >= 2);
}

export function adjustMatchScore(match: Match, setIndex: number, side: "a" | "b", delta: number): Match {
  if (match.hold || match.forfeit || match.validated) return match;
  const setCount = match.format === "best_of_3_21" ? 3 : 1;
  if (setIndex < 0 || setIndex >= setCount || !Number.isFinite(delta)) return match;
  const sets = Array.from({ length: setCount }, (_, index) => match.sets[index] ?? { a: 0, b: 0, complete: false });
  const nextSets = sets.map((set, index) => {
    if (index !== setIndex) return set;
    if (set.complete || match.validated || delta > 0 && isSetWon(set, match.stage, match.format, match.scoring)) return set;
    const nextSet = { ...set, [side]: Math.max(0, Math.min(matchScoreLimit(match, set, side), set[side] + Math.trunc(delta))) };
    return { ...nextSet, complete: nextSet.complete && isSetWon(nextSet, match.stage, match.format, match.scoring) };
  });
  return { ...match, sets: nextSets, status: "live", courtInUse: true };
}

export function completeMatchSet(match: Match, setIndex: number): Match {
  if (match.hold || match.forfeit || match.validated) return match;
  const set = match.sets[setIndex];
  if (!set || !isSetWon(set, match.stage, match.format, match.scoring)) return match;
  return { ...match, sets: match.sets.map((item, index) => index === setIndex ? { ...item, complete: true } : item), status: "live", courtInUse: false };
}

export function uncompleteMatchSet(match: Match, setIndex: number): Match {
  if (match.validated || match.hold || match.forfeit || !match.sets[setIndex]?.complete) return match;
  return { ...match, sets: match.sets.map((set, index) => index === setIndex ? { ...set, complete: false } : set), status: "live", courtInUse: true, awaitingUmpireCompletion: undefined };
}

/** The umpire has saved a winning result but has not yet released the game. */
export function isAwaitingUmpireCompletion(match: Match): boolean {
  return match.awaitingUmpireCompletion === true && match.status === "live" && !match.validated && !match.hold && !match.forfeit && Boolean(matchWinner(match));
}

export function completeUmpireGame(match: Match): Match | null {
  if (match.validated || match.hold || match.forfeit || !matchWinner(match)) return null;
  if (match.status === "finished") return match;
  return { ...match, status: "finished", courtInUse: false, dispatchedAt: undefined, awaitingUmpireCompletion: undefined };
}

export function validateTournamentMatch(state: TournamentState, matchId: string): TournamentState {
  const selected = state.matches.find(match => match.id === matchId);
  if (!selected || selected.hold || selected.umpireWorkflow || !matchWinner({ ...selected, sets: selected.sets.map(set => ({ ...set, complete: set.complete || isSetWon(set, selected.stage, selected.format, selected.scoring) })) })) return state;
  const matches = state.matches.map((match) => match.id === matchId ? {
    ...match,
    sets: match.forfeit ? match.sets : match.sets.map((set) => ({ ...set, complete: isSetWon(set, match.stage, match.format, match.scoring) ? true : set.complete })),
    validated: true,
    status: "finished" as const,
    court: null,
    courtInUse: false,
    awaitingUmpireCompletion: undefined,
  } : match);
  return reseedChampionships({ ...state, matches });
}

export function unvalidateTournamentMatch(state: TournamentState, matchId: string): TournamentState {
  const matches = state.matches.map((match) => match.id === matchId && !match.umpireWorkflow ? { ...match, validated: false, status: match.forfeit ? "finished" as const : "live" as const, court: null, courtInUse: false } : match);
  return reseedChampionships({ ...state, matches });
}

export function matchWinner(match: Match): string | null {
  if (match.umpireWorkflow?.phase === "voided" || match.voidedResult) return null;
  if (!match.entryAId || !match.entryBId) return null;
  if (match.forfeit?.winnerId === null) return null;
  if (match.forfeit && [match.entryAId, match.entryBId].includes(match.forfeit.winnerId)) return match.forfeit.winnerId;
  const completed = match.sets.filter((set) => set.complete && isSetWon(set, match.stage, match.format, match.scoring));
  const aWins = completed.filter((set) => set.a > set.b).length;
  const bWins = completed.filter((set) => set.b > set.a).length;
  const needed = match.format === "best_of_3_21" ? 2 : 1;
  if (aWins >= needed) return match.entryAId;
  if (bWins >= needed) return match.entryBId;
  return null;
}

export function isProvisionalMatch(match: Match) {
  return match.provisionalResult === true || provisionalWorkflow(match.umpireWorkflow);
}

/** Freeze the legal winning score when recording a forfeiture; legacy results use their match rule. */
export function forfeitWinningPoints(match: Match): number {
  const stored = match.forfeit?.points;
  if (typeof stored === "number" && Number.isInteger(stored) && stored >= 1 && stored <= 199) return stored;
  const rule = scoringRule(match.format, match.scoring);
  return rule.mode === "first_to_target" ? rule.target : Math.min(rule.cap, Math.max(2, rule.target));
}

/** Official scores for displays and standings, without replacing any recorded play. */
export function matchResultSets(match: Match): SetScore[] {
  if (match.forfeit?.winnerId === null) return [{ a: 0, b: 0, complete: false }];
  if (!match.entryAId || !match.entryBId || !match.forfeit || ![match.entryAId, match.entryBId].includes(match.forfeit.winnerId)) return match.sets;
  const points = forfeitWinningPoints(match);
  return Array.from({ length: match.format === "best_of_3_21" ? 2 : 1 }, () => ({
    a: match.forfeit!.winnerId === match.entryAId ? points : 0,
    b: match.forfeit!.winnerId === match.entryBId ? points : 0,
    complete: true,
  }));
}

export function matchScoreText(match: Match): string {
  const scores = matchResultSets(match).map(set => `${set.a} – ${set.b}`).join(" / ") || "–";
  return match.forfeit ? `${match.forfeit.winnerId === null ? "Double no-show" : "Forfeit"} · ${scores}` : scores;
}

export function gameHasStarted(match: Match) {
  return match.status !== "ready" || match.validated || Boolean(match.forfeit || match.completedAt || match.courtInUse) || match.sets.some(set => set.a > 0 || set.b > 0 || set.complete);
}

export function matchupIsLocked(match: Match) {
  return gameHasStarted(match) || Boolean(match.dispatchedAt || match.umpireWorkflow || match.hold?.publishedMatchup);
}

export function freezeAssignedScoring(state: TournamentState): TournamentState {
  return { ...state, matches: state.matches.map(match => {
    const scoringFrozen = matchupIsLocked(match) ? true : undefined;
    return match.scoringFrozen === scoringFrozen ? match : { ...match, scoringFrozen };
  }) };
}

export function groupGamesSettled(matches: Match[], division: Division) {
  return matches.filter(match => match.divisionId === division.id && match.stage === "regular").every(match =>
    match.validated || match.umpireWorkflow?.phase === "voided" ||
    (division.bracketFormat === "single_elimination" && Boolean(match.entryAId) && !match.entryBId && !matchupIsLocked(match) && !match.hold));
}

function ladderRounds(matches: Match[]) {
  const bracket = matches.filter(match => match.stage !== "bronze");
  const rounds = [...new Set(bracket.map(match => match.round))].sort((a, b) => a - b);
  return rounds.map(round => bracket.filter(match => match.round === round));
}

export function dependentGameIsLocked(state: TournamentState, match: Match) {
  const division = state.divisions.find(item => item.id === match.divisionId);
  if (!division || match.stage === "regular") return false;
  if (state.matches.some(item => matchupIsLocked(item) && (item.manualProgression?.sourceA?.matchId === match.id || item.manualProgression?.sourceB?.matchId === match.id))) return true;
  if (match.manualProgression?.added || division.manualChampionshipMatchups) return false;
  const championship = automaticChampionshipGames(state, division);
  if (match.stage === "semifinal" && championship.some(item => item.stage === "bronze" && matchupIsLocked(item))) return true;
  if (division.championshipFormat !== "ladderized") {
    return match.stage === "semifinal" && championship.some(item => item.stage === "gold" && matchupIsLocked(item));
  }
  const rounds = ladderRounds(championship);
  const round = rounds.findIndex(games => games.some(item => item.id === match.id));
  if (round < 0) return false;
  const index = rounds[round].findIndex(item => item.id === match.id);
  return rounds.slice(round + 1).some((games, offset) => {
    const dependent = games[Math.floor(index / 2 ** (offset + 1))];
    return dependent && matchupIsLocked(dependent);
  });
}

// An undefined outcome is unresolved. Null is a resolved feeder with no entrant.
function ladderOutcome(rounds: Match[][], round: number, index: number): string | null | undefined {
  const match = rounds[round]?.[index];
  if (!match) return undefined;
  if (match.validated) return matchWinner(match) ?? undefined;
  if (matchupIsLocked(match) || match.hold || match.voidedResult || match.entryAId && match.entryBId) return undefined;
  if (round > 0) {
    const a = ladderOutcome(rounds, round - 1, index * 2);
    const b = ladderOutcome(rounds, round - 1, index * 2 + 1);
    if (a === undefined || b === undefined || a !== match.entryAId || b !== match.entryBId) return undefined;
  }
  return match.entryAId ?? match.entryBId;
}

function bracketSeedOrder(size: number) {
  let seeds = [1, 2];
  for (let slots = 4; slots <= size; slots *= 2) {
    seeds = seeds.flatMap(seed => [seed, slots + 1 - seed]);
  }
  return seeds;
}

function openingGames(division: Division, championship: Match[]) {
  if (division.championshipFormat === "ladderized") return ladderRounds(championship)[0] ?? [];
  if (division.championshipFormat === "direct_medals") return championship.filter(game => game.stage === "gold" || game.stage === "bronze").sort((a, b) => Number(a.stage === "bronze") - Number(b.stage === "bronze"));
  return championship.filter(game => game.stage === "semifinal");
}

function automaticChampionshipGames(state: Pick<TournamentState, "matches">, division: Division) {
  return state.matches.filter(game => game.divisionId === division.id && game.stage !== "regular" && !game.manualProgression?.added);
}

export function groupQualifierGames(state: Pick<TournamentState, "matches">, division: Division) {
  return openingGames(division, automaticChampionshipGames(state, division));
}

export function groupQualifierGameIsLocked(state: TournamentState, game: Match) {
  return Boolean(game.hold || matchupIsLocked(game) || dependentGameIsLocked(state, game));
}

export function groupQualifierChoices(state: TournamentState, division: Division) {
  const poolCount = Math.max(1, division.subBracketCount);
  const slots = Math.max(groupQualifierGames(state, division).length * 2, division.championshipFormat === "ladderized" ? division.knockoutSize : 4);
  const places = poolCount === 1 ? slots : Math.max(1, division.qualifiersPerSubBracket);
  return Array.from({ length: poolCount }, (_, pool) =>
    standingsFor(state, division.id, pool).slice(0, places).map((row, index) => ({
      entryId: row.entryId, name: row.name, pool, place: index + 1,
    })),
  ).flat();
}

function progressionRound(stage: MatchStage) {
  return MATCH_STAGES.indexOf(stage === "bronze" ? "gold" : stage);
}

function progressionOutcome(game: Match, outcome: ProgressionSource["outcome"]) {
  const winner = game.validated ? matchWinner(game) : null;
  return !winner || outcome === "winner" ? winner : winner === game.entryAId ? game.entryBId : game.entryAId;
}

type ProgressionChoice = { key: string; entryId: string; label: string; source?: ProgressionSource };

export function progressionChoices(state: TournamentState, division: Division, stage: ChampionshipStage): ProgressionChoice[] {
  if (!groupGamesSettled(state.matches, division)) return [];
  const choices: ProgressionChoice[] = groupQualifierChoices(state, division).map(choice => ({
    key: `group:${choice.entryId}`, entryId: choice.entryId, label: `${subBracketName(choice.pool)} · #${choice.place} · ${choice.name}`,
  }));
  state.matches.forEach((game, index) => {
    if (game.divisionId !== division.id || game.stage === "regular" || progressionRound(game.stage) >= progressionRound(stage)) return;
    const outcomes = stage === "bronze" && game.stage === "semifinal" ? ["winner", "loser"] as const : ["winner"] as const;
    for (const outcome of outcomes) {
      const entryId = progressionOutcome(game, outcome);
      if (!entryId) continue;
      const entry = division.entries.find(item => item.id === entryId);
      if (entry) choices.push({ key: `${outcome}:${game.id}:${entryId}`, entryId, label: `${outcome === "winner" ? "Winner" : "Loser"} of Game ${index + 1} · ${displayName(entry)}`, source: { matchId: game.id, outcome } });
    }
  });
  return choices;
}

function progressionSourcesMatch(state: TournamentState, division: Division, game: Match) {
  if (!groupGamesSettled(state.matches, division) || !game.manualProgression) return false;
  const qualifiers = new Set(groupQualifierChoices(state, division).map(choice => choice.entryId));
  const sourceMatches = (entryId: string | null, source?: ProgressionSource) => {
    if (!entryId) return false;
    if (!source) return qualifiers.has(entryId);
    const previous = state.matches.find(item => item.id === source.matchId);
    return previous?.divisionId === division.id && previous.stage !== "regular" && progressionRound(previous.stage) < progressionRound(game.stage) &&
      progressionOutcome(previous, source.outcome) === entryId;
  };
  return sourceMatches(game.entryAId, game.manualProgression.sourceA) && sourceMatches(game.entryBId, game.manualProgression.sourceB);
}

export type ProgressionGameInput = { stage: ChampionshipStage; slotId?: string; newId: string; sideA: string; sideB: string };

export function createProgressionGame(state: TournamentState, division: Division, input: ProgressionGameInput): { match: Match } | { error: string } {
  const { stage, slotId, newId, sideA, sideB } = input;
  if (!groupGamesSettled(state.matches, division)) return { error: "Validate all group-stage games in this division first." };
  const stageGames = state.matches.filter(game => game.divisionId === division.id && game.stage === stage);
  const medal = stage === "gold" || stage === "bronze";
  const slot = slotId ? stageGames.find(game => game.id === slotId) : undefined;
  if (slotId && !slot) return { error: "Choose an existing game in this division and stage." };
  if (medal && stageGames.length > (slot ? 1 : 0)) return { error: "Use the existing game for this stage. Only one official game per medal stage is allowed." };
  if (slot && groupQualifierGameIsLocked(state, slot)) return { error: "This game or a dependent game is locked." };
  const options = progressionChoices(state, division, stage);
  const a = options.find(choice => choice.key === sideA), b = options.find(choice => choice.key === sideB);
  if (!a || !b || a.entryId === b.entryId) return { error: "Choose two different entries from the current qualifiers or verified earlier results." };
  if (stageGames.some(game => game !== slot && [game.entryAId, game.entryBId].includes(a.entryId) && [game.entryAId, game.entryBId].includes(b.entryId))) {
    return { error: "This matchup already exists at this stage. Choose that game slot." };
  }
  if (stageGames.some(game => game !== slot && (game.manualProgression || matchupIsLocked(game)) &&
    [game.entryAId, game.entryBId].some(entry => entry === a.entryId || entry === b.entryId))) {
    return { error: "One of these entries already has a manual, assigned, or completed game at this stage." };
  }
  if (!slot && state.matches.some(game => game.id === newId)) return { error: "This game reference already exists. Review the queue before trying again." };
  const base = slot ?? blankMatch(division.id, stage, progressionRound(stage), stageLabel(stage), a.entryId, b.entryId, division.championshipMatchFormat);
  const match: Match = {
    ...base, id: slot?.id ?? newId, entryAId: a.entryId, entryBId: b.entryId, manualGroupQualifiers: undefined,
    manualProgression: { added: slot ? slot.manualProgression?.added : true, sourceA: a.source, sourceB: b.source },
  };
  if (!slot) {
    match.scoring = scoringRule(match.format, division.stageScoring?.[stage]);
    if (state.managedUmpires) match.pin = "";
    else if (state.matches.some(game => game.pin === match.pin)) {
      const candidate = regenerateMatchPin({ ...state, matches: [...state.matches, match] }, match.id).matches.at(-1)!;
      if (candidate === match) return { error: "Could not allocate a match PIN. Try again." };
      match.pin = candidate.pin;
    }
  }
  return { match };
}

function groupQualifierIssue(state: TournamentState, division: Division, games: Match[]) {
  const manual = games.filter(game => game.manualGroupQualifiers);
  if (!manual.length) return null;
  if (!groupGamesSettled(state.matches, division)) return "Validate all group-stage games in this division first.";
  const eligible = new Set(groupQualifierChoices(state, division).map(choice => choice.entryId));
  if (manual.some(({ entryAId, entryBId }) => !entryAId || !entryBId || !eligible.has(entryAId) || !eligible.has(entryBId))) {
    return "Choose two current group qualifiers for each edited game.";
  }
  const selected = games.flatMap(game => [game.entryAId, game.entryBId]).filter(Boolean);
  return new Set(selected).size === selected.length ? null : "A qualifier can appear in only one opening game. Review the matchups together.";
}

export type GroupQualifierPairing = { matchId: string; entryAId: string; entryBId: string };

export function setGroupQualifierPairings(state: TournamentState, division: Division, pairings: GroupQualifierPairing[]) {
  const games = groupQualifierGames(state, division);
  const edits = new Map(pairings.map(pairing => [pairing.matchId, pairing]));
  if (!edits.size || edits.size !== pairings.length) return { error: "Choose the opening games to update once each." };
  for (const id of edits.keys()) {
    const game = games.find(item => item.id === id);
    if (!game || game.manualProgression || groupQualifierGameIsLocked(state, game)) {
      return { error: "Choose an unassigned opening game with no assigned or started dependent game." };
    }
  }
  const next = { ...state, matches: state.matches.map(game => {
    const edit = edits.get(game.id);
    return edit ? { ...game, manualGroupQualifiers: true as const, entryAId: edit.entryAId, entryBId: edit.entryBId } : game;
  }) };
  const error = groupQualifierIssue(next, division, groupQualifierGames(next, division));
  return error ? { error } : { state: next };
}

function openingPositions(state: TournamentState, division: Division, games: Match[]) {
  const rank = [...new Set(championshipRanking(state, division))];
  const order = division.championshipFormat === "ladderized" ? bracketSeedOrder(games.length * 2) :
    division.championshipFormat === "direct_medals" ? games.flatMap(game => game.stage === "gold" ? [1, 2] : [3, 4]) : [1, 4, 2, 3];
  return games.map((game, index) => ({
    game,
    a: game.manualGroupQualifiers || game.manualProgression ? game.entryAId : rank[order[index * 2] - 1] ?? null,
    b: game.manualGroupQualifiers || game.manualProgression ? game.entryBId : rank[order[index * 2 + 1] - 1] ?? null,
  }));
}

export function publishedQualificationChanged(before: TournamentState, after: TournamentState) {
  return before.divisions.some(division => {
    const next = after.divisions.find(item => item.id === division.id);
    if (!next) return false;
    if (before.matches.some(game => game.divisionId === division.id && game.manualProgression && matchupIsLocked(game) &&
      progressionSourcesMatch(before, division, game) && !progressionSourcesMatch(after, next, game))) return true;
    if (!groupGamesSettled(before.matches, division)) return false;
    const championship = automaticChampionshipGames(before, division);
    if (!championship.some(matchupIsLocked)) return false;
    const games = openingGames(division, championship);
    if (groupQualifierIssue(after, next, games) && !groupQualifierIssue(before, division, games)) return true;
    if (division.manualChampionshipMatchups || next.manualChampionshipMatchups) return false;
    const original = openingPositions(before, division, games);
    const revised = openingPositions(after, next, games);
    return !groupGamesSettled(after.matches, next) || original.some(({ a, b }, index) => a !== revised[index].a || b !== revised[index].b);
  });
}

export function championshipPrerequisitesMet(state: TournamentState, match: Match, division: Division) {
  if (match.stage === "regular") return true;
  if (state.matches.some(game => game.id !== match.id && game.divisionId === division.id && game.stage === match.stage &&
    (match.manualProgression || game.manualProgression) && matchupIsLocked(game) &&
    [match.entryAId, match.entryBId].some(entry => entry && [game.entryAId, game.entryBId].includes(entry)))) return false;
  if (match.stage === "gold" || match.stage === "bronze") {
    const other = state.matches.find(game => game.divisionId === division.id && game.stage === (match.stage === "gold" ? "bronze" : "gold"));
    if ((match.manualProgression || other?.manualProgression) && other &&
      [match.entryAId, match.entryBId].some(entry => entry && [other.entryAId, other.entryBId].includes(entry))) return false;
  }
  if (match.manualProgression) return progressionSourcesMatch(state, division, match);
  const opening = groupQualifierGames(state, division);
  if (groupQualifierIssue(state, division, opening)) return false;
  if (division.manualChampionshipMatchups) return true;
  if (!groupGamesSettled(state.matches, division)) return false;
  const championship = automaticChampionshipGames(state, division);
  if (state.matches.some(game => game.divisionId === division.id && game.stage === "regular")) {
    const positions = openingPositions(state, division, opening);
    if (positions.some(({ game, a, b }) => game.entryAId !== a || game.entryBId !== b)) return false;
  }
  if (division.championshipFormat !== "ladderized") {
    return championship.every(game => game.round >= match.round || game.validated);
  }
  const rounds = ladderRounds(championship);
  const seedIds = rounds[0]?.flatMap(game => [game.entryAId, game.entryBId]).filter(Boolean) ?? [];
  if (new Set(seedIds).size !== seedIds.length) return false;
  if (match.stage === "bronze") return championship.filter(game => game.stage === "semifinal").every(game => game.validated);
  const round = rounds.findIndex(games => games.some(game => game.id === match.id));
  if (round <= 0) return round === 0;
  const index = rounds[round].findIndex(game => game.id === match.id);
  return ladderOutcome(rounds, round - 1, index * 2) === match.entryAId &&
    ladderOutcome(rounds, round - 1, index * 2 + 1) === match.entryBId;
}

export function standingsFor(state: TournamentState, divisionId: string, subBracket?: number): Standing[] {
  const division = state.divisions.find((item) => item.id === divisionId);
  if (!division) return [];
  const poolMatches = state.matches.filter((item) => item.divisionId === divisionId && item.stage === "regular" && (subBracket === undefined || (item.subBracket ?? 0) === subBracket));
  const poolEntries = subBracket === undefined ? division.entries : division.entries.filter((entry) => poolMatches.some((match) => match.entryAId === entry.id || match.entryBId === entry.id));
  const rows = new Map(poolEntries.map((entry) => [entry.id, { entryId: entry.id, name: displayName(entry), played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0, difference: 0 }]));
  for (const match of poolMatches.filter((item) => item.validated)) {
    const a = match.entryAId ? rows.get(match.entryAId) : null;
    const b = match.entryBId ? rows.get(match.entryBId) : null;
    const winner = matchWinner(match);
    if (!a || !b) continue;
    if (match.forfeit?.winnerId === null) {
      a.played++; b.played++;
      continue;
    }
    if (!winner) continue;
    const resultSets = matchResultSets(match);
    const aPoints = resultSets.reduce((sum, set) => sum + set.a, 0);
    const bPoints = resultSets.reduce((sum, set) => sum + set.b, 0);
    a.played++; b.played++;
    a.pointsFor += aPoints; a.pointsAgainst += bPoints;
    b.pointsFor += bPoints; b.pointsAgainst += aPoints;
    if (winner === a.entryId) { a.wins++; b.losses++; } else { b.wins++; a.losses++; }
  }
  return [...rows.values()].map((row) => ({ ...row, difference: row.pointsFor - row.pointsAgainst })).sort((a, b) => b.wins - a.wins || b.difference - a.difference || b.pointsFor - a.pointsFor || a.name.localeCompare(b.name));
}

export function championshipRanking(state: TournamentState, division: Division): string[] {
  const poolCount = Math.max(1, division.subBracketCount);
  if (poolCount === 1) return standingsFor(state, division.id).map((row) => row.entryId);
  const rankedPools = Array.from({ length: poolCount }, (_, index) => standingsFor(state, division.id, index));
  const rank: string[] = [];
  for (let place = 0; place < Math.max(1, division.qualifiersPerSubBracket); place++) {
    for (const pool of rankedPools) if (pool[place]) rank.push(pool[place].entryId);
  }
  return rank;
}

export function reseedChampionships(state: TournamentState): TournamentState {
  const matches = state.matches.map((match) => ({ ...match }));
  for (const division of state.divisions) {
    if (division.manualChampionshipMatchups) continue;
    const working = { ...state, matches };
    const pool = automaticChampionshipGames(working, division);
    const untouched = (match?: Match) => match && !matchupIsLocked(match) && !match.hold && !match.manualProgression;
    const opening = openingGames(division, pool);
    if (!pool.some(matchupIsLocked)) {
      for (const { game, a, b } of openingPositions(working, division, opening)) {
        game.entryAId = a;
        game.entryBId = b;
      }
    }
    if (division.championshipFormat === "ladderized") {
      const rounds = ladderRounds(pool);
      const groupComplete = groupGamesSettled(matches, division);
      rounds.forEach((current, roundIndex) => {
        if (roundIndex === 0) return;
        current.forEach((match, index) => {
          if (!untouched(match)) return;
          match.entryAId = groupComplete ? ladderOutcome(rounds, roundIndex - 1, index * 2) ?? null : null;
          match.entryBId = groupComplete ? ladderOutcome(rounds, roundIndex - 1, index * 2 + 1) ?? null : null;
        });
      });
      const semis = pool.filter((match) => match.stage === "semifinal");
      const bronze = pool.find((match) => match.stage === "bronze");
      if (bronze && untouched(bronze) && semis.length >= 2) {
        const winners = semis.map(match => match.validated ? matchWinner(match) : null);
        bronze.entryAId = winners[0] ? (semis[0].entryAId === winners[0] ? semis[0].entryBId : semis[0].entryAId) : null;
        bronze.entryBId = winners[1] ? (semis[1].entryAId === winners[1] ? semis[1].entryBId : semis[1].entryAId) : null;
      }
    } else if (division.championshipFormat !== "direct_medals") {
      const semis = pool.filter((match) => match.stage === "semifinal");
      const winners = semis.map(match => (match.forfeit || isProvisionalMatch(match)) && !match.validated ? null : matchWinner(match));
      const losers = semis.map((match, index) => winners[index] ? (match.entryAId === winners[index] ? match.entryBId : match.entryAId) : null);
      const gold = pool.find((match) => match.stage === "gold");
      const bronze = pool.find((match) => match.stage === "bronze");
      if (untouched(gold)) { gold!.entryAId = winners[0]; gold!.entryBId = winners[1]; }
      if (untouched(bronze)) { bronze!.entryAId = losers[0]; bronze!.entryBId = losers[1]; }
    }
  }
  return { ...state, matches };
}

export function makeRegistration(divisionId: string, index = 0): PlayerRegistration {
  return { id: `REG${crypto.randomUUID().replace(/-/g, "").toUpperCase()}`, name: `Player ${index + 1}`, divisionId, paid: false, shirtReceived: false, shirtSize: "M", partnerId: null, partnerName: "", teamName: "", playerLevel: "Beginner", desiredLevel: "Beginner", poolOverride: null };
}

export function makeUniqueRegistration(divisionId: string, index: number, existing: PlayerRegistration[]): PlayerRegistration {
  const used = new Set(existing.map(player => player.id));
  for (let attempt = 0; attempt < 20; attempt++) {
    const registration = makeRegistration(divisionId, index);
    if (!used.has(registration.id)) return registration;
  }
  throw new Error("Unable to allocate a unique registration ID. Please try again.");
}

export function availablePartnerRegistrations(registrations: PlayerRegistration[], player: PlayerRegistration) {
  return registrations.filter((candidate) => candidate.divisionId === player.divisionId && candidate.id !== player.id && (!candidate.partnerId || candidate.partnerId === player.id));
}

export function syncRegistrationsToEntries(state: TournamentState): TournamentState {
  const divisions = state.divisions.map((division) => {
    const players = state.registrations.filter((registration) => registration.divisionId === division.id);
    if (!players.length) return division.registrationManaged ? { ...division, playerCount: 0, pairCount: 0, entries: [] } : regenerateEntries(division);
    if (division.mode === "singles") {
      return { ...division, playerCount: players.length, entries: players.map((player) => ({ id: `entry-${player.id}`, name: player.name, players: [player.name], registrationIds: [player.id], playerLevels: [player.playerLevel], desiredLevels: [player.desiredLevel], shirtSizes: [player.shirtSize], poolOverride: player.poolOverride, levelOverride: division.entries.find((entry) => entry.registrationIds?.includes(player.id))?.levelOverride })) };
    }
    if (division.mode === "doubles") {
      const used = new Set<string>();

      const entries: Entry[] = [];
      for (const player of players) {
        if (used.has(player.id)) continue;
        const partner = players.find((candidate) => candidate.id === player.partnerId && !used.has(candidate.id));
        used.add(player.id); if (partner) used.add(partner.id);
        const pairPlayers = partner ? [player, partner] : [player];
        const names = pairPlayers.map((item) => item.name).filter(Boolean);
        const pairKey = [...names].map((name) => name.trim().toLowerCase()).sort().join("|");

        const registrationIds = pairPlayers.map((item) => item.id);
        const sortedIds = [...registrationIds].sort();
        const old = division.entries.find((entry) => entry.registrationIds?.some((registrationId) => registrationIds.includes(registrationId))) ?? division.entries.find((entry) => [...entry.players].map((name) => name.toLowerCase()).sort().join("|") === pairKey);
        entries.push({ id: `entry-${sortedIds.join("-")}`, name: names.join(" / "), players: names, registrationIds, playerLevels: pairPlayers.map((item) => item.playerLevel), desiredLevels: pairPlayers.map((item) => item.desiredLevel), shirtSizes: pairPlayers.map((item) => item.shirtSize), poolOverride: pairPlayers.find((item) => item.poolOverride != null)?.poolOverride ?? null, levelOverride: old?.levelOverride });
      }
      return { ...division, playerCount: entries.reduce((sum, entry) => sum + entry.players.length, 0), pairCount: entries.length, teamCount: entries.length, entries };
    }
    const teams = new Map<string, PlayerRegistration[]>();
    for (const player of players) {
      const team = player.teamName.trim() || "Unassigned Team";
      teams.set(team, [...(teams.get(team) ?? []), player]);
    }
    const usedIds = new Set<string>();
    const reservedIds = new Set(division.entries.map(entry => entry.id));
    const entries = [...teams.entries()].map(([teamName, members]) => {
      const old = division.entries.find(entry => entry.teamName === teamName);
      const base = `entry-${division.id}-${teamName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      let id = old && !usedIds.has(old.id) ? old.id : base;
      if (!old || usedIds.has(old.id)) {
        for (let suffix = 2; usedIds.has(id) || reservedIds.has(id); suffix++) id = `${base}-${suffix}`;
      }
      usedIds.add(id);
      return { id, name: teamName, teamName, players: members.map(member => member.name), registrationIds: members.map(member => member.id), playerLevels: members.map(member => member.playerLevel), desiredLevels: members.map(member => member.desiredLevel), shirtSizes: members.map(member => member.shirtSize), poolOverride: members.find(member => member.poolOverride != null)?.poolOverride ?? null, levelOverride: old?.levelOverride };
    });
    return { ...division, playerCount: players.length, teamCount: entries.length, pairCount: Math.ceil(players.length / Math.max(1, division.playersPerPair)), entries };
  });
  return { ...state, divisions };
}

export function registrationContactUrl(value: unknown): string {
  if (typeof value !== "string" || value.trim().length > 500) return "";
  try { const url = new URL(value.trim()); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; } catch { return ""; }
}

export function hydrateTournament(input: TournamentState): TournamentState {
  const baseRegistrations = (input.registrations ?? []).map((registration) => ({ ...registration, partnerName: registration.partnerName ?? "", playerLevel: registration.playerLevel ?? "Beginner", desiredLevel: registration.desiredLevel ?? registration.playerLevel ?? "Beginner", poolOverride: registration.poolOverride ?? null }));
  const registrations: PlayerRegistration[] = [...baseRegistrations];
  for (const division of input.divisions ?? []) {
    if ((input.version ?? 1) >= 5 || !division.registrationManaged || registrations.some((registration) => registration.divisionId === division.id) || !division.entries?.length) continue;
    for (const entry of division.entries) {
      if (!entry.registrationIds?.length) continue;
      const memberIds = entry.players.map((_, index) => entry.registrationIds?.[index] ?? `recovered-${division.id}-${entry.id}-${index}`);
      entry.players.forEach((name, index) => {
        const pairStart = Math.floor(index / Math.max(1, division.playersPerPair ?? 2)) * Math.max(1, division.playersPerPair ?? 2);
        const pairIds = memberIds.slice(pairStart, pairStart + Math.max(1, division.playersPerPair ?? 2));
        const partnerId = division.mode === "doubles" && memberIds.length === 2 ? memberIds[index === 0 ? 1 : 0] : division.mode === "team" && pairIds.length === 2 ? pairIds[index % 2 === 0 ? 1 : 0] : null;
        registrations.push({
          ...makeRegistration(division.id, registrations.length),
          id: memberIds[index],
          name,
          partnerId,
          teamName: entry.teamName ?? "",
          playerLevel: entry.playerLevels?.[index] || "Beginner",
          desiredLevel: entry.desiredLevels?.[index] || entry.playerLevels?.[index] || "Beginner",
          shirtSize: entry.shirtSizes?.[index] || "M",
          poolOverride: entry.poolOverride ?? null,
        });
      });
    }
  }
  for (const player of registrations.slice()) {
    if (!player.partnerName.trim() || player.partnerId) continue;
    const existing = registrations.find((candidate) => candidate.id !== player.id && candidate.divisionId === player.divisionId && candidate.name.trim().toLowerCase() === player.partnerName.trim().toLowerCase());
    if (existing) {
      player.partnerId = existing.id;
      if (!existing.partnerId) existing.partnerId = player.id;
    } else {
      const partner = { ...makeRegistration(player.divisionId), id: `${player.id}-partner`, name: player.partnerName.trim(), partnerId: player.id, partnerName: "", playerLevel: player.playerLevel, desiredLevel: player.desiredLevel, selfRegistered: player.selfRegistered, poolOverride: player.poolOverride };
      registrations.push(partner);
      player.partnerId = partner.id;
    }
    player.partnerName = "";
  }
  const divisions = (input.divisions ?? []).map((division) => ({
    ...division,
    eligibilityHint: typeof division.eligibilityHint === "string" ? division.eligibilityHint.trim().slice(0, 300) : undefined,
    registrationPricing: division.registrationPricing ? normalizePricing(division.registrationPricing) : undefined,
    entries: (division.entries ?? []).map((entry) => ({ ...entry, playerLevels: entry.playerLevels ?? entry.players.map(() => ""), desiredLevels: entry.desiredLevels ?? entry.players.map(() => ""), shirtSizes: entry.shirtSizes ?? entry.players.map(() => "M"), poolOverride: entry.poolOverride ?? null })),
    playerCount: division.playerCount ?? (division.mode === "singles" ? division.entries.length : division.entries.reduce((sum, entry) => sum + entry.players.length, 0)),
    pairCount: division.pairCount ?? (division.mode === "doubles" ? division.entries.length : Math.ceil(division.entries.reduce((sum, entry) => sum + entry.players.length, 0) / Math.max(1, division.playersPerPair ?? 2))),
    groupMatchFormat: division.groupMatchFormat ?? "single_31",
    championshipMatchFormat: division.championshipMatchFormat ?? "best_of_3_21",
    customGroupGameCount: division.customGroupGameCount ?? Math.max(1, division.entries.length),
    subBracketCount: division.subBracketCount ?? 1,
    qualifiersPerSubBracket: division.qualifiersPerSubBracket ?? 1,
    knockoutSize: division.knockoutSize ?? 8,
    manualChampionshipMatchups: division.manualChampionshipMatchups ?? false,
    registrationManaged: division.registrationManaged ?? registrations.some((registration) => registration.divisionId === division.id),
  }));
  const formatByDivision = new Map(divisions.map((division) => [division.id, division]));
  const usedPins = new Set<string>();
  const matches = (input.matches ?? []).map((match) => {
    let matchPin = !input.managedUmpires && /^\d{4}$/.test(match.pin ?? "") && !usedPins.has(match.pin) ? match.pin : "";
    for (let attempt = 0; !input.managedUmpires && !matchPin && attempt < 100; attempt++) {
      const candidate = String(Math.floor(1000 + Math.random() * 9000));
      if (!usedPins.has(candidate)) matchPin = candidate;
    }
    if (matchPin) usedPins.add(matchPin);
    const division = formatByDivision.get(match.divisionId);
    const format = match.format ?? (match.stage === "regular" ? division?.groupMatchFormat ?? "single_31" : division?.championshipMatchFormat ?? "best_of_3_21");
    const defaults = division?.stageScoring?.[match.stage];
    const rule = match.scoringFrozen ? match.scoring ?? defaults : defaults ?? match.scoring;
    return { ...match, scoring: scoringRule(format, rule), pin: matchPin, format };
  });
  return { ...input, registrationContactUrl: registrationContactUrl(input.registrationContactUrl), registrationClosesAt: registrationDeadlineTime(input.registrationClosesAt) === null ? "" : input.registrationClosesAt, theme: normalizeTheme(input.theme), gameDay: gameDaySettings(input), projector: normalizeProjectorSettings(input.projector), venue: typeof input.venue === "string" ? input.venue.trim().slice(0, 200) : "", version: Math.max(5, input.version ?? 1), status: input.status ?? "setup", divisions, registrations, matches };
}

/** Operational settings remain editable while structural tournament setup is locked. */
export function gameDaySettings(state: Pick<TournamentState, "gameDay">): GameDaySettings {
  const bounded = (value: unknown, fallback: number, max: number) => typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.trunc(value))) : fallback;
  const settings = state.gameDay;
  const divisionIds = Array.isArray(settings?.queue?.divisionIds)
    ? [...new Set(settings.queue.divisionIds.filter(id => typeof id === "string" && id.length > 0))]
    : undefined;
  const date = settings?.queue?.schedule;
  const schedule = date === "unscheduled" || typeof date === "string" && registrationDeadlineTime(`${date}T00:00`) !== null ? date : undefined;
  const bracketCourts = Object.entries(settings?.bracketCourts ?? {}).filter(([, court]) => Number.isInteger(court) && court > 0);
  return {
    evenRotation: settings?.evenRotation !== false,
    restMinutes: bounded(settings?.restMinutes, 15, 120),
    nearCapEnabled: settings?.nearCapEnabled !== false,
    nearCapPoints: Math.max(1, bounded(settings?.nearCapPoints, 5, 99)),
    nextBracketKey: typeof settings?.nextBracketKey === "string" ? settings.nextBracketKey : undefined,
    ...(divisionIds !== undefined || schedule ? { queue: { divisionIds, schedule } } : {}),
    ...(bracketCourts.length ? { bracketCourts: Object.fromEntries(bracketCourts) } : {}),
  };
}

export function addDivision(state: TournamentState, name = `Division ${state.divisions.length + 1}`): TournamentState {
  return { ...state, divisions: [...state.divisions, makeDivision(name, "doubles")] };
}

export function moveDivision(state: TournamentState, divisionId: string, direction: -1 | 1): TournamentState {
  const index = state.divisions.findIndex(division => division.id === divisionId);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= state.divisions.length || tournamentEditingLocked(state.status)) return state;
  const divisions = [...state.divisions];
  [divisions[index], divisions[nextIndex]] = [divisions[nextIndex], divisions[index]];
  return { ...state, divisions };
}

export function duplicateDivision(state: TournamentState, divisionId: string): TournamentState {
  const source = state.divisions.find((division) => division.id === divisionId);
  if (!source) return state;
  const fresh = makeDivision(`${source.name} Copy`, source.mode);
  const duplicate = regenerateEntries({ ...source, id: fresh.id, name: fresh.name, entries: [], registrationManaged: true });
  return { ...state, divisions: [...state.divisions, duplicate] };
}

export function removeDivision(state: TournamentState, divisionId: string): TournamentState {
  if (state.divisions.length <= 1) return state;
  return {
    ...state,
    divisions: state.divisions.filter((division) => division.id !== divisionId),
    registrations: state.registrations.filter((registration) => registration.divisionId !== divisionId),
    matches: state.matches.filter((match) => match.divisionId !== divisionId),
  };
}

export function assignSchedule(state: TournamentState): TournamentState {
  const start = Date.parse(`${state.startDate}T${state.dayStart}:00+08:00`);
  const dailyEnd = Date.parse(`${state.startDate}T${state.dayEnd}:00+08:00`);
  const lastStart = Date.parse(`${state.endDate}T${state.dayStart}:00+08:00`);
  const duration = Math.max(5, state.gameDuration) * 60_000;
  const slotsPerDay = Math.floor((dailyEnd - start) / duration);
  const day = 24 * 60 * 60_000;
  const courts = Math.max(1, state.courts);
  const reservations = state.matches.filter(match => (matchupIsLocked(match) || match.hold) && match.court && match.scheduledAt);
  let position = 0;
  const matches = state.matches.map(match => {
    if (matchupIsLocked(match) || match.hold) return match;
    while (slotsPerDay > 0) {
      const slot = Math.floor(position / courts);
      const dayStart = start + Math.floor(slot / slotsPerDay) * day;
      if (dayStart > lastStart || !Number.isFinite(dayStart) || !Number.isFinite(lastStart)) break;
      const time = dayStart + (slot % slotsPerDay) * duration;
      const court = position % courts + 1;
      position++;
      if (!reservations.some(item => item.court === court && Math.abs(Date.parse(item.scheduledAt!) - time) < duration)) {
        return { ...match, court, scheduledAt: new Date(time).toISOString() };
      }
    }
    return { ...match, court: null, scheduledAt: null };
  });
  return { ...state, matches };
}

export function medalResults(state: TournamentState, divisionId: string) {
  const division = state.divisions.find((item) => item.id === divisionId);
  const entries = new Map(division?.entries.map((entry) => [entry.id, displayName(entry)]) ?? []);
  const goldMatch = state.matches.find((match) => match.divisionId === divisionId && match.stage === "gold" && match.validated);
  const bronzeMatch = state.matches.find((match) => match.divisionId === divisionId && match.stage === "bronze" && match.validated);
  const goldId = goldMatch ? matchWinner(goldMatch) : null;
  const silverId = goldMatch && goldId ? (goldMatch.entryAId === goldId ? goldMatch.entryBId : goldMatch.entryAId) : null;
  const bronzeId = bronzeMatch ? matchWinner(bronzeMatch) : null;
  const runnerUpId = bronzeMatch && bronzeId ? (bronzeMatch.entryAId === bronzeId ? bronzeMatch.entryBId : bronzeMatch.entryAId) : null;
  return [
    { medal: "Gold", entryId: goldId, name: goldId ? entries.get(goldId) : "TBD", points: state.medalPoints.gold },
    { medal: "Silver", entryId: silverId, name: silverId ? entries.get(silverId) : "TBD", points: state.medalPoints.silver },
    { medal: "Bronze", entryId: bronzeId, name: bronzeId ? entries.get(bronzeId) : "TBD", points: state.medalPoints.bronze },
    { medal: "Runner-Up", entryId: runnerUpId, name: runnerUpId ? entries.get(runnerUpId) : "TBD", points: state.medalPoints.runnerUp },
  ];
}

export function isMatchUsingCourt(match: Match): boolean {
  if (!match.court || match.hold || match.forfeit || match.validated || match.status === "finished") return false;
  if (isProvisionalMatch(match)) return match.courtInUse === true;
  if (matchWinner(match)) return isAwaitingUmpireCompletion(match) && match.courtInUse === true;
  if (typeof match.courtInUse === "boolean") return match.courtInUse;
  return match.status === "live" && (!match.sets.some(set => set.complete) || match.sets.some(set => !set.complete && (set.a > 0 || set.b > 0)));
}

/** Compute occupancy from server-validated score changes, never a client flag. */
export function courtInUseAfterScore(match: Match, sets: SetScore[]): boolean {
  if (sets.some((set, index) => set.complete && !match.sets[index]?.complete)) return false;
  if (sets.some((set, index) => !set.complete && (set.a !== (match.sets[index]?.a ?? 0) || set.b !== (match.sets[index]?.b ?? 0) || match.sets[index]?.complete))) return true;
  return isMatchUsingCourt(match);
}

export function applyUmpireSets(match: Match, sets: SetScore[], finishSeparately: boolean, status?: MatchStatus): Match {
  // Old scorecards keep their automatic release behavior until refreshed.
  const awaiting = Boolean(matchWinner({ ...match, sets })) && (isAwaitingUmpireCompletion(match) || finishSeparately && !matchWinner(match));
  return { ...match, sets, status: awaiting || status !== "ready" ? "live" : "ready", courtInUse: awaiting ? Boolean(match.court) : courtInUseAfterScore(match, sets), awaitingUmpireCompletion: awaiting || undefined };
}

export function isCourtAvailable(state: TournamentState, court: number, matchId: string) {
  const target = state.matches.find((match) => match.id === matchId);
  return !state.matches.some((match) => {
    if (match.id === matchId || match.court !== court || match.status === "finished" || match.courtInUse === false) return false;
    if (!match.scheduledAt || !target?.scheduledAt) return true;
    const gap = Math.abs(new Date(match.scheduledAt).getTime() - new Date(target.scheduledAt).getTime());
    return gap < Math.max(5, state.gameDuration) * 60_000;
  });
}

/** Clear a registration scope without regenerating placeholder entries or changing other divisions. */
export function resetRegistrations(state: TournamentState, divisionId?: string): TournamentState {
  const affected = new Set(state.divisions.filter(d => !divisionId || d.id === divisionId).map(d => d.id));
  const removed = new Set(state.registrations.filter(r => affected.has(r.divisionId)).map(r => r.id));
  return {
    ...state,
    registrations: state.registrations.filter(r => !removed.has(r.id)).map(r => removed.has(r.partnerId || "") ? { ...r, partnerId: null, partnerName: "" } : r),
    divisions: state.divisions.map(d => affected.has(d.id) ? { ...d, registrationManaged: true, entries: [], playerCount: 0, pairCount: 0, teamCount: 0 } : d),
    matches: state.matches.filter(m => !affected.has(m.divisionId)),
  };
}

/** Validate contact details without assuming a specific country phone format. */
export function contactError(facebookProfile?: string, phone?: string): string | null {
  try {
    const url = new URL(facebookProfile || "");
    if (url.protocol !== "https:" || !["facebook.com", "www.facebook.com", "m.facebook.com", "mbasic.facebook.com"].includes(url.hostname) || url.pathname === "/" || url.username || url.password) return "Enter a Facebook profile link starting with https://www.facebook.com/.";
  } catch { return "Enter a valid Facebook profile link, including https://."; }
  const number = (phone || "").trim();
  if (!/^[+\d\s().-]+$/.test(number) || number.replace(/\D/g, "").length < 7 || number.replace(/\D/g, "").length > 15) return "Enter a valid phone/mobile number with 7–15 digits.";
  return null;
}

export function syncPlayerContacts(registrations: PlayerRegistration[], updates: PlayerRegistration[]): PlayerRegistration[] {
  return registrations.map(player => {
    const updated = updates.find(item => (item.personId || item.id) === (player.personId || player.id));
    return updated ? { ...player, facebookProfile: updated.facebookProfile, phone: updated.phone } : player;
  });
}

export function tournamentEditingLocked(status: TournamentPhase): boolean {
  return status === "live" || status === "completed";
}

export function tournamentStartTime(state: Pick<TournamentState, "startDate" | "dayStart">): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(state.startDate) || !/^\d{2}:\d{2}$/.test(state.dayStart)) return NaN;
  return Date.parse(state.startDate + "T" + state.dayStart + ":00+08:00");
}

export function registrationDeadlineTime(value: unknown): number | null {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const wallTime = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wallTime) || new Date(wallTime).toISOString().slice(0, 16) !== value) return null;
  return Date.parse(`${value}:00+08:00`);
}

/** Fields edited in Setup, excluding roster overrides used in the Players tab. */
export function setupConfiguration(state: TournamentState) {
  return {
    tournamentName: state.tournamentName, venue: state.venue || "", registrationContactUrl: registrationContactUrl(state.registrationContactUrl), registrationClosesAt: state.registrationClosesAt || "", startDate: state.startDate, endDate: state.endDate,
    dayStart: state.dayStart, dayEnd: state.dayEnd, gameDuration: state.gameDuration, courts: state.courts,
    divisions: state.divisions.map(({ entries, ...configuration }) => { void entries; return configuration; }),
  };
}
