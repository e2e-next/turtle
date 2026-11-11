// The executor socket (A§2.2), with none, the one executor of this version. A case reaches it
// through the agent fixture.
import { TurtleError } from './errors.ts'

/**
 * What runs the runtime AI (A§4.10): agent.act() and agent.explore() in a case, and later the
 * bounded tasks of contracts.ts. An executor brings the thinking and nothing else: it touches the
 * world through the harness alone, observe to read the screen and act to change it, the session
 * ops a coding agent calls (A§4.8). The harness holds the budget, the loop guard, the settling
 * after an action, the redaction and the recording, so that whichever executor runs, it spends no
 * more than its budget and leaves the same transcript.
 */
export interface Executor {
  /** In the order they come: none replays alone; command is a headless Claude Code or Codex,
   *  started by its command line (src/ai/command.ts); acp the same over ACP; builtin is turtle's
   *  own loop on the AI SDK */
  readonly name: 'none' | 'command' | 'acp' | 'builtin'
  /** A step done by its goal rather than by code */
  act(goal: string): Promise<void>
  explore(goal: string): Promise<unknown>
}

function noExecutor(call: string): never {
  throw new TurtleError('NO_EXECUTOR', `agent.${call}() takes an executor: there is none yet`, {
    hint: 'Write the step as code: locators, actions and expect',
  })
}

/** Replays what the replay cache holds, and fails anything else: there is no cache yet, so it
 *  fails every call */
export const none: Executor = {
  name: 'none',
  act: () => noExecutor('act'),
  explore: () => noExecutor('explore'),
}
