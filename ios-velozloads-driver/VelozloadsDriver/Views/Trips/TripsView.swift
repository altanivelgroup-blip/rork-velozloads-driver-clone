import SwiftUI

struct TripsView: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router

    private let steps = ["Load Accepted", "En Route", "Pickup", "In Transit", "Delivered", "Completed"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ScreenHeader(eyebrow: session.localized("Assigned"), title: session.localized("Your trips"), subtitle: session.localized("Only shipments written to your driver ID."))
                if let tripsError = session.tripsError {
                    Text(tripsError).foregroundStyle(VelozColor.red).font(.subheadline.weight(.semibold))
                }
                if let trip = session.activeTrip {
                    VelozCard(accent: VelozColor.cyan.opacity(0.45)) {
                        HStack {
                            LiveDot(color: VelozColor.green)
                            Text(trip.loadNumber)
                                .font(.headline.weight(.heavy))
                                .foregroundStyle(VelozColor.ink)
                            Spacer()
                            Text(session.localized(trip.status))
                                .font(.caption.weight(.heavy))
                                .foregroundStyle(VelozColor.cyan)
                        }
                        Text(trip.routeLabel)
                            .foregroundStyle(VelozColor.muted)
                            .padding(.top, 6)
                        RouteLine().padding(.vertical, 8)
                        VStack(alignment: .leading, spacing: 10) {
                            ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
                                HStack(spacing: 10) {
                                    Image(systemName: index <= currentIndex(trip) ? "checkmark.circle.fill" : "circle")
                                        .foregroundStyle(index <= currentIndex(trip) ? VelozColor.green : VelozColor.muted)
                                    Text(session.localized(step))
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(index == currentIndex(trip) ? VelozColor.ink : VelozColor.muted)
                                }
                            }
                        }
                        HStack(spacing: 10) {
                            GhostButton(title: session.localized("Timeline")) { router.open(.timeline(trip.id)) }
                            GhostButton(title: session.localized("BOL")) { router.open(.bol(trip.id)) }
                        }
                        .padding(.top, 8)
                        VelozButton(title: session.localized("Navigate delivery"), systemImage: "location.fill") {
                            openMaps(trip.deliveryCity, trip.deliveryState)
                        }
                    }
                } else {
                    VelozCard {
                        Text(session.localized("No assigned trip"))
                            .font(.title3.weight(.heavy))
                            .foregroundStyle(VelozColor.ink)
                        Text(session.localized("Accepting a marketplace load does not assign it here until the backend writes your driver ID on the shipment."))
                            .foregroundStyle(VelozColor.muted)
                            .padding(.top, 6)
                    }
                }
                if session.activeTrip != nil || !session.backhaulRecommendations.isEmpty || session.backhaulLoading || session.backhaulError != nil {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(session.localized("AI Backhaul Planning"))
                            .font(.headline.weight(.heavy))
                            .foregroundStyle(VelozColor.cyan)
                        VelozCard(accent: VelozColor.cyan.opacity(0.4)) {
                            Text(session.localized("Planned options for after this delivery. You decide whether to accept a load."))
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(VelozColor.ink)
                            Text(session.localized("Deadhead is an estimated city-to-city route, not truck navigation."))
                                .font(.footnote)
                                .foregroundStyle(VelozColor.muted)
                                .padding(.top, 4)
                            if session.backhaulLoading {
                                Text(session.localized("Finding nearby reloads…"))
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(VelozColor.muted)
                                    .padding(.top, 8)
                            }
                            if let error = session.backhaulError {
                                Text(session.localized(error))
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(VelozColor.red)
                                    .padding(.top, 8)
                            }
                        }
                        if !session.backhaulLoading && session.backhaulError == nil && session.backhaulRecommendations.isEmpty {
                            VelozCard {
                                Text(session.localized("No matching reloads are available near this delivery yet."))
                                    .font(.subheadline)
                                    .foregroundStyle(VelozColor.muted)
                            }
                        }
                        ForEach(session.backhaulRecommendations) { load in
                            VelozCard(accent: VelozColor.cyan.opacity(0.35)) {
                                Text("\(session.localized("PLANNED RELOAD")) • \(load.loadNumber)")
                                    .font(.caption.weight(.heavy))
                                    .tracking(0.8)
                                    .foregroundStyle(VelozColor.cyan)
                                Text(load.routeLabel)
                                    .font(.headline.weight(.heavy))
                                    .foregroundStyle(VelozColor.ink)
                                    .padding(.top, 5)
                                Text("$\(load.payout, specifier: "%.0f") • $\(load.rpm, specifier: "%.2f")/mi • \(load.miles, specifier: "%.0f") mi")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(VelozColor.muted)
                                    .padding(.top, 4)
                                Text("\(load.deadheadEstimateMiles, specifier: "%.0f") mi \(session.localized("estimated city-to-city deadhead"))")
                                    .font(.footnote.weight(.heavy))
                                    .foregroundStyle(VelozColor.cyan)
                                    .padding(.top, 3)
                                if !load.reason.isEmpty {
                                    Text(session.localized(load.reason))
                                        .font(.footnote)
                                        .foregroundStyle(VelozColor.muted)
                                        .padding(.top, 4)
                                }
                            }
                        }
                    }
                }
                if session.trips.count > 1 {
                    Text(session.localized("HISTORY"))
                        .font(.caption.weight(.heavy))
                        .tracking(1.1)
                        .foregroundStyle(VelozColor.muted)
                    ForEach(session.trips.filter { $0.id != session.activeTrip?.id }) { trip in
                        VelozCard {
                            Text(trip.loadNumber).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                            Text(trip.routeLabel).foregroundStyle(VelozColor.muted)
                            Text(session.localized(trip.status)).font(.caption.weight(.heavy)).foregroundStyle(VelozColor.cyan)
                        }
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 28)
        }
        .velozScreen()
        .navigationTitle(session.localized("Trips"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { MessagesLink() } }
        .refreshable { await session.refreshBoard() }
    }

    private func currentIndex(_ trip: AssignedTrip) -> Int {
        let key = trip.status.lowercased()
        if key.contains("complete") { return 5 }
        if key.contains("deliver") { return 4 }
        if key.contains("transit") { return 3 }
        if key.contains("pickup") { return 2 }
        if key.contains("route") { return 1 }
        return 0
    }
}

