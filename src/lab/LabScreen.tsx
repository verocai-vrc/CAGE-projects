// lab/LabScreen.tsx — hidden #/lab route rendering the balance report
// (DESIGN.md §10). Table/text only, no styling investment yet.

import { useState } from 'preact/hooks';
import { runAllPairings, runDecisionSweep, runSkillSweep } from './simulate';
import {
  averageEndRound,
  buildFinishRateDistribution,
  buildStaminaFadeCurves,
  buildWinRateMatrix,
  cutsPerBout,
  decisionSwing,
  sideAWinRate,
  skillSwing,
  type DecisionSwingRow,
  type FinishRateDistribution,
  type SkillSwingRow,
  type WinRateMatrixRow,
} from './report';
import { Screen } from '../ui/components/Screen';
import { TITLE_ROUTE } from '../routes';

const SIMS_PER_PAIRING = 10_000;
// Loop 9.9: the skill and decision sweeps have many more cells (5 policies x 3
// archetypes; 25 actions x 3 archetypes), so fewer bouts per cell.
const SIMS_PER_SKILL_CELL = 4000;
const SIMS_PER_DECISION_CELL = 1000;

const pct = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

export function LabScreen() {
  const [running, setRunning] = useState(false);
  const [matrix, setMatrix] = useState<WinRateMatrixRow[] | null>(null);
  const [finishes, setFinishes] = useState<FinishRateDistribution | null>(null);
  const [avgRound, setAvgRound] = useState<number | null>(null);
  const [staminaCurves, setStaminaCurves] = useState<Record<string, number[]> | null>(null);
  const [neutrality, setNeutrality] = useState<{ sideA: number; cuts: number } | null>(null);
  const [skill, setSkill] = useState<SkillSwingRow[] | null>(null);
  const [decisions, setDecisions] = useState<DecisionSwingRow[] | null>(null);

  function run() {
    setRunning(true);
    // Synchronous on purpose: /lab is a hidden dev route, not player-facing
    // — no need for a worker/async pipeline for a one-off batch report.
    // Mirrored, auto prompts: the M1 gates' batch (tests/lab.spec.ts).
    const records = runAllPairings(SIMS_PER_PAIRING, { mirror: true, policy: 'auto' });
    setMatrix(buildWinRateMatrix(records));
    setNeutrality({ sideA: sideAWinRate(records), cuts: cutsPerBout(records) });
    setFinishes(buildFinishRateDistribution(records));
    setAvgRound(averageEndRound(records));
    setStaminaCurves(buildStaminaFadeCurves());
    setRunning(false);
  }

  function runSkill() {
    setRunning(true);
    setSkill(skillSwing(runSkillSweep(SIMS_PER_SKILL_CELL)));
    setDecisions(decisionSwing(runDecisionSweep(SIMS_PER_DECISION_CELL)));
    setRunning(false);
  }

  return (
    <Screen
      register="file"
      id="lab-screen"
      eyebrow="Internal · not player-facing"
      title="Balance lab"
      wide
      // §16.3 row 16: hidden and typed, but it exits to the title like everything
      // else. A dev route with no way out is still a dead end.
      back={{ href: TITLE_ROUTE, label: 'Title' }}
    >
      <button type="button" onClick={run} disabled={running}>
        {running ? 'Running...' : `Run ${SIMS_PER_PAIRING.toLocaleString()} sims per pairing`}
      </button>
      <button type="button" onClick={runSkill} disabled={running}>
        {running ? 'Running...' : 'Run skill and decision sweeps'}
      </button>

      {neutrality && (
        <section>
          <h2>Side a (the player's chair), auto prompts, mirrored</h2>
          <p>
            Side a win rate: {pct(neutrality.sideA)} (gate 47–53%). Cuts per bout: {neutrality.cuts.toFixed(2)}{' '}
            (target 0.3–1.0).
          </p>
        </section>
      )}

      {skill && (
        <section>
          <h2>Skill swing (equal fighters; default actions, performance varied)</h2>
          <table>
            <thead>
              <tr>
                <th>Archetype</th>
                <th>Opponent boost</th>
                <th>Auto</th>
                <th>Perfect</th>
                <th>Worst</th>
                <th>Swing</th>
              </tr>
            </thead>
            <tbody>
              {skill.map((row) => (
                <tr key={`${row.archetypeA}-${row.boost}`}>
                  <td>{row.archetypeA}</td>
                  <td>+{row.boost}</td>
                  <td>{pct(row.auto)}</td>
                  <td>{pct(row.perfect)}</td>
                  <td>{pct(row.worst)}</td>
                  <td>{pct(row.swing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>Gates: perfect ≤ 75% and worst ≥ 25% at +0; perfect ≤ 40% at +15.</p>
        </section>
      )}

      {decisions && (
        <section>
          <h2>Decision swing (reported, not gated)</h2>
          <table>
            <thead>
              <tr>
                <th>Situation</th>
                <th>Side a win rate by action</th>
                <th>Swing</th>
              </tr>
            </thead>
            <tbody>
              {decisions.map((row) => (
                <tr key={row.situation}>
                  <td>{row.situation}</td>
                  <td>
                    {Object.entries(row.winRateByAction)
                      .map(([action, rate]) => `${action} ${pct(rate)}`)
                      .join(' · ')}
                  </td>
                  <td>{pct(row.swing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {finishes && (
        <section>
          <h2>Finish-rate distribution</h2>
          <table>
            <tbody>
              <tr>
                <td>KO</td>
                <td>{(finishes.koRate * 100).toFixed(1)}%</td>
              </tr>
              <tr>
                <td>TKO</td>
                <td>{(finishes.tkoRate * 100).toFixed(1)}%</td>
              </tr>
              <tr>
                <td>SUB</td>
                <td>{(finishes.subRate * 100).toFixed(1)}%</td>
              </tr>
              <tr>
                <td>Decision</td>
                <td>{(finishes.decisionRate * 100).toFixed(1)}%</td>
              </tr>
              <tr>
                <td>Draw</td>
                <td>{(finishes.drawRate * 100).toFixed(1)}%</td>
              </tr>
            </tbody>
          </table>
          <p>Average end round: {avgRound?.toFixed(2)}</p>
        </section>
      )}

      {matrix && (
        <section>
          <h2>Win-rate matrix (field average)</h2>
          <table>
            <thead>
              <tr>
                <th>Archetype</th>
                {matrix.map((row) => (
                  <th key={row.archetype}>{row.archetype}</th>
                ))}
                <th>Field avg</th>
              </tr>
            </thead>
            <tbody>
              {matrix.map((row) => (
                <tr key={row.archetype}>
                  <td>{row.archetype}</td>
                  {matrix.map((col) => (
                    <td key={col.archetype}>
                      {row.archetype === col.archetype
                        ? '—'
                        : `${((row.winRateVs[col.archetype] ?? 0) * 100).toFixed(1)}%`}
                    </td>
                  ))}
                  <td>{(row.fieldAverageWinRate * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {staminaCurves && (
        <section>
          <h2>Stamina-fade curves (final stamina after 60 ticks, by archetype cardio)</h2>
          <ul>
            {Object.entries(staminaCurves).map(([id, curve]) => (
              <li key={id}>
                {id}: {curve[curve.length - 1].toFixed(1)} stamina remaining
              </li>
            ))}
          </ul>
        </section>
      )}
    </Screen>
  );
}
