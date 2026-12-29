import SwiftUI

@Observable
final class DriverRouter {
    var tab: DriverTab = .dashboard
    var dashboard = NavigationPath()
    var loads = NavigationPath()
    var trips = NavigationPath()
    var emergency = NavigationPath()
    var wallet = NavigationPath()
    var profile = NavigationPath()

    func open(_ route: DriverRoute) {
        switch route {
        case .load:
            tab = .loads
            loads.append(route)
        case .timeline, .bol:
            tab = .trips
            trips.append(route)
        case .emergencyCase:
            tab = .emergency
            emergency.append(route)
        default:
            tab = .dashboard
            dashboard.append(route)
        }
    }
}

struct CommandShell: View {
    @Environment(DriverSession.self) private var session
    @State private var router = DriverRouter()

    var body: some View {
        @Bindable var router = router
        TabView(selection: $router.tab) {
            tab(.dashboard, path: $router.dashboard) { DashboardView() }
            tab(.loads, path: $router.loads) { LoadsView() }
            tab(.trips, path: $router.trips) { TripsView() }
            tab(.emergency, path: $router.emergency) { EmergencyView() }
            tab(.wallet, path: $router.wallet) { WalletView() }
            tab(.profile, path: $router.profile) { ProfileView() }
        }
        .environment(router)
        .tint(VelozColor.cyan)
        .modifier(TabChrome())
        .overlay(alignment: .topTrailing) {
            SOSButton()
                .padding(.top, 6)
                .padding(.trailing, 16)
        }
    }

    private func tab<Content: View>(_ item: DriverTab, path: Binding<NavigationPath>, @ViewBuilder root: () -> Content) -> some View {
        NavigationStack(path: path) {
            root()
                .navigationDestination(for: DriverRoute.self) { DriverDestination(route: $0) }
        }
        .tabItem { Label(session.localized(item.title), systemImage: item.symbol) }
        .tag(item)
        .badge(item == .emergency && session.openEmergency != nil ? "SOS" : nil)
    }
}

private struct TabChrome: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content
        } else {
            content
                .toolbarBackground(VelozColor.abyss, for: .tabBar)
                .toolbarBackground(.visible, for: .tabBar)
        }
    }
}

struct DriverDestination: View {
    var route: DriverRoute

    var body: some View {
        switch route {
        case .load(let id): LoadDetailView(shipmentId: id)
        case .messages: MessagesView()
        case .thread(let id): ThreadView(conversationId: id)
        case .documents: DocumentsView()
        case .inspection: InspectionView()
        case .maintenance: MaintenanceView()
        case .weather: WeatherView()
        case .vin: VINView()
        case .activity: ActivityView()
        case .timeline(let id): TimelineView(shipmentId: id)
        case .scanner: ScannerView()
        case .bol(let id): BOLView(shipmentId: id)
        case .emergencyCase(let id): EmergencyCaseView(caseId: id)
        }
    }
}

struct MessagesLink: View {
    @Environment(DriverRouter.self) private var router

    var body: some View {
        Button {
            VelozHaptic.tap()
            router.open(.messages)
        } label: {
            Image(systemName: "bubble.left.and.bubble.right.fill")
                .font(.body.weight(.semibold))
                .foregroundStyle(VelozColor.ink)
                .frame(width: 44, height: 44)
        }
        .accessibilityLabel("Messages")
    }
}

struct SOSButton: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router
    @State private var busy = false

    var body: some View {
        let active = session.openEmergency != nil || session.duty == .emergency
        Button {
            Task { await press() }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "lifepreserver")
                    .font(.headline.weight(.bold))
                if active {
                    Text("SOS")
                        .font(.caption.weight(.heavy))
                }
            }
            .foregroundStyle(.white)
            .frame(minWidth: active ? 92 : 52, minHeight: 52)
            .background(active ? VelozColor.red : Color(red: 0.48, green: 0.07, blue: 0.09), in: Capsule())
            .overlay { Capsule().strokeBorder(.white.opacity(0.35), lineWidth: 1) }
            .shadow(color: VelozColor.red.opacity(0.55), radius: 12, y: 6)
        }
        .buttonStyle(.plain)
        .disabled(busy)
        .accessibilityLabel(session.localized(active ? "Open active emergency" : "Start emergency command"))
    }

    private func press() async {
        VelozHaptic.warning()
        if let open = session.openEmergency {
            router.open(.emergencyCase(open.id))
            return
        }
        busy = true
        defer { busy = false }
        do {
            let id = try await session.triggerSOS(issue: "SOS Pressed")
            router.open(.emergencyCase(id))
        } catch {
            session.banner = error.localizedDescription
            router.tab = .emergency
        }
    }
}

struct ScreenHeader: View {
    var eyebrow: String
    var title: String
    var subtitle: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Eyebrow(text: eyebrow)
            Text(title)
                .font(.title.weight(.heavy))
                .foregroundStyle(VelozColor.ink)
            if let subtitle {
                Text(subtitle)
                    .font(.subheadline)
                    .foregroundStyle(VelozColor.muted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
