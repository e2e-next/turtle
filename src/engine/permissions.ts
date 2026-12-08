// The permissions app.grantPermissions() takes (ios-app-snapshot): short names, the same on Android
// and on an iOS simulator, so that one case runs on both; and on Android, a permission's full name
// as well, as before. A short name is the Android permissions that grant it, of which the App gets
// the ones its manifest asks for, and the service of simctl privacy.
import { TurtleError } from '../errors.ts'

const android = (...names: string[]) => names.map((name) => `android.permission.${name}`)

/** Each short name, and what grants it on each platform: none on a platform that has no such
 *  permission; on iOS, null where simctl privacy cannot grant it, which the App's own alert, that
 *  an interrupt answers, does */
const SHORT: Record<string, { android?: string[]; ios?: string | null }> = {
  location: { android: android('ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'), ios: 'location' },
  'location-always': {
    android: android(
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
      'ACCESS_BACKGROUND_LOCATION',
    ),
    ios: 'location-always',
  },
  photos: {
    android: android(
      'READ_MEDIA_IMAGES',
      'READ_MEDIA_VIDEO',
      'READ_MEDIA_VISUAL_USER_SELECTED',
      'READ_EXTERNAL_STORAGE',
    ),
    ios: 'photos',
  },
  contacts: { android: android('READ_CONTACTS', 'WRITE_CONTACTS'), ios: 'contacts' },
  calendar: { android: android('READ_CALENDAR', 'WRITE_CALENDAR'), ios: 'calendar' },
  microphone: { android: android('RECORD_AUDIO'), ios: 'microphone' },
  motion: { android: android('ACTIVITY_RECOGNITION'), ios: 'motion' },
  reminders: { ios: 'reminders' },
  camera: { android: android('CAMERA'), ios: null },
  notifications: { android: android('POST_NOTIFICATIONS'), ios: null },
}

const NAMES = Object.keys(SHORT).join(', ')

/** A permission's full name, Android's: the short names have no dot */
const isFull = (name: string) => name.includes('.')

/** Whether the names are all full ones, which Android grants as they are */
export const allFull = (names: readonly string[]): boolean => names.every(isFull)

function unknown(name: string): TurtleError {
  return new TurtleError('USAGE', `app.grantPermissions() does not know ${name}`, {
    hint: `It takes ${NAMES}; on Android, a permission's full name as well, as android.permission.CAMERA`,
    data: { permission: name },
  })
}

/** The Android permissions the names grant, of those the App asks for: a full name as it is, a
 *  short one as the ones of its permissions that `requested`, the App's manifest, names. A short
 *  name the App asks for none of, or that Android has not, is USAGE */
export function androidPermissions(
  names: readonly string[],
  requested: readonly string[],
  pkg: string,
): string[] {
  const perms = names.flatMap((name) => {
    if (isFull(name)) return [name]
    const short = SHORT[name]
    if (short === undefined) throw unknown(name)
    if (short.android === undefined) {
      throw new TurtleError('USAGE', `${name} is iOS's: Android has no such permission`, {
        hint: 'Grant it in the case of iOS alone: app.grantPermissions() takes it on an iOS simulator',
        data: { permission: name },
      })
    }
    const asked = short.android.filter((perm) => requested.includes(perm))
    if (asked.length === 0) {
      throw new TurtleError(
        'USAGE',
        `${pkg} asks for none of ${short.android.join(', ')}, which ${name} grants`,
        {
          hint: "The App's manifest names the permissions it asks for, and pm grants none other",
          data: { permission: name, requested },
        },
      )
    }
    return asked
  })
  return [...new Set(perms)]
}

/** The services of simctl privacy the names grant on an iOS simulator. A full name, Android's, is
 *  USAGE that names the short one, as is a permission simctl cannot grant */
export function iosServices(names: readonly string[]): string[] {
  return names.map((name) => {
    if (isFull(name)) {
      const short = Object.entries(SHORT).find(([, { android }]) => android?.includes(name))?.[0]
      throw new TurtleError(
        'USAGE',
        `${name} is Android's: on iOS, app.grantPermissions() takes short names`,
        {
          hint:
            short === undefined
              ? `It takes ${NAMES}, the same on Android and iOS`
              : `${short} grants it on both, the same case on Android and iOS: app.grantPermissions(['${short}'])`,
          data: { permission: name },
        },
      )
    }
    const short = SHORT[name]
    if (short === undefined) throw unknown(name)
    if (short.ios === undefined || short.ios === null) {
      throw new TurtleError(
        'USAGE',
        `${name} cannot be granted on an iOS simulator: simctl privacy has no such service`,
        {
          hint:
            'Let the App ask, and answer its alert with an interrupt in the registry, which every ' +
            'case shares',
          data: { permission: name },
        },
      )
    }
    return short.ios
  })
}
