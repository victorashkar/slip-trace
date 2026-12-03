// One project through every step: model, agreement check, replay, slippage
// report and rule study. Each step that cannot run says why.
import { checkAgreement, type Agreement } from './agreement.js';
import { ScheduleError } from './cpm.js';
import { buildModel, replayAll, type Mode, type PeriodState, type ProjectModel } from './replay.js';
import { isComplete, studyProject, type ProjectStudy } from './rulestudy.js';
import { slippageReport, type PeriodReport } from './slippage.js';
import type { Project } from './types.js';

export interface Analysis {
  model: ProjectModel;
  agreement: Agreement;
  states: PeriodState[];
  reports: PeriodReport[];
  /** Present when the project has two or more periods and ends complete. */
  study?: ProjectStudy;
  /** Why there is no study, if there is none. */
  noStudy?: string;
}

export type Outcome = { ok: true; analysis: Analysis } | { ok: false; reason: string };

export function analyze(project: Project, mode: Mode, thresholdDays: number): Outcome {
  let model: ProjectModel;
  try {
    model = buildModel(project, mode);
  } catch (e) {
    if (e instanceof ScheduleError) return { ok: false, reason: `network: ${e.problems[0]}${e.problems.length > 1 ? ` (+${e.problems.length - 1} more)` : ''}` };
    return { ok: false, reason: `calendar: ${(e as Error).message}` };
  }
  const agreement = checkAgreement(model);
  const states = replayAll(model);
  const reports = slippageReport(model, states);
  const analysis: Analysis = { model, agreement, states, reports };
  if (states.length === 0) analysis.noStudy = 'no tracking periods';
  else if (states.length === 1) analysis.noStudy = 'only one tracking period';
  else if (!isComplete(states[states.length - 1])) analysis.noStudy = 'last tracking period still has unfinished activities';
  else analysis.study = studyProject(model, states, thresholdDays);
  return { ok: true, analysis };
}
