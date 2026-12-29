import SwiftUI

struct LoadsView: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router
    @State private var cargo: CargoKind = .auto
    @State private var search = ""
    @State private var sort: LoadSort = .newest
    @State private var filter = "All"
    @State private var alert: String?

    private var filters: [String] {
        switch cargo {
        case .auto: ["All", "Hot", "Open", "Enclosed", "Low deadhead", "High RPM"]
        case .freight: ["All", "Flatbed", "Hotshot", "Reefer", "Hazmat", "Low deadhead", "High RPM"]
        case .equipment: ["All", "Skid", "Forklift", "Excavator", "Low deadhead", "High RPM"]
        }
    }

    private var visible: [MarketplaceOffer] {
        var rows = session.offers.filter { $0.cargo == cargo }
        let needle = search.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if !needle.isEmpty {
            rows = rows.filter {
                $0.routeLabel.lowercased().contains(needle) || $0.loadNumber.lowercased().contains(needle) || $0.commodity.lowercased().contains(needle)
            }
        }
        if filter == "Hot" { rows = rows.filter(\.hotDemand) }
        if filter == "Low deadhead" { rows = rows.filter { $0.deadhead <= 50 } }
        if filter == "High RPM" { rows = rows.filter { $0.rpm >= 2 } }
        if filter != "All" && filter != "Hot" && filter != "Low deadhead" && filter != "High RPM" {
            rows = rows.filter {
                $0.equipment.localizedCaseInsensitiveContains(filter) || $0.transportType.localizedCaseInsensitiveContains(filter)
            }
        }
        switch sort {
        case .newest: rows.sort { $0.updatedAt > $1.updatedAt }
        case .payout: rows.sort { $0.payout > $1.payout }
        case .rpm: rows.sort { $0.rpm > $1.rpm }
        case .deadhead: rows.sort { $0.deadhead < $1.deadhead }
        case .ai: rows.sort { $0.aiConfidence > $1.aiConfidence }
        }
        return rows
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ScreenHeader(eyebrow: session.localized("Marketplace"), title: session.localized("Available loads"), subtitle: session.localized("Published, visible, active, and not archived."))
                FieldBox(title: session.localized("Search city or load"), text: $search)
                HStack(spacing: 8) {
                    ForEach(CargoKind.allCases, id: \.self) { kind in
                        ChipButton(title: session.localized(kind.title), selected: cargo == kind, tint: kind == .freight ? VelozColor.cyan : kind == .equipment ? VelozColor.purple : VelozColor.blue) {
                            cargo = kind
                            filter = "All"
                        }
                    }
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(filters, id: \.self) { item in
                            ChipButton(title: session.localized(item), selected: filter == item) { filter = item }
                        }
                    }
                }
                HStack {
                    Text("\(visible.count) \(session.localized("showing"))")
                        .font(.caption.weight(.heavy))
                        .foregroundStyle(VelozColor.muted)
                    Spacer()
                    Menu {
                        ForEach(LoadSort.allCases) { item in
                            Button(session.localized(item.label)) { sort = item }
                        }
                    } label: {
                        Label(session.localized(sort.label), systemImage: "arrow.up.arrow.down")
                            .font(.caption.weight(.heavy))
                            .foregroundStyle(VelozColor.cyan)
                    }
                }
                if let marketplaceError = session.marketplaceError {
                    Text(marketplaceError)
                        .foregroundStyle(VelozColor.red)
                        .font(.subheadline.weight(.semibold))
                }
                if session.boardLoading && session.offers.isEmpty {
                    ProgressView().tint(VelozColor.cyan).frame(maxWidth: .infinity).padding(.top, 24)
                } else if visible.isEmpty {
                    VelozCard {
                        Text(session.localized(session.offers.isEmpty ? "No published loads yet" : "Nothing in this lane"))
                            .font(.headline.weight(.heavy))
                            .foregroundStyle(VelozColor.ink)
                        Text(session.localized("The board only reads marketplace listings with the four publication guards. HQ must write that document before a posted shipment appears."))
                            .foregroundStyle(VelozColor.muted)
                            .padding(.top, 6)
                    }
                } else {
                    ForEach(visible) { offer in
                        LoadCard(offer: offer, accepting: session.acceptingId == offer.id) {
                            router.open(.load(offer.id))
                        } accept: {
                            Task { await accept(offer) }
                        }
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 28)
        }
        .velozScreen()
        .navigationTitle(session.localized("Loads"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { MessagesLink() } }
        .refreshable { await session.refreshBoard() }
        .alert(session.localized("Accept failed"), isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil } })) {
            Button(session.localized("OK"), role: .cancel) {}
        } message: {
            Text(alert ?? "")
        }
    }

    private func accept(_ offer: MarketplaceOffer) async {
        do {
            try await session.accept(offer)
            router.tab = .trips
        } catch {
            alert = error.localizedDescription
        }
    }
}

