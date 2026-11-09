// The shapes later stages fill in, reserved now so that what goes into the evidence and comes out
// of it stays the same (A§2.2): what a judge is given and answers, the gate, a case's result, and
// the tasks an executor runs. Types alone: in this version nothing judges and nothing runs a task,
// and a Scene is written for a failed tier 0 matcher alone.
import type { Exchange } from './net.ts'

/** One exchange as tunnel records it, redacted: a line of net.jsonl */
export type { Exchange }

/**
 * Everything a verdict is made from (B§4.7.3). It needs no device, so a Scene kept in the evidence
 * can be judged again: offline by turtle triage, and by the golden set after a change of model or
 * prompt. A failed tier 0 matcher writes one as scene.json in its step's directory (A§6.9): its
 * locator and the step's md expectation are the question, and the tree it read last is the tree
 * (A§5.2).
 */
export interface Scene {
  case: { id: string; title: string }
  step: {
    n: number
    /** The md sentence */
    title: string
    /** What the step did before the question, as action.log has it */
    actions: string[]
  }
  /** The step's md expectation, or the question expect.ai() was given */
  question: string
  /** The screen as toText() writes it, a node a line: tree.after.txt */
  tree: string
  /** The screen as the step started: tree.before.txt */
  treeBefore?: string
  /** The exchanges since the step started: net.jsonl. None without tunnel */
  net?: Exchange[]
  /** The logcat slice: logs.txt */
  logs?: string
  /** Taken only for a rung of the ladder that looks at screenshots. Each is a png in the step's
   *  directory, by its path from there, as screenshot.png: a Scene is the JSON of scene.json, and
   *  the judge reads the image when it needs it */
  shots?: { name: 'after' | 'before'; path: string }[]
}

/** A judge's answer on a Scene (A§6.4) */
export interface Verdict {
  /** The rung of the ladder that gave it: 1 and up, tier 0 being the matchers */
  tier: number
  verdict: 'holds' | 'fails' | 'inconclusive'
  /** From 0 to 1 */
  confidence: number
  /** 400 characters at most */
  reason: string
  /** What it rests on in the Scene: '#n41' a line of the tree, 'net:88' an exchange, 'shot:after'
   *  a screenshot. A verdict that cites what the Scene does not have is inconclusive */
  evidence: string[]
  suggestion?: { locator?: string; note?: string }
}

/** judge.mode in turtle.config.ts (A§4.5): who judges. file: the coding agent driving the session
 *  reads scene.json and writes verdict.json; command: a headless one prints a Verdict for the
 *  Scene; api: turtle calls the models of its ladder. All three answer with a Verdict, under the
 *  same gate */
export type JudgeMode = 'file' | 'command' | 'api'

/** Whether a verdict can change a case's result (A§5.2). strict: never, so the result is the one
 *  without a judge, and a verdict is a note; advisory: a failure a verdict says holds leaves the
 *  case passed-by-ai; trust: passed. This version is strict alone */
export type Gate = 'strict' | 'advisory' | 'trust'

/** A case's result in run.json (A§3). passed-by-ai is a pass that rests on a verdict; skipped, a
 *  case that did not run, as those after the first failure under --stop-at-failure */
export type CaseResult = 'passed' | 'passed-by-ai' | 'failed' | 'skipped'

/** What an executor may spend on a task: the harness holds it to these (A§4.10) */
export interface Budget {
  /** act calls */
  actions: number
  modelCalls: number
  timeoutMs: number
}

/** How a task ends: done with its output, or stopped by the harness without one, its budget spent
 *  or its loop guard tripped by the same action or observation over again. A stopped task is
 *  inconclusive (A§7.4) */
export type Ending<Output> = { ended: 'done'; output: Output } | { ended: 'budget' | 'loop' }

/** A§5.7's classes. undecided: what neither the rules nor a verdict could tell */
export type Category = 'app' | 'test' | 'environment' | 'undecided'

/** turtle triage --ai (A§5.7): a failure the rules and the verdicts left undecided. The executor
 *  reads its evidence, and may look at the screen again in a session */
export interface TriageTask {
  task: 'triage'
  input: {
    /** The run's evidence bundle (A§6.9) */
    runDir: string
    case: string
    project: string
  }
  budget: Budget
}

export interface TriageOutput {
  category: Category
  /** Paths in the evidence bundle */
  evidence: string[]
  /** A fix to the case or to the interrupt registry, left to people: triage changes no test */
  patch?: string
  /** turtle run --case <id> --to-step <n> --stop-at-failure */
  reproduce: string
}

/** turtle triage --heal (A§5.7), under advisory alone: the executor takes the failed step over and
 *  walks it through with act, then the steps after it run as the case has them. That tells a
 *  locator that broke from a feature that did */
export interface HealTask {
  task: 'heal'
  input: {
    /** The run's evidence bundle (A§6.9) */
    runDir: string
    case: string
    project: string
    /** The step that failed */
    step: number
  }
  budget: Budget
}

export interface HealOutput {
  /** locator: act walked the step through and the steps after it passed; feature: either did not */
  broken: 'locator' | 'feature'
  /** A fix to the case, left to people: heal changes no test */
  patch?: string
  /** The actions that walked the step through, for the replay cache */
  replay?: string[]
}
