// What turtle's expect takes from Playwright's test runner while a case runs: the expect timeout of
// the config, and a failure that lets the test go on. Both are private to Playwright, which its own
// expect and Mobilewright's expect.soft use; @playwright/test is pinned.
import { type TestInfo, test } from '@playwright/test'

/** Playwright's own, for an expect given no timeout under a config that sets none */
const DEFAULT_EXPECT_TIMEOUT = 5_000

/** What Playwright keeps on a test's info for its expect */
interface Internals {
  _projectInternal: { expect?: { timeout?: number } }
  _failWithError(error: Error): void
}

/** The timeout Playwright's expect has now, in ms: the config's expect.timeout, else 5 s */
export function expectTimeout(): number {
  let info: TestInfo
  try {
    info = test.info()
  } catch {
    // No test is running: a session uses expect outside Playwright
    return DEFAULT_EXPECT_TIMEOUT
  }
  return (info as TestInfo & Internals)._projectInternal.expect?.timeout ?? DEFAULT_EXPECT_TIMEOUT
}

/** Fails the running test with the error, and lets the test go on: expect.soft's failure */
export function failSoftly(error: Error): void {
  ;(test.info() as TestInfo & Internals)._failWithError(error)
}
