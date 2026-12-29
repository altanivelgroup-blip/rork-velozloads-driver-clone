import SwiftUI

struct LanguageSelector: View {
    @Environment(DriverSession.self) private var session

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(session.localized("Language"))
                .font(.caption.weight(.heavy))
                .foregroundStyle(VelozColor.muted)
            HStack(spacing: 8) {
                ForEach(DriverLanguage.allCases, id: \.rawValue) { language in
                    Button {
                        session.language = language
                    } label: {
                        Text(language.label)
                            .font(.subheadline.weight(.heavy))
                            .foregroundStyle(session.language == language ? VelozColor.cyan : VelozColor.ink)
                            .padding(.horizontal, 14)
                            .frame(minHeight: 42)
                            .background(session.language == language ? VelozColor.cyan.opacity(0.15) : VelozColor.glass, in: Capsule())
                            .overlay(Capsule().stroke(session.language == language ? VelozColor.cyan : VelozColor.hairline, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(language.label)
                    .accessibilityAddTraits(session.language == language ? .isSelected : [])
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(session.localized("Language"))
    }
}

struct ContentView: View {
    @Environment(DriverSession.self) private var session

    var body: some View {
        Group {
            switch session.phase {
            case .booting:
                ZStack {
                    VelozBackdrop()
                    ProgressView()
                        .tint(VelozColor.cyan)
                        .controlSize(.large)
                }
            case .signedOut:
                AuthFlowView()
            case .signedIn:
                CommandShell()
            }
        }
        .task { await session.restore() }
    }
}

#Preview {
    ContentView()
        .environment(DriverSession())
        .preferredColorScheme(.dark)
}
