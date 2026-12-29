import SwiftUI

struct AuthFlowView: View {
    @Environment(DriverSession.self) private var session
    @State private var path = NavigationPath()

    var body: some View {
        NavigationStack(path: $path) {
            LoginView(path: $path)
                .navigationDestination(for: String.self) { route in
                    if route == "signup" {
                        SignupView()
                    } else {
                        ForgotPasswordView()
                    }
                }
        }
    }
}

struct LoginView: View {
    @Environment(DriverSession.self) private var session
    @Binding var path: NavigationPath
    @State private var email = ""
    @State private var password = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                LanguageSelector()
                VStack(alignment: .leading, spacing: 8) {
                    Eyebrow(text: session.localized("VelozOS Identity"))
                    Text(session.localized("Welcome back, driver"))
                        .font(.largeTitle.weight(.heavy))
                        .foregroundStyle(VelozColor.ink)
                    Text(session.localized("Sign in with your VelozOS account. Driver access is verified against the same ecosystem identity."))
                        .font(.body)
                        .foregroundStyle(VelozColor.muted)
                }
                VelozCard {
                    VStack(spacing: 12) {
                        FieldBox(title: session.localized("Email"), text: $email, keyboard: .emailAddress, contentType: .username)
                        FieldBox(title: session.localized("Password"), text: $password, secure: true, contentType: .password)
                        if let error {
                            Text(error)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(VelozColor.red)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        VelozButton(title: session.localized(busy ? "Signing in…" : "Login to Command Center"), systemImage: "bolt.fill", busy: busy) {
                            Task { await submit() }
                        }
                    }
                }
                HStack {
                    Button(session.localized("Forgot password?")) { path.append("forgot") }
                        .font(.subheadline.weight(.heavy))
                        .foregroundStyle(VelozColor.blue)
                    Spacer()
                    Button(session.localized("Create account")) { path.append("signup") }
                        .font(.subheadline.weight(.heavy))
                        .foregroundStyle(VelozColor.cyan)
                }
            }
            .padding(20)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .velozScreen()
        .navigationBarTitleDisplayMode(.inline)
    }

    private func submit() async {
        error = nil
        guard !email.trimmingCharacters(in: .whitespaces).isEmpty, !password.isEmpty else {
            error = session.localized("Email and password are required.")
            return
        }
        busy = true
        defer { busy = false }
        do {
            try await session.signIn(email: email, password: password)
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct SignupView: View {
    @Environment(DriverSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var cdl = "Non-CDL"
    @State private var transport = "Open"
    @State private var carrier = "Owner Operator"
    @State private var trucks = "1"
    @State private var trailers = "1"
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Eyebrow(text: session.localized("New driver"))
                Text(session.localized("Create your command seat"))
                    .font(.title.weight(.heavy))
                    .foregroundStyle(VelozColor.ink)
                VelozCard {
                    VStack(spacing: 12) {
                        FieldBox(title: session.localized("Display name"), text: $name, contentType: .name)
                        FieldBox(title: session.localized("Email"), text: $email, keyboard: .emailAddress, contentType: .emailAddress)
                        FieldBox(title: session.localized("Password"), text: $password, secure: true, contentType: .newPassword)
                        choice(session.localized("CDL"), options: ["CDL", "Non-CDL"], selection: $cdl)
                        choice(session.localized("Transport"), options: ["Open", "Enclosed"], selection: $transport)
                        choice(session.localized("Carrier"), options: ["Owner Operator", "Fleet"], selection: $carrier)
                        HStack(spacing: 10) {
                            FieldBox(title: session.localized("Trucks"), text: $trucks, keyboard: .numberPad)
                            FieldBox(title: session.localized("Trailers"), text: $trailers, keyboard: .numberPad)
                        }
                        if let error {
                            Text(error).foregroundStyle(VelozColor.red).font(.subheadline.weight(.semibold))
                        }
                        VelozButton(title: session.localized(busy ? "Creating…" : "Create account"), busy: busy) {
                            Task { await submit() }
                        }
                    }
                }
            }
            .padding(20)
            .frame(maxWidth: 680)
            .frame(maxWidth: .infinity)
        }
        .velozScreen()
        .navigationTitle(session.localized("Create account"))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func choice(_ title: String, options: [String], selection: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title.uppercased())
                .font(.caption2.weight(.heavy))
                .tracking(1)
                .foregroundStyle(VelozColor.muted)
            HStack(spacing: 8) {
                ForEach(options, id: \.self) { option in
                    ChipButton(title: session.localized(option), selected: selection.wrappedValue == option) {
                        selection.wrappedValue = option
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func submit() async {
        error = nil
        guard password.count >= 6, email.contains("@") else {
            error = session.localized("Enter an email and a password of at least 6 characters.")
            return
        }
        busy = true
        defer { busy = false }
        do {
            try await session.signUp(
                email: email,
                password: password,
                displayName: name,
                cdl: cdl,
                transport: transport,
                carrier: carrier,
                trucks: min(5, Int(trucks) ?? 1),
                trailers: min(5, Int(trailers) ?? 1)
            )
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct ForgotPasswordView: View {
    @Environment(DriverSession.self) private var session
    @State private var email = ""
    @State private var message: String?
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Eyebrow(text: session.localized("Recovery"))
                Text(session.localized("Reset your password"))
                    .font(.title.weight(.heavy))
                    .foregroundStyle(VelozColor.ink)
                Text(session.localized("We’ll email a VelozOS reset link. It does not change your password until you open it."))
                    .foregroundStyle(VelozColor.muted)
                VelozCard {
                    VStack(spacing: 12) {
                        FieldBox(title: session.localized("Email"), text: $email, keyboard: .emailAddress, contentType: .emailAddress)
                        if let error {
                            Text(error).foregroundStyle(VelozColor.red).font(.subheadline.weight(.semibold))
                        }
                        if let message {
                            Text(message).foregroundStyle(VelozColor.green).font(.subheadline.weight(.semibold))
                        }
                        VelozButton(title: session.localized(busy ? "Sending…" : "Send reset link"), busy: busy) {
                            Task { await submit() }
                        }
                    }
                }
            }
            .padding(20)
        }
        .velozScreen()
        .navigationTitle(session.localized("Forgot password"))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func submit() async {
        error = nil
        message = nil
        busy = true
        defer { busy = false }
        do {
            try await session.sendReset(email: email)
            message = session.localized("Reset link sent. Check your inbox.")
        } catch {
            self.error = error.localizedDescription
        }
    }
}
