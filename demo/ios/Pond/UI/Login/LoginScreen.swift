import SwiftUI

/// Sign in with a phone number, then the code sent to it. The phone follows the kit's OTP Verification
/// - Phone Number (4:113), its field and button the kit's Sign In (4:107, 33442:7067); the code
/// follows its Verification Code (32:659). The field has the focus and the keyboard up as each step
/// opens, as the kit draws them. Each button is the kit's full Primary from the start, as the kit never
/// draws a faded one: tapped before its field is filled, it says what is missing under the field.
/// The keyboard's action key (or a hardware return) in a field does what its button does. iOS's own
/// keyboard stands in for the kit's keypad. Back on the code step goes back to the phone step, so the
/// edge swipe is off there.
struct LoginScreen: View {
    let onBack: (() -> Void)?
    let onSignedIn: () -> Void

    @Environment(AppContainer.self) private var container
    @State private var vm: LoginViewModel?

    var body: some View {
        Group {
            if let vm {
                LoginPage(vm: vm, onBack: onBack, onSignedIn: onSignedIn)
            } else {
                PondColors.background.ignoresSafeArea()
            }
        }
        .onAppear {
            if vm == nil { vm = LoginViewModel(api: container.api, store: container.store) }
        }
    }
}

private struct LoginPage: View {
    let vm: LoginViewModel
    let onBack: (() -> Void)?
    let onSignedIn: () -> Void

    var body: some View {
        let state = vm.state
        let back: (() -> Void)? = state.step == .code ? { vm.backToPhone() } : onBack
        let errorText: String? = switch state.error {
        case .server(let message): message
        case .network: tr("common", "common_error_network")
        case .incomplete: state.step == .phone ? tr("login", "login_phone_incomplete") : tr("login", "login_code_incomplete")
        case nil: nil
        }
        VStack(spacing: 0) {
            PondTopBar(title: nil, onBack: back, backTestTag: "login_back")
            GeometryReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        Spacer().frame(height: PondSpacing.l)
                        switch state.step {
                        case .phone: PhoneStep(vm: vm, errorText: errorText)
                        case .code: CodeStep(vm: vm, errorText: errorText)
                        }
                    }
                    .padding(.horizontal, PondSpacing.gutter)
                    .frame(maxWidth: .infinity, minHeight: proxy.size.height, alignment: .topLeading)
                    // A tap on the page outside the field puts the keyboard away (the fields and the
                    // buttons take their own taps first).
                    .contentShape(Rectangle())
                    .onTapGesture { dismissKeyboard() }
                }
                .scrollBounceBehavior(.basedOnSize)
            }
        }
        .background(PondColors.background.ignoresSafeArea())
        .onChange(of: state.signedIn) { _, signedIn in
            if signedIn { onSignedIn() }
        }
        .swipeBackDisabled(state.step == .code)
    }
}

private struct PhoneStep: View {
    let vm: LoginViewModel
    let errorText: String?

    @FocusState private var focused: Bool

    var body: some View {
        let state = vm.state
        Text(tr("login", "login_phone_title"))
            .pondText(PondType.heading2)
            .foregroundStyle(PondColors.textPrimary)
            .accessibilityIdentifier("login_phone_title")
        Spacer().frame(height: 8)
        Text(tr("login", "login_phone_subtitle"))
            .pondText(PondType.bodyMedium)
            .foregroundStyle(PondColors.textSecondary)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("login_phone_subtitle")
        Spacer().frame(height: 32)
        PondTextField(
            value: state.phone,
            onValueChange: { vm.onPhoneChange($0) },
            placeholder: tr("login", "login_phone_placeholder"),
            testTag: "login_phone",
            error: errorText,
            errorTestTag: "login_error",
            keyboardType: .phonePad,
            submitLabel: .go,
            textContentType: .telephoneNumber,
            onEnter: { vm.requestCode() },
            leading: AnyView(
                // The kit's country code and the line after it.
                HStack(spacing: 16) {
                    Text(tr("login", "login_phone_prefix"))
                        .pondText(PondType.titleMedium)
                        .foregroundStyle(PondColors.primaryText)
                    PondColors.border
                        .frame(width: 1, height: 32)
                        .accessibilityHidden(true)
                }
            ),
            focus: $focused
        )
        .focusOnAppear($focused)
        Spacer().frame(height: 37)
        PrimaryButton(
            text: tr("login", "login_get_code"),
            onClick: { vm.requestCode() },
            testTag: "login_get_code",
            loading: state.busy
        )
    }
}

