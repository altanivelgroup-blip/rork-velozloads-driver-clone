import SwiftUI
import UIKit

enum VelozColor {
    static let void = Color(red: 0.016, green: 0.031, blue: 0.059)
    static let abyss = Color(red: 0.027, green: 0.047, blue: 0.086)
    static let steel = Color(red: 0.059, green: 0.102, blue: 0.180)
    static let steelHi = Color(red: 0.082, green: 0.137, blue: 0.251)
    static let ink = Color(red: 0.910, green: 0.933, blue: 0.973)
    static let muted = Color(red: 0.561, green: 0.639, blue: 0.765)
    static let blue = Color(red: 0.071, green: 0.408, blue: 0.953)
    static let blueDark = Color(red: 0.031, green: 0.239, blue: 0.616)
    static let cyan = Color(red: 0.133, green: 0.827, blue: 0.933)
    static let green = Color(red: 0.094, green: 0.698, blue: 0.420)
    static let yellow = Color(red: 0.961, green: 0.722, blue: 0.180)
    static let amber = Color(red: 0.984, green: 0.573, blue: 0.235)
    static let purple = Color(red: 0.486, green: 0.227, blue: 0.929)
    static let red = Color(red: 0.898, green: 0.224, blue: 0.208)
    static let hairline = Color(red: 0.47, green: 0.67, blue: 1.0).opacity(0.18)
    static let glass = Color(red: 0.063, green: 0.110, blue: 0.204).opacity(0.72)
}

enum VelozHaptic {
    static func tap() {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }

    static func success() {
        UINotificationFeedbackGenerator().notificationOccurred(.success)
    }

    static func warning() {
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
    }
}

struct VelozBackdrop: View {
    var body: some View {
        ZStack {
            VelozColor.void
            RadialGradient(
                colors: [VelozColor.blue.opacity(0.34), VelozColor.cyan.opacity(0.08), .clear],
                center: .top,
                startRadius: 12,
                endRadius: 460
            )
            LinearGradient(
                colors: [Color.clear, VelozColor.abyss.opacity(0.85)],
                startPoint: .center,
                endPoint: .bottom
            )
        }
        .ignoresSafeArea()
    }
}

struct VelozCard<Content: View>: View {
    var accent: Color = VelozColor.hairline
    @ViewBuilder var content: () -> Content

    var body: some View {
        content()
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(VelozColor.glass, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .strokeBorder(accent, lineWidth: 1)
            }
    }
}

struct LiveDot: View {
    var color: Color = VelozColor.cyan
    @State private var pulse = false

    var body: some View {
        Circle()
            .fill(color)
            .frame(width: 7, height: 7)
            .shadow(color: color.opacity(0.8), radius: pulse ? 6 : 2)
            .scaleEffect(pulse ? 1.15 : 0.9)
            .onAppear {
                withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) {
                    pulse = true
                }
            }
            .accessibilityHidden(true)
    }
}

struct Eyebrow: View {
    var text: String
    var color: Color = VelozColor.cyan

    var body: some View {
        Text(text.uppercased())
            .font(.caption2.weight(.heavy))
            .tracking(1.4)
            .foregroundStyle(color)
    }
}

struct VelozButton: View {
    var title: String
    var systemImage: String?
    var tone: Color = VelozColor.blue
    var busy = false
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if busy {
                    ProgressView()
                        .tint(.white)
                } else if let systemImage {
                    Image(systemName: systemImage)
                }
                Text(title)
                    .font(.headline.weight(.heavy))
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 52)
            .foregroundStyle(.white)
            .background(tone, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(busy)
        .accessibilityLabel(title)
    }
}

struct GhostButton: View {
    var title: String
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(.heavy))
                .frame(maxWidth: .infinity, minHeight: 52)
                .foregroundStyle(VelozColor.ink)
                .background(VelozColor.steel, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(VelozColor.hairline, lineWidth: 1)
                }
        }
        .buttonStyle(.plain)
    }
}

struct FieldBox: View {
    var title: String
    @Binding var text: String
    var secure = false
    var keyboard: UIKeyboardType = .default
    var contentType: UITextContentType?

    var body: some View {
        Group {
            if secure {
                SecureField(title, text: $text)
            } else {
                TextField(title, text: $text)
            }
        }
        .textInputAutocapitalization(keyboard == .emailAddress ? .never : .sentences)
        .keyboardType(keyboard)
        .textContentType(contentType)
        .autocorrectionDisabled(keyboard == .emailAddress)
        .font(.body.weight(.semibold))
        .foregroundStyle(VelozColor.ink)
        .padding(.horizontal, 14)
        .frame(minHeight: 56)
        .background(VelozColor.steel.opacity(0.85), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(VelozColor.hairline, lineWidth: 1)
        }
    }
}

struct StatPill: View {
    var label: String
    var value: String
    var tone: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label.uppercased())
                .font(.caption2.weight(.heavy))
                .tracking(0.8)
                .foregroundStyle(VelozColor.muted)
            Text(value)
                .font(.headline.weight(.heavy))
                .foregroundStyle(tone)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(tone.opacity(0.12), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

struct ChipButton: View {
    var title: String
    var selected: Bool
    var tint: Color = VelozColor.cyan
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.caption.weight(.heavy))
                .foregroundStyle(selected ? tint : VelozColor.ink)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(selected ? tint.opacity(0.18) : VelozColor.steel.opacity(0.7), in: Capsule())
                .overlay {
                    Capsule().strokeBorder(selected ? tint : VelozColor.hairline, lineWidth: 1)
                }
        }
        .buttonStyle(.plain)
    }
}

extension View {
    func velozScreen() -> some View {
        scrollContentBackground(.hidden)
            .background(VelozBackdrop())
            .toolbarColorScheme(.dark, for: .navigationBar)
            .modifier(NavChrome())
    }
}

private struct NavChrome: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content
        } else {
            content
                .toolbarBackground(VelozColor.abyss, for: .navigationBar)
                .toolbarBackground(.visible, for: .navigationBar)
        }
    }
}

func velozMoney(_ value: Double, pending: Bool = false) -> String {
    if pending { return "Rate pending" }
    return value.formatted(.currency(code: "USD").precision(.fractionLength(0)))
}
