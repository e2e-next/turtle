import Foundation
import Observation

enum LoginStep {
    case phone
    case code
}

/// What went wrong: the server's own text (already in the App's language), no answer at all, or the
/// button tapped before its field was filled.
enum LoginError: Equatable {
    case server(String)
    case network
    case incomplete
}

struct LoginState {
    var step: LoginStep = .phone
    var phone = ""
    var code = ""
    var busy = false
    var error: LoginError?
    var signedIn = false
    /// Seconds until the code can be sent again; 0 when it can.
    var resendIn = 0

    var phoneDigits: String { String(phone.filter(isDigit)) }
    var canRequestCode: Bool { phoneDigits.count >= phoneMinDigits && !busy }
    var canSignIn: Bool { code.count == codeLength && !busy }
}

let phoneMinDigits = 7
let codeLength = 6

/// A code can be sent again this long after the last one, as the kit's "Resend code 00:58" counts down.
let resendSeconds = 60

private func isDigit(_ c: Character) -> Bool { ("0"..."9").contains(c) }

@Observable
@MainActor
final class LoginViewModel {
    private(set) var state = LoginState()
    private let api: PondApi
    private let store: SessionStore
    private var countdown: Task<Void, Never>?

    init(api: PondApi, store: SessionStore) {
        self.api = api
        self.store = store
    }

    func onPhoneChange(_ value: String) {
        state.phone = String(value.filter { isDigit($0) || $0 == "-" || $0 == " " }.prefix(16))
        state.error = nil
    }

    func onCodeChange(_ value: String) {
        state.code = String(value.filter(isDigit).prefix(codeLength))
        state.error = nil
    }

    func requestCode() {
        if state.busy { return }
        if !state.canRequestCode {
            state.error = .incomplete
            return
        }
        let phone = state.phoneDigits
        run {
            try await self.api.requestCode(phone: phone)
            self.state.step = .code
            self.state.code = ""
            self.startCountdown()
        }
    }

    func signIn() {
        if state.busy { return }
        if !state.canSignIn {
            state.error = .incomplete
            return
        }
        let phone = state.phoneDigits
        let code = state.code
        run {
            let result = try await self.api.login(phone: phone, code: code)
            self.store.save(Session(token: result.accessToken, userId: result.user.id))
            self.state.signedIn = true
        }
    }

    func resend() {
        if state.busy || state.resendIn > 0 { return }
        let phone = state.phoneDigits
        run {
            try await self.api.requestCode(phone: phone)
            self.startCountdown()
        }
    }

    /// Back from the code to the phone number.
    func backToPhone() {
        countdown?.cancel()
        state.step = .phone
        state.code = ""
        state.error = nil
        state.resendIn = 0
    }

    private func startCountdown() {
        countdown?.cancel()
        countdown = Task { [weak self] in
            for left in stride(from: resendSeconds, through: 0, by: -1) {
                guard let self, !Task.isCancelled else { return }
                self.state.resendIn = left
                if left > 0 { try? await Task.sleep(for: .seconds(1)) }
            }
        }
    }

    private func run(_ block: @escaping @MainActor () async throws -> Void) {
        state.busy = true
        state.error = nil
        Task {
            let failure: LoginError?
            do {
                try await block()
                failure = nil
            } catch let apiError as ApiError {
                failure = .server(apiError.message)
            } catch {
                failure = .network
            }
            state.busy = false
            state.error = failure
        }
    }
}
