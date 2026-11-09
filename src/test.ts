// test.case, step and the fixtures (A§4.3, §6.2): what a case file imports. Playwright runs the
// case; turtle takes the title, the tags and each step's sentence from its md, and hands the case
// the façade in place of Mobilewright's screen and device.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Screen as MwScreen } from '@mobilewright/core'
import { type ParsedCase, parseCase } from './case/load.ts'
import type { TurtleMetadata } from './config.ts'
import {
  type App,
  type AppTarget,
  type Device,
  type Interrupt,
  test as mobilewright,
  type Screen,
  wrap,
  wrapApp,
} from './engine/index.ts'
import { TurtleError } from './errors.ts'

/** step(n, fn): step n of the md */
export type Step = (n: number, fn: () => Promise<void>) => Promise<void>

/** What a case takes: the façade and turtle's own, and nothing of Mobilewright's (A§6.2) */
export interface CaseFixtures {
  screen: Screen
  device: Device
  app: App
  /** Titled with the md's sentence. A case does everything in its steps: past --to-step, a step
   *  returns without running */
  step: Step
  /** The App's registry, installed already. except() turns entries off, for a case about one */
  interrupts: { except(...names: string[]): void }
  /** The runtime AI, which takes an executor: this version has none */
  agent: { act(goal: string): Promise<void>; explore(goal: string): Promise<unknown> }
}

export type CaseFunction = (fixtures: CaseFixtures) => Promise<void>

/** The annotation with the case id, by which the fixtures and the report find the md */
const CASE = 'turtle.case'
/** The annotation that says where --to-step stopped the case */
const TO_STEP = 'turtle.to-step'

/** The md of the case `id`: `<id>.md` in the cases directory */
export function readCase(dir: string | undefined, id: string): ParsedCase {
  if (dir === undefined) {
    throw new TurtleError('CASE_NOT_FOUND', `test.case('${id}'): no cases directory to read from`, {
      hint: 'Run cases with turtle run: its turtle.config.ts names the cases directory',
    })
  }
  const file = join(dir, `${id}.md`)
  let markdown: string
  try {
    markdown = readFileSync(file, 'utf8')
  } catch {
    throw new TurtleError('CASE_NOT_FOUND', `test.case('${id}'): cannot read ${file}`, {
      hint: 'The id of a case is the name of its md in the cases directory',
      data: { case: id, file },
    })
  }
  return parseCase(markdown)
}

/** Playwright's test(title, details, body), as test.case calls it */
export type Declare = (
  title: string,
  details: { tag: string[]; annotation: { type: string; description: string } },
  body: CaseFunction,
) => void

/** test.case on Playwright's test(): the md is read as Playwright collects the tests, and `fn` goes
 *  to Playwright as it is, since Playwright reads the fixtures a case takes off its parameters */
export function declareCase(
  declare: Declare,
  dir: string | undefined,
  id: string,
  fn: CaseFunction,
): void {
  const { title, tags } = readCase(dir, id)
  const details = {
    tag: (tags ?? []).map((tag) => `@${tag}`),
    annotation: { type: CASE, description: id },
  }
  declare(title === null ? id : `${id} ${title}`, details, fn)
}

/** The id test.case recorded on a test */
export function caseIdOf(annotations: readonly { type: string; description?: string }[]): string {
  const id = annotations.find(({ type }) => type === CASE)?.description
  if (id === undefined) {
    throw new TurtleError('CASE_NOT_FOUND', 'this test has no md: test.case did not declare it')
  }
  return id
}

/** What step() works with */
export interface StepContext {
  id: string
  md: ParsedCase
  hook: { resetStep(): void }
  /** TURTLE_TO_STEP, which turtle run sets from --to-step */
  toStep: string | undefined
  /** The test's, which get one saying where --to-step stopped it */
  annotations: { type: string; description?: string }[]
  /** Playwright's test.step */
  run: (title: string, body: () => Promise<void>) => Promise<void>
}

