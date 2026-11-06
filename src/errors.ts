// The error codes and their exit codes (A§7.7). Both are public: agents branch on the code and CI
// on the exit code.

/**
 * The one list of codes, so that a code cannot exist without an exit code. Exit code 3, a timeout,
 * has no row: A§7.7 gives it no error code.
 */
export const EXIT_CODES = {
  // The case failed
  ASSERTION_FAILED: 1,
  AI_ASSERTION_FAILED: 1,
  AMBIGUOUS_LOCATOR: 1,
  STEP_MISMATCH: 1,
  INTERRUPT_LOOP: 1,

  // The call cannot work as made, which is why these stay out of the 4 that CI retries
  USAGE: 2,
  CONFIG_INVALID: 2,
  CASE_NOT_FOUND: 2,
  STALE_REF: 2,
  SESSION_NOT_FOUND: 2,
  JUDGE_BUDGET_EXCEEDED: 2,
  JUDGE_UNAVAILABLE: 2,
  NO_EXECUTOR: 2,

  // The environment or the App: CI retries these once
  DEVICE_NOT_READY: 4,
  TUNNEL_UNREACHABLE: 4,
  UNMATCHED_REQUEST: 4,
  APP_CRASHED: 4,

  // md and ts disagree or md is malformed: these block the case pipeline
  SYNC_DRIFT: 5,
  SYNC_UNLOCKED: 5,
  LINT_FAILED: 5,
} as const

export type ErrorCode = keyof typeof EXIT_CODES

/** A failure the CLI reports. Any other exception is a bug, and stays a stack trace */
export class TurtleError extends Error {
  override name = 'TurtleError'
  readonly code: ErrorCode
  readonly hint?: string
  readonly data?: unknown

  constructor(code: ErrorCode, message: string, details: { hint?: string; data?: unknown } = {}) {
    super(message)
    this.code = code
    this.hint = details.hint
    this.data = details.data
  }
}