struct LoadCard: View {
    @Environment(DriverSession.self) private var session
    var offer: MarketplaceOffer
    var accepting: Bool
    var view: () -> Void
    var accept: () -> Void

    var body: some View {
        let hot = offer.hotDemand
        let ai = offer.aiConfidence >= 90
        VelozCard(accent: hot ? VelozColor.red.opacity(0.55) : ai ? VelozColor.cyan.opacity(0.55) : VelozColor.hairline) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(offer.hasPayout ? velozMoney(offer.payout) : session.localized("Rate pending"))
                        .font(.largeTitle.weight(.heavy))
                        .foregroundStyle(VelozColor.ink)
                        .minimumScaleFactor(0.6)
                        .lineLimit(1)
                    Text(offer.routeLabel)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(VelozColor.muted)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 6) {
                    HStack(spacing: 5) {
                        LiveDot(color: VelozColor.green)
                        Text(session.localized("LIVE"))
                            .font(.caption2.weight(.heavy))
                            .foregroundStyle(VelozColor.green)
                    }
                    Text(offer.equipment)
                        .font(.caption2.weight(.heavy))
                        .foregroundStyle(VelozColor.cyan)
                    if hot {
                        Text(session.localized("HIGH DEMAND"))
                            .font(.caption2.weight(.heavy))
                            .foregroundStyle(VelozColor.red)
                    }
                }
            }
            RouteLine().padding(.vertical, 8)
            HStack(spacing: 8) {
                StatPill(label: session.localized("Profit"), value: offer.hasPayout ? velozMoney(offer.profit) : "—", tone: VelozColor.green)
                StatPill(label: session.localized("RPM"), value: offer.rpm > 0 ? String(format: "%.2f", offer.rpm) : "—", tone: VelozColor.blue)
                StatPill(label: session.localized("Deadhead"), value: "\(Int(offer.deadhead)) mi", tone: VelozColor.yellow)
            }
            Text(offer.commodity)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(VelozColor.ink)
                .padding(.top, 8)
            Text("\(Int(offer.miles)) mi • \(offer.transportType)")
                .font(.caption.weight(.semibold))
                .foregroundStyle(VelozColor.muted)
            HStack(spacing: 10) {
                GhostButton(title: session.localized("View details"), action: view)
                VelozButton(title: session.localized(accepting ? "Activating…" : "Accept load"), busy: accepting, action: accept)
            }
            .padding(.top, 8)
        }
    }
}

struct LoadDetailView: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router
    var shipmentId: String
    @State private var alert: String?

    private var offer: MarketplaceOffer? {
        session.offers.first { $0.id == shipmentId }
    }

    var body: some View {
        ScrollView {
            if let offer {
                VStack(alignment: .leading, spacing: 14) {
                    ScreenHeader(eyebrow: offer.loadNumber, title: offer.routeLabel, subtitle: offer.commodity)
                    VelozCard(accent: VelozColor.cyan.opacity(0.4)) {
                        HStack {
                            StatPill(label: session.localized("Payout"), value: offer.hasPayout ? velozMoney(offer.payout) : session.localized("Pending"), tone: VelozColor.green)
                            StatPill(label: session.localized("Miles"), value: "\(Int(offer.miles))", tone: VelozColor.blue)
                        }
                        if let weight = offer.weightLbs {
                            Text("\(Int(weight)) lbs • \(offer.equipment)")
                                .foregroundStyle(VelozColor.muted)
                                .padding(.top, 8)
                        }
                    }
                    VelozButton(title: session.localized("Navigate pickup"), systemImage: "location.fill") {
                        openMaps(offer.pickupCity, offer.pickupState)
                    }
                    VelozButton(title: session.localized(session.acceptingId == offer.id ? "Activating…" : "Accept load"), busy: session.acceptingId == offer.id) {
                        Task { await accept(offer) }
                    }
                }
                .padding(16)
            } else {
                Text(session.localized("This offer is no longer on the board."))
                    .foregroundStyle(VelozColor.muted)
                    .padding(20)
            }
        }
        .velozScreen()
        .navigationTitle(session.localized("Load"))
        .navigationBarTitleDisplayMode(.inline)
        .alert(session.localized("Accept failed"), isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil } })) {
            Button(session.localized("OK"), role: .cancel) {}
        } message: { Text(alert ?? "") }
    }

    private func accept(_ offer: MarketplaceOffer) async {
        do {
            try await session.accept(offer)
            router.tab = .trips
        } catch {
            alert = error.localizedDescription
        }
    }
}