struct TimelineView: View {
    @Environment(DriverSession.self) private var session
    var shipmentId: String

    private var trip: AssignedTrip? { session.trips.first { $0.id == shipmentId } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(trip?.loadNumber ?? "Shipment")
                    .font(.title2.weight(.heavy))
                    .foregroundStyle(VelozColor.ink)
                Text(trip?.routeLabel ?? session.localized("This trip is not on your assigned list."))
                    .foregroundStyle(VelozColor.muted)
                if let trip {
                    VelozCard {
                        Text(session.localized("Status")).font(.caption.weight(.heavy)).foregroundStyle(VelozColor.muted)
                        Text(session.localized(trip.status)).font(.title3.weight(.heavy)).foregroundStyle(VelozColor.cyan)
                        Text(trip.updatedAt.formatted(date: .abbreviated, time: .shortened))
                            .font(.caption)
                            .foregroundStyle(VelozColor.muted)
                    }
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("Timeline"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct BOLView: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router
    var shipmentId: String

    private var trip: AssignedTrip? { session.trips.first { $0.id == shipmentId } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(session.localized("Bill of lading"))
                    .font(.title2.weight(.heavy))
                    .foregroundStyle(VelozColor.ink)
                VelozCard {
                    row(session.localized("Load"), trip?.loadNumber ?? shipmentId)
                    row(session.localized("Pickup"), trip.map { "\($0.pickupCity), \($0.pickupState)" } ?? "—")
                    row(session.localized("Delivery"), trip.map { "\($0.deliveryCity), \($0.deliveryState)" } ?? "—")
                    row(session.localized("Commodity"), trip?.commodity ?? "—")
                    row(session.localized("Equipment"), trip?.equipment ?? "—")
                }
                Text(session.localized("Photos stay on this iPhone until HQ storage is connected. They are not marked uploaded."))
                    .font(.footnote)
                    .foregroundStyle(VelozColor.muted)
                VelozButton(title: session.localized("Scan document"), systemImage: "camera.viewfinder") {
                    router.open(.scanner)
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("BOL"))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func row(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label).foregroundStyle(VelozColor.muted)
            Spacer()
            Text(value).font(.subheadline.weight(.semibold)).foregroundStyle(VelozColor.ink)
        }
        .padding(.vertical, 4)
    }
}
