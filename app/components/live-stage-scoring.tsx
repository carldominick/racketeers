"use client";

import { useState } from "react";
import { MATCH_STAGES, scoringRule, stageLabel, type Division, type MatchStage, type TieBreakRule } from "../../lib/tournament";

type Props = {
  divisions: Division[];
  busy: boolean;
  onSave: (divisionId: string, stage: MatchStage, rule: TieBreakRule, expectedRule: TieBreakRule) => Promise<void>;
};

function RuleForm({ division, stage, busy, onSave }: Omit<Props, "divisions"> & { division: Division; stage: MatchStage }) {
  const format = stage === "regular" ? division.groupMatchFormat : division.championshipMatchFormat;
  const current = scoringRule(format, division.stageScoring?.[stage]);
  const [draft, setDraft] = useState<{ mode: TieBreakRule["mode"]; target: string; cap: string; expected: TieBreakRule }>();
  const [message, setMessage] = useState("");
  const values = draft ?? { mode: current.mode, target: String(current.target), cap: String(current.cap), expected: current };
  const changedElsewhere = Boolean(draft && (current.mode !== draft.expected.mode || current.target !== draft.expected.target || current.cap !== draft.expected.cap));
  const update = (patch: Partial<typeof values>) => {
    setMessage("");
    setDraft({ ...values, ...patch });
  };

  return <form className="stack" onSubmit={async event => {
    event.preventDefault();
    if (!draft || busy || changedElsewhere) return;
    const target = Number(draft.target);
    const rule = { mode: draft.mode, target, cap: draft.mode === "first_to_target" ? target : Number(draft.cap) };
    setMessage("");
    try {
      await onSave(division.id, stage, rule, draft.expected);
      setDraft(undefined);
      setMessage("Saved for upcoming unassigned games.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The tie-break rule could not be saved.");
    }
  }}>
    <fieldset disabled={busy} className="phase-fieldset form-grid">
      <label>Tie-break rule<select value={values.mode} onChange={event => update({ mode: event.target.value as TieBreakRule["mode"] })}>
        <option value="first_to_target">First to the winning score</option>
        <option value="capped_win_by_two">Win by two (slide, with score cap)</option>
      </select></label>
      <label>Winning score<input type="number" min={1} max={99} step={1} required value={values.target}
        onChange={event => update({ target: event.target.value })} /></label>
      {values.mode === "capped_win_by_two" && <label>Maximum score<input type="number" min={Math.max(1, Number(values.target))} max={199} step={1}
        required value={values.cap} onChange={event => update({ cap: event.target.value })} /></label>}
    </fieldset>
    {changedElsewhere && <p role="alert">Another organizer changed this rule. Load the current rule before editing again.</p>}
    <div className="action-row">
      <button type="submit" className="primary" disabled={busy || !draft || changedElsewhere}>Save tie-break rule</button>
      {draft && <button type="button" className="secondary" disabled={busy} onClick={() => {
        setDraft(undefined);
        setMessage("");
      }}>{changedElsewhere ? "Load current rule" : "Discard edit"}</button>}
    </div>
    {message && <p role="status">{message}</p>}
  </form>;
}

export function LiveStageScoring({ divisions, busy, onSave }: Props) {
  const [divisionId, setDivisionId] = useState("");
  const [stage, setStage] = useState<MatchStage>("regular");
  const division = divisions.find(item => item.id === divisionId) ?? divisions[0];
  if (!division) return null;
  return <section className="card stack" aria-label="Live tie-break rules">
    <h2>Tie-break rules for upcoming games</h2>
    <p>Save a rule by division and stage. Games already assigned or in play keep their current rule.</p>
    <fieldset disabled={busy} className="phase-fieldset form-grid">
      <label>Division<select value={division.id} onChange={event => setDivisionId(event.target.value)}>
        {divisions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>Stage<select value={stage} onChange={event => setStage(event.target.value as MatchStage)}>
        {MATCH_STAGES.map(item => <option key={item} value={item}>{stageLabel(item)}</option>)}
      </select></label>
    </fieldset>
    <RuleForm key={`${division.id}:${stage}`} division={division} stage={stage} busy={busy} onSave={onSave} />
  </section>;
}
