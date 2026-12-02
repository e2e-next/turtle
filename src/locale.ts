/** A BCP 47 tag, as far as turtle reads one: subtags of letters and digits, joined by -. Here
 *  rather than in config.ts, which loads Mobilewright, so that init reads it without */
export const LOCALE = /^[a-z\d]+(?:-[a-z\d]+)*$/i