private struct CodeStep: View {
    let vm: LoginViewModel
    let errorText: String?

    @FocusState private var focused: Bool

    var body: some View {
        let state = vm.state
        Text(tr("login", "login_code_title"))
            .pondText(PondType.heading3)
            .foregroundStyle(PondColors.textPrimary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .accessibilityIdentifier("login_code_title")
        Spacer().frame(height: 12)
        subtitle(phone: formatPhone(state.phoneDigits))
            .pondText(PondType.bodyMedium)
            .foregroundStyle(PondColors.textSecondary)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity)
            .accessibilityIdentifier("login_code_subtitle")
        Spacer().frame(height: 32)
        PondCodeField(
            value: state.code,
            onValueChange: { vm.onCodeChange($0) },
            length: codeLength,
            testTag: "login_code",
            error: errorText != nil,
            onEnter: { vm.signIn() },
            focus: $focused
        )
        .focusOnAppear($focused)
        if let errorText {
            Text(errorText)
                .pondText(PondType.bodySmall)
                .foregroundStyle(PondColors.error)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity)
                .padding(.top, 8)
                .accessibilityIdentifier("login_error")
        }
        Spacer().frame(height: 24)
        Resend(vm: vm)
        Spacer().frame(height: 57)
        PrimaryButton(
            text: tr("login", "login_submit"),
            onClick: { vm.signIn() },
            testTag: "login_submit",
            loading: state.busy
        )
    }

    /// "… sent to your phone **555-0101**." with the number in bold.
    private func subtitle(phone: String) -> Text {
        Text(tr("login", "login_code_subtitle") + " ")
            + Text(phone).font(PondType.bodyMediumBold.font).foregroundStyle(PondColors.textPrimary)
            + Text(".")
    }
}

/// "Resend code 00:58" as the kit has it; once the count is out, the words become the link.
private struct Resend: View {
    let vm: LoginViewModel

    var body: some View {
        let state = vm.state
        let ready = state.resendIn == 0 && !state.busy
        let words = tr("login", "login_resend")
        Button(action: { vm.resend() }) {
            if state.resendIn > 0 {
                countdown(words, state.resendIn)
                    .pondText(PondType.bodyMedium)
                    .foregroundStyle(PondColors.textPrimary)
            } else {
                Text(words)
                    .pondText(PondType.bodyMediumBold)
                    .foregroundStyle(ready ? PondColors.primaryText : PondColors.textTertiary)
            }
        }
        .buttonStyle(PondPressStyle())
        .disabled(!ready)
        .accessibilityIdentifier("login_resend")
        .frame(maxWidth: .infinity)
    }

    private func countdown(_ words: String, _ seconds: Int) -> Text {
        Text(words + " ")
            + Text(String(format: "%02d:%02d", seconds / 60, seconds % 60))
            .font(PondType.bodyMediumBold.font)
            .foregroundStyle(PondColors.primaryText)
    }
}

/// 5550101 as 555-0101, the way the seed's numbers are written.
private func formatPhone(_ digits: String) -> String {
    digits.count == 7 ? "\(digits.prefix(3))-\(digits.dropFirst(3))" : digits
}

private extension View {
    /// Puts the focus in the field as the step opens, so the keyboard comes up with it; again a
    /// moment later when the page was still sliding in and the first one did not take.
    func focusOnAppear(_ focused: FocusState<Bool>.Binding) -> some View {
        onAppear { focused.wrappedValue = true }
            .task {
                try? await Task.sleep(for: .milliseconds(400))
                if !focused.wrappedValue { focused.wrappedValue = true }
            }
    }
}
