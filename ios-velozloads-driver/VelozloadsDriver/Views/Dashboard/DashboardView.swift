import SwiftUI

struct DashboardView: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                ScreenHeader(
                    eyebrow: session.localized("VelozOS Command"),
                    title: greeting,
                    subtitle: session.localized(session.duty == .emergency ? "Emergency duty is on." : "Live board for published loads and assigned trips.")
                )
                if let banner = session.banner {
                    Text(banner)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(VelozColor.yellow)
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(VelozColor.yellow.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
                }
                dutyStrip
                activeCard
                signalRow
                Text(session.localized("QUICK ACTIONS"))
                    .font(.caption.weight(.heavy))
                    .tracking(1.1)
                    .foregroundStyle(VelozColor.muted)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                    action(session.localized("Inspection"), "clipboard", .inspection, VelozColor.cyan)
                    action(session.localized("Documents"), "doc.text", .documents, VelozColor.blue)
                    action(session.localized("Weather"), "cloud.sun", .weather, VelozColor.yellow)
                    action(session.localized("Maintenance"), "wrench.and.screwdriver", .maintenance, VelozColor.amber)
                    action(session.localized("VIN"), "barcode.viewfinder", .vin, VelozColor.purple)
                    action(session.localized("Messages"), "bubble.left.and.bubble.right", .messages, VelozColor.cyan)
                    action(session.localized("Activity"), "waveform.path.ecg", .activity, VelozColor.green)
                    action(session.localized("Scanner"), "camera.viewfinder", .scanner, VelozColor.blue)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 28)
        }
        .velozScreen()
        .navigationTitle(session.localized("Dashboard"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { MessagesLink() } }
        .refreshable { await session.refreshBoard() }
    }

    private var greeting: String {
        let first = session.displayName.split(separator: " ").first.map(String.init) ?? "Driver"
        return "\(first), \(session.localized("you're")) \(session.localized(session.duty.label).lowercased())"
    }

    private var dutyStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(DutyMode.allCases) { mode in
                    ChipButton(title: session.localized(mode.label), selected: session.duty == mode, tint: mode == .emergency ? VelozColor.red : VelozColor.cyan) {
                        session.setDuty(mode)
                    }
                }
            }
        }
        .contentMargins(.horizontal, 0, for: .scrollContent)
    }

    private var activeCard: some View {
        VelozCard(accent: session.activeTrip == nil ? VelozColor.hairline : VelozColor.cyan.opacity(0.45)) {
            if let trip = session.activeTrip {
                HStack {
                    LiveDot(color: VelozColor.green)
                    Text(session.localized("ACTIVE TRIP"))
                        .font(.caption2.weight(.heavy))
                        .tracking(1)
                        .foregroundStyle(VelozColor.green)
                    Spacer()
                    Text(session.localized(trip.status))
                        .font(.caption.weight(.heavy))
                        .foregroundStyle(VelozColor.cyan)
                }
                Text(trip.loadNumber)
                    .font(.title2.weight(.heavy))
                    .foregroundStyle(VelozColor.ink)
                    .padding(.top, 8)
                Text(trip.routeLabel)
                    .foregroundStyle(VelozColor.muted)
                RouteLine()
                    .padding(.vertical, 8)
                HStack {
                    GhostButton(title: session.localized("Open trip")) { router.tab = .trips }
                    VelozButton(title: session.localized("Navigate"), systemImage: "location.fill", tone: VelozColor.blue) {
                        openMaps(trip.deliveryCity, trip.deliveryState)
                    }
                }
            } else {
                Text(session.localized("No active shipment"))
                    .font(.title3.weight(.heavy))
                    .foregroundStyle(VelozColor.ink)
                Text(session.localized(session.offers.isEmpty ? "Published loads will land here when HQ writes a marketplace listing." : "\(session.offers.count) live offers are waiting on the board."))
                    .foregroundStyle(VelozColor.muted)
                    .padding(.top, 4)
                VelozButton(title: session.localized("Open loads"), systemImage: "truck.box") {
                    router.tab = .loads
                }
                .padding(.top, 8)
            }
        }
    }

    private var signalRow: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) {
                StatPill(label: session.localized("Offers"), value: "\(session.offers.count)", tone: VelozColor.cyan)
                StatPill(label: session.localized("Trips"), value: "\(session.trips.count)", tone: VelozColor.blue)
                StatPill(label: session.localized("Paid"), value: velozMoney(session.completedPayout), tone: VelozColor.green)
            }
            VStack(spacing: 10) {
                StatPill(label: session.localized("Offers"), value: "\(session.offers.count)", tone: VelozColor.cyan)
                StatPill(label: session.localized("Trips"), value: "\(session.trips.count)", tone: VelozColor.blue)
                StatPill(label: session.localized("Paid"), value: velozMoney(session.completedPayout), tone: VelozColor.green)
            }
        }
    }

    private func action(_ title: String, _ symbol: String, _ route: DriverRoute, _ tint: Color) -> some View {
        Button {
            VelozHaptic.tap()
            router.open(route)
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                Image(systemName: symbol)
                    .font(.headline)
                    .foregroundStyle(tint)
                    .frame(width: 34, height: 34)
                    .background(tint.opacity(0.16), in: RoundedRectangle(cornerRadius: 10))
                Text(title)
                    .font(.subheadline.weight(.heavy))
                    .foregroundStyle(VelozColor.ink)
            }
            .frame(maxWidth: .infinity, minHeight: 92, alignment: .leading)
            .padding(12)
            .background(VelozColor.glass, in: RoundedRectangle(cornerRadius: 18))
            .overlay { RoundedRectangle(cornerRadius: 18).strokeBorder(tint.opacity(0.28), lineWidth: 1) }
        }
        .buttonStyle(.plain)
    }
}

struct RouteLine: View {
    var body: some View {
        HStack(spacing: 8) {
            Circle().fill(VelozColor.green).frame(width: 10, height: 10)
            Rectangle()
                .fill(LinearGradient(colors: [VelozColor.green, VelozColor.blue, VelozColor.purple], startPoint: .leading, endPoint: .trailing))
                .frame(height: 3)
            Circle().fill(VelozColor.purple).frame(width: 10, height: 10)
        }
        .accessibilityHidden(true)
    }
}

func openMaps(_ city: String, _ state: String) {
    let query = "\(city), \(state)".addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
    guard let url = URL(string: "https://maps.apple.com/?q=\(query)") else { return }
    UIApplication.shared.open(url)
}