export function createStep({ id, md, hook, toStep, annotations, run }: StepContext): Step {
  const count = md.steps.length
  return async (n, fn) => {
    const action = md.steps[n - 1]?.action
    if (action === undefined) {
      throw new TurtleError('STEP_MISMATCH', `${id}.md has no step ${n}`, {
        hint: `step(n) takes the number the md gives the step: 1 to ${count}`,
        data: { case: id, step: n, steps: count },
      })
    }
    // After the check, so that --to-step does not hide a step the md does not have
    if (toStep !== undefined && n > Number(toStep)) {
      if (!annotations.some(({ type }) => type === TO_STEP)) {
        annotations.push({ type: TO_STEP, description: `stopped after step ${toStep} of ${count}` })
      }
      return
    }
    hook.resetStep()
    await run(`${n}. ${action}`, fn)
  }
}

function noExecutor(call: string): never {
  throw new TurtleError('NO_EXECUTOR', `agent.${call}() takes an executor: there is none yet`, {
    hint: 'Write the step as code: locators, actions and expect',
  })
}

export const agent: CaseFixtures['agent'] = {
  act: () => noExecutor('act'),
  explore: () => noExecutor('explore'),
}

/** The registry the file exports, and none without a file */
export async function loadInterrupts(file: string | undefined): Promise<readonly Interrupt[]> {
  if (file === undefined) return []
  const { interrupts } = (await import(pathToFileURL(file).href)) as { interrupts?: unknown }
  if (!Array.isArray(interrupts)) {
    throw new TurtleError('CONFIG_INVALID', `${file} exports no interrupts array`, {
      hint: 'export const interrupts: Interrupt[] = [ … ]',
    })
  }
  return interrupts
}

/** Mobilewright's device behind the façade's members: what the device fixture hands on.
 *  Mobilewright's own screen fixture depends on device too, so it gets this in its place, and calls
 *  device.screen and device.startRecording on it, which go to Mobilewright's device */
export function facadeFirst<T extends object>(facade: object, device: T): T {
  return new Proxy(device, {
    get(target, key) {
      if (Object.hasOwn(facade, key)) return (facade as Record<PropertyKey, unknown>)[key]
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

/** The App of the project a test runs in: the bundleId of its use, the launchActivity turtle keeps,
 *  and the snapshots */
export function launchTarget(
  turtle: TurtleMetadata,
  project: string,
  bundleId: string | undefined,
): AppTarget {
  if (bundleId === undefined) {
    throw new TurtleError('CONFIG_INVALID', `project ${project} has no bundleId`, {
      hint: 'Each project in turtle.config.ts names the bundleId of its App',
    })
  }
  return {
    bundleId,
    launchActivity: turtle.projects[project]?.launchActivity,
    snapshots: turtle.snapshots,
  }
}

const playwright = mobilewright.extend<Omit<CaseFixtures, 'screen' | 'device'>>({
  device: async ({ device }, use) => {
    await use(facadeFirst(wrap({ device }).device, device))
  },
  // On Mobilewright's screen fixture, which keeps its screenshot of a failure. Its type is
  // Mobilewright's screen, where a case gets the façade: test.case declares that
  screen: async ({ screen: _mobilewright, device }, use) => {
    await use(wrap({ device }).screen as unknown as MwScreen)
  },
  app: async ({ device, bundleId }, use, testInfo) => {
    const { turtle } = testInfo.config.metadata
    await use(wrapApp(device, launchTarget(turtle, testInfo.project.name, bundleId)))
  },
  interrupts: [
    async ({ device }, use, testInfo) => {
      const { hook } = wrap({ device })
      hook.install(await loadInterrupts(testInfo.config.metadata.turtle.interrupts))
      await use({ except: (...names) => hook.except(...names) })
    },
    { auto: true },
  ],
  step: async ({ device }, use, testInfo) => {
    const id = caseIdOf(testInfo.annotations)
    const step = createStep({
      id,
      md: readCase(process.env.TURTLE_CASES_DIR, id),
      hook: wrap({ device }).hook,
      toStep: process.env.TURTLE_TO_STEP,
      annotations: testInfo.annotations,
      run: mobilewright.step,
    })
    await use(step)
  },
  agent,
})

/** What a case file imports */
export const test = {
  /** The case whose md is `<id>.md` in the cases directory */
  case(id: string, fn: CaseFunction): void {
    // Playwright's types have Mobilewright's screen and device, where a case gets the façade
    declareCase(playwright as unknown as Declare, process.env.TURTLE_CASES_DIR, id, fn)
  },
}
