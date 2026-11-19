// The error codes and their exit codes (A§7.7). Both are public: agents branch on the code and CI
// on the exit code.
import { fileURLToPath } from 'node:url'

/**
 * The one list of codes, so that a code cannot exist without an exit code. Exit code 3, a timeout,
 * has no row: A§7.7 gives it no error code, and turtle run gives it as a TurtleError's exitCode.
 * Nor has 6, a run whose failures triage all puts down to the cases themselves (stage 2).
 */
export const EXIT_CODES = {
  // The case failed
  ASSERTION_FAILED: 1,
  AI_ASSERTION_FAILED: 1,
  AMBIGUOUS_LOCATOR: 1,
  STEP_MISMATCH: 1,
  INTERRUPT_LOOP: 1,
  /** The App died: its failure, as an assertion's is, which a retry would only hide */
  APP_CRASHED: 1,
  /** agent.act could not do its goal: blocked, its budget spent, its loop guard tripped, its time
   *  up (data.reason) */
  ACT_FAILED: 1,

  // The call cannot work as made, which is why these stay out of the 4 that CI retries
  USAGE: 2,
  CONFIG_INVALID: 2,
  CASE_NOT_FOUND: 2,
  STALE_REF: 2,
  SESSION_NOT_FOUND: 2,
  JUDGE_BUDGET_EXCEEDED: 2,
  JUDGE_UNAVAILABLE: 2,
  NO_EXECUTOR: 2,

  // The environment, or an App not responding, which may be a device too slow for it: CI retries
  // these once
  DEVICE_NOT_READY: 4,
  TUNNEL_UNREACHABLE: 4,
  UNMATCHED_REQUEST: 4,
  APP_NOT_RESPONDING: 4,

  // md and ts disagree or md is malformed: these block the case pipeline
  SYNC_DRIFT: 5,
  SYNC_UNLOCKED: 5,
  LINT_FAILED: 5,
} as const

export type ErrorCode = keyof typeof EXIT_CODES

/** turtle's own code, where this file is: src/ in a checkout, dist/ once built. In both forms, since
 *  a frame names a module by its URL, or by its path once Playwright has mapped it to the source */
const OWN_CODE = new URL('.', import.meta.url)
const OWN = [OWN_CODE.href, fileURLToPath(OWN_CODE)]

/** The stack without the frames in turtle's own code, so that its first frame, whose code
 *  Playwright shows for a failure, is the code that called turtle: a case's line */
export function fromCaller(stack: string | undefined): string | undefined {
  return stack
    ?.split('\n')
    .filter(
      (line) => !(line.trimStart().startsWith('at ') && OWN.some((dir) => line.includes(dir))),
    )
    .join('\n')
}

/** A failure the CLI reports. Any other exception is a bug, and stays a stack trace */
export class TurtleError extends Error {
  override name = 'TurtleError'
  readonly code: ErrorCode
  readonly hint?: string
  readonly data?: unknown
  /** The data written out for a person, which the CLI prints in its place: lint's problems, a line
   *  each, read better than their JSON */
  readonly text?: string
  /** The exit code, where it is not the code's: turtle run's, which its run.json gives, 3 included */
  readonly exitCode?: number

  constructor(
    code: ErrorCode,
    message: string,
    details: { hint?: string; data?: unknown; text?: string; exitCode?: number } = {},
  ) {
    super(message)
    this.code = code
    this.hint = details.hint
    this.data = details.data
    this.text = details.text
    this.exitCode = details.exitCode
    this.stack = fromCaller(this.stack)
  }
}
