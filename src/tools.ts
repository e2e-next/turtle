// The session commands as data, the reserved interface "tool definitions are data" (A§2.2): one
// description and JSON schema each, for whatever exposes them. Arguments as in A§6.6 and A§6.7.

export interface Tool {
  name: string
  description: string
  parameters: {
    type: 'object'
    properties: Record<string, object>
    required: string[]
    additionalProperties: false
  }
}

const sessionId = {
  type: 'string',
  description:
    'The id `turtle session open` returned. It may be left out while only one session is open',
}

/** The layout matchers, which compare an element with another (iter-3) */
export const LAYOUT = ['above', 'below', 'leftOf', 'rightOf', 'inside'] as const
const ref = { type: 'string', description: 'An eN ref from the last observe' }

export const TOOLS: readonly Tool[] = [
  {
    name: 'observe',
    description:
      'Read the screen: an outline with eN refs and a hash of the tree. ' +
      'A ref stays valid until the next observe.',
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        scope: { type: 'string', description: 'A ref: read only that part of the screen' },
        screenshot: {
          type: 'string',
          description:
            "Also save a screenshot: to this path, or into the session's screens/ when empty",
        },
        full: { type: 'boolean', description: 'Send the outline even when the tree is unchanged' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'act',
    description: 'Perform one action and echo the turtle code line it equals.',
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        action: {
          type: 'string',
          enum: ['tap', 'fill', 'swipe', 'press', 'launch', 'deeplink', 'back'],
        },
        ref,
        id: { type: 'string', description: 'In place of a ref: the element by its testID' },
        byText: { type: 'string', description: 'In place of a ref: the element by its text' },
        at: {
          type: 'string',
          description: 'tap: where on the element, "x,y" as shares of its width and height',
        },
        distance: {
          type: 'number',
          description: "swipe of an element: how far, a share of the element's size, above 0 to 1",
        },
        duration: { type: 'number', description: 'swipe of an element: how long, in ms' },
        times: { type: 'number', description: 'tap: how many taps at the one place' },
        interval: {
          type: 'number',
          description: 'tap with times: the ms from one tap to the next, 100 by default',
        },
        resume: {
          type: 'boolean',
          description: 'launch: bring the App back to the front as it was, not stopped first',
        },
        text: { type: 'string', description: 'What fill types' },
        direction: {
          type: 'string',
          enum: ['up', 'down', 'left', 'right'],
          description: 'Which way swipe goes',
        },
        button: {
          type: 'string',
          enum: ['BACK', 'HOME', 'ENTER', 'VOLUME_UP', 'VOLUME_DOWN'],
          description: 'What press presses',
        },
        url: { type: 'string', description: 'What deeplink opens' },
        snapshot: { type: 'string', description: 'The snapshot launch puts back first' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'expect',
    description:
      'Check one assertion on the screen, or on a request the App sent, and echo the turtle code line it equals.',
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        matcher: {
          type: 'string',
          enum: [
            'visible',
            'hidden',
            'text',
            'containText',
            'value',
            'count',
            'enabled',
            'disabled',
            'checked',
            'selected',
            'focused',
            'attribute',
            ...LAYOUT,
            'size',
            'texts',
            'status',
            'json',
            'header',
            'query',
            'requests',
            'item',
          ],
        },
        ref: {
          type: 'string',
          description:
            'An eN ref from the last observe; for status, json, header, query, requests and item, a request key, METHOD:host/path, or the seq of one request, for status, json, header and query',
        },
        expected: {
          type: ['string', 'integer'],
          description:
            "What text, containText, value, count and attribute compare with; the status, the JSON of json and query, the header value, the number of requests; for item, the JSON of one item of an array in the JSON bodies of the requests, any of them, as an analytics SDK uploads its events; for above, below, leftOf, rightOf and inside, the other element: an eN ref, id=testID or text=text; for texts, the items' texts in order, as a JSON array",
        },
        item: {
          type: 'string',
          description:
            "texts: the id each item's text in the list has, as id=testID: a ref or a text finds one item alone",
        },
        minWidth: { type: 'number', description: 'size: the least width, in dp' },
        minHeight: { type: 'number', description: 'size: the least height, in dp' },
        attribute: { type: 'string', description: 'The name of the attribute to read' },
        header: { type: 'string', description: 'The name of the header the header matcher reads' },
        ai: {
          type: 'string',
          description: 'The question for expect.ai, in place of a matcher',
        },
        id: {
          type: 'string',
          description:
            'In place of a ref: the element by its testID, one the last observe need not have seen',
        },
        text: {
          type: 'string',
          description: 'In place of a ref: the element by its text, one shown or one gone',
        },
        timeout: {
          type: 'integer',
          description: 'How long the matcher keeps reading, in ms: 5000 by default',
        },
        scope: {
          type: 'string',
          description: 'With ai: an eN ref, the part of the screen the question is about',
        },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'requests',
    description:
      "List the requests the App sent since the last verdict or finding, or show one by its seq, its request and its response, saved in the session's requests/.",
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        seq: { type: 'integer', description: 'The one request to show and save' },
        key: {
          type: 'string',
          description: 'Only the requests this key matches, METHOD:host/path',
        },
        all: { type: 'boolean', description: 'Since the session opened' },
        path: {
          type: 'string',
          description: "With seq: the one field of its response's body to print whole, a.b[0].c",
        },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'fault',
    description:
      'Make an endpoint go wrong in the session, as net.fault() does in a case, or clear the fault, as net.unfault() does; session close puts every rule back.',
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        key: { type: 'string', description: 'The rule key, METHOD:host/path' },
        kind: { type: 'string', enum: ['hang', 'garbage', 'close', 'delay', 'status', 'clear'] },
        ms: {
          type: 'integer',
          description: 'delay: how long the answer waits; hang: how long it holds',
        },
        status: { type: 'integer', description: 'status: the status to answer with' },
        body: { type: 'object', description: 'status: the JSON body to answer with' },
      },
      required: ['key', 'kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'scenario',
    description:
      "Put the session's network on another scenario: the rules the session changed go back, the file's are applied, and tunnel's state starts over. The App is left as it is.",
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        file: {
          type: 'string',
          description:
            'The scenario file, relative to turtle.config.ts, as session open --scenario takes it',
        },
      },
      required: ['file'],
      additionalProperties: false,
    },
  },
  {
    name: 'settings',
    description:
      "Change device settings in the session, as device.settings() does in a case, and echo that line; session close puts them back. The App is left as it is: an iOS simulator's takes timeZone and timeFormat at its next act launch.",
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        settings: {
          type: 'object',
          description:
            'Each setting by its name and the value it takes: animations off or on, timeFormat 12h or 24h, timeZone an IANA zone, as Asia/Tokyo',
        },
      },
      required: ['settings'],
      additionalProperties: false,
    },
  },
  {
    name: 'screenshot',
    description: 'Take a screenshot of the screen.',
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        scope: { type: 'string', description: 'A ref: capture only that part of the screen' },
        output: { type: 'string', description: 'Where to save it: in the session by default' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'verdict',
    description:
      "Give a behavior of the session's intent its verdict, and why: the calls since the last verdict or finding are its evidence.",
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        behavior: { type: 'string', description: "The behavior's number in the intent" },
        result: { type: 'string', enum: ['holds', 'fails', 'unchecked'] },
        reason: { type: 'string', description: 'What the evidence shows' },
        cite: {
          type: 'array',
          items: { type: 'integer' },
          description:
            "Calls before this behavior's own, by the numbers they printed (#n, data.call), that are its evidence too",
        },
        again: {
          type: 'boolean',
          description: 'Of a behavior with a verdict: another try of it, with its own evidence',
        },
        amend: {
          type: 'boolean',
          description:
            'Of a behavior with a verdict: a correction of the last one, whose evidence it takes on',
        },
        uncheckedPart: {
          type: 'string',
          description: 'With holds or fails: the part of the behavior that could not be checked',
        },
      },
      required: ['behavior', 'result', 'reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'logs',
    description:
      "Read the App's log since the last verdict or finding, or since the session opened: redacted, saved in the session as evidence; or wait for a line that matches.",
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        grep: { type: 'string', description: 'Only the lines this regular expression matches' },
        all: { type: 'boolean', description: 'From the session start' },
        wait: {
          type: 'integer',
          description: 'With grep: how long to wait for a line it matches, in ms',
        },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'note',
    description:
      "Record what came from outside the session as evidence of the behavior under way, a file of it copied in; or, with behavior or finding, a remark on that behavior's last verdict or that finding, a closed session's too.",
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        text: { type: 'string', description: 'What it says' },
        file: { type: 'string', description: 'A file to bring in, copied into the session' },
        behavior: { type: 'string', description: "A remark on this behavior's last verdict" },
        finding: { type: 'string', description: 'A remark on this finding, F1 being 1' },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'interrupts',
    description:
      "List the interrupt registry's entries and which are off in the session; or turn one off for the calls after it, as interrupts.except() in a case, or on again.",
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        action: { type: 'string', enum: ['off', 'on'] },
        name: { type: 'string', description: "The entry's name in the registry" },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'finding',
    description:
      'Record what an exploration found: the calls since the last verdict or finding are its evidence.',
    parameters: {
      type: 'object',
      properties: {
        sessionId,
        title: { type: 'string', description: 'What was found' },
        reason: { type: 'string', description: 'What was found, at length' },
        cite: {
          type: 'array',
          items: { type: 'integer' },
          description:
            'Earlier calls, by the numbers they printed (#n, data.call), that are its evidence too',
        },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
]
