import Foundation
import Network

/// The one URLSession of the App, for the API and for the images. It uses the default configuration,
/// so it goes through the system's proxy and tunnel sees every request; on a simulator the user
/// default `TurtleProxy` ("host:port") sends it through that proxy instead.
enum Http {
    static let baseURL = URL(string: "https://api.pond.test")!
    static let apiHost = "api.pond.test"

    static let session: URLSession = {
        let config = URLSessionConfiguration.default
        // Android's read timeout. URLSession has no separate connect timeout (Android's is 15 s):
        // this one counts from the request's start and between packets alike.
        config.timeoutIntervalForRequest = 20
        if let proxy = proxyEndpoint() {
            config.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: proxy)]
        }
        return URLSession(configuration: config)
    }()

    /// The user default `TurtleProxy`, "127.0.0.1:8990", as a proxy for every request; nil when unset.
    /// turtle hands it to each launch on a simulator as a launch argument, `-TurtleProxy 127.0.0.1:<port>`,
    /// which is kept in Pond's own defaults, so that a launch without it, from a link or by the system,
    /// goes through the same proxy.
    private static func proxyEndpoint() -> NWEndpoint? {
        let defaults = UserDefaults.standard
        let value = defaults.string(forKey: "TurtleProxy")
        if let value { defaults.set(value, forKey: "TurtleProxy") }
        guard let value,
              let colon = value.lastIndex(of: ":"),
              let port = NWEndpoint.Port(String(value[value.index(after: colon)...]))
        else { return nil }
        let host = String(value[..<colon])
        guard !host.isEmpty else { return nil }
        return .hostPort(host: NWEndpoint.Host(host), port: port)
    }

    /// Resolves an image path from the API ("/images/x.webp") against the API's base URL.
    static func imageURL(_ path: String) -> URL {
        URL(string: path, relativeTo: baseURL)?.absoluteURL ?? baseURL
    }

    static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return decoder
    }

    static func encoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        return encoder
    }
}

/// The headers API.md asks for, on every request of the App's session.
enum PondHeaders {
    static func apply(to request: inout URLRequest) {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0"
        request.setValue(version, forHTTPHeaderField: "x-app-version")
        // The App is in English only for now (Chinese comes later), so it asks the server for English.
        request.setValue("en", forHTTPHeaderField: "x-app-language")
        // Only the API's own host gets the token.
        if request.url?.host == Http.apiHost,
           request.value(forHTTPHeaderField: "authorization") == nil,
           let session = SessionStore.stored() {
            request.setValue("Bearer \(session.token)", forHTTPHeaderField: "authorization")
        }
    }
}
