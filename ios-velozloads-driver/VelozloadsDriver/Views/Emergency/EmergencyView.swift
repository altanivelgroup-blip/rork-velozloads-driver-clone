import SwiftUI

struct EmergencyView: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router
    @State private var busy = false
    @State private var error: String?

    private let issues = ["Breakdown", "Accident", "Medical", "Cargo", "Other"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ScreenHeader(eyebrow: session.localized("Emergency command"), title: "SOS", subtitle: session.localized("Opens a case HQ can see. It does not charge a card."))
                if let error {
                    Text(error).foregroundStyle(VelozColor.red).font(.subheadline.weight(.semibold))
                }
                VelozCard(accent: VelozColor.red.opacity(0.5)) {
                    Text(session.localized("Activation fee stays authorization pending until payment is actually connected."))
                        .foregroundStyle(VelozColor.muted)
                    VelozButton(title: session.localized(busy ? "Opening…" : "Press SOS"), systemImage: "lifepreserver", tone: VelozColor.red, busy: busy) {
                        Task { await start("SOS Pressed") }
                    }
                    .padding(.top, 10)
                }
                Text(session.localized("ISSUE"))
                    .font(.caption.weight(.heavy))
                    .tracking(1.1)
                    .foregroundStyle(VelozColor.muted)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 10)], spacing: 10) {
                    ForEach(issues, id: \.self) { issue in
                        Button(session.localized(issue)) { Task { await start(issue) } }
                            .font(.subheadline.weight(.heavy))
                            .foregroundStyle(VelozColor.ink)
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .background(VelozColor.steel, in: RoundedRectangle(cornerRadius: 14))
                    }
                }
                if !session.emergencies.isEmpty {
                    Text(session.localized("CASES"))
                        .font(.caption.weight(.heavy))
                        .tracking(1.1)
                        .foregroundStyle(VelozColor.muted)
                    ForEach(session.emergencies) { item in
                        Button {
                            router.open(.emergencyCase(item.id))
                        } label: {
                            VelozCard(accent: item.isOpen ? VelozColor.red.opacity(0.45) : VelozColor.hairline) {
                                HStack {
                                    Text(item.issueType).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                                    Spacer()
                                    Text(item.status.uppercased())
                                        .font(.caption2.weight(.heavy))
                                        .foregroundStyle(item.isOpen ? VelozColor.red : VelozColor.green)
                                }
                                Text(item.createdAt.formatted(date: .abbreviated, time: .shortened))
                                    .font(.caption)
                                    .foregroundStyle(VelozColor.muted)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 28)
        }
        .velozScreen()
        .navigationTitle(session.localized("Emergency"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { MessagesLink() } }
        .refreshable { await session.refreshBoard() }
    }

    private func start(_ issue: String) async {
        error = nil
        busy = true
        defer { busy = false }
        do {
            let id = try await session.triggerSOS(issue: issue)
            router.open(.emergencyCase(id))
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct EmergencyCaseView: View {
    @Environment(DriverSession.self) private var session
    var caseId: String
    @State private var notes: [TimelineNote] = []

    private var item: EmergencyCase? { session.emergencies.first { $0.id == caseId } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(session.localized(item?.issueType ?? "Emergency"))
                    .font(.title2.weight(.heavy))
                    .foregroundStyle(VelozColor.ink)
                VelozCard(accent: VelozColor.red.opacity(0.4)) {
                    row(session.localized("Status"), session.localized(item?.status ?? "open"))
                    row(session.localized("Severity"), session.localized(item?.severity ?? "high"))
                    row(session.localized("Payment"), session.localized((item?.paymentStatus ?? "authorization_pending").replacingOccurrences(of: "_", with: " ")))
                    if let load = item?.loadNumber {
                        row(session.localized("Load"), load)
                    }
                }
                Text(session.localized("TIMELINE"))
                    .font(.caption.weight(.heavy))
                    .tracking(1.1)
                    .foregroundStyle(VelozColor.muted)
                if notes.isEmpty {
                    Text(session.localized("Waiting for the incident timeline."))
                        .foregroundStyle(VelozColor.muted)
                } else {
                    ForEach(notes) { note in
                        VelozCard {
                            Text(note.label).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                            Text(note.detail).foregroundStyle(VelozColor.muted)
                        }
                    }
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("Case"))
        .navigationBarTitleDisplayMode(.inline)
        .task { notes = await session.timeline(for: caseId) }
    }

    private func row(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label).foregroundStyle(VelozColor.muted)
            Spacer()
            Text(value).font(.subheadline.weight(.semibold)).foregroundStyle(VelozColor.ink)
        }
    }
}
