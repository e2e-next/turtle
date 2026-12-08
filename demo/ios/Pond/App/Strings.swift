import Foundation

// Every text on screen is in en.lproj/<table>.strings, generated from Android's
// values/strings_<table>.xml with the same keys (scripts/strings.ts): tr("login", "login_phone_title").

/// The text [key] of [table], formatted with [args] when there are any (`%1$@`, `%ld`).
func tr(_ table: String, _ key: String, _ args: CVarArg...) -> String {
    let format = Bundle.main.localizedString(forKey: key, value: nil, table: table)
    return args.isEmpty ? format : String(format: format, locale: Locale.current, arguments: args)
}

/// The plural [key] of [table] (en.lproj/<table>.stringsdict) for [n]; its other arguments, if it
/// has any, follow [n] in [args].
func trPlural(_ table: String, _ key: String, _ n: Int, _ args: CVarArg...) -> String {
    let format = Bundle.main.localizedString(forKey: key, value: nil, table: table)
    return String(format: format, locale: Locale.current, arguments: [n] + args)
}
