import SwiftUI

struct WalletView: View {
    @Environment(DriverSession.self) private var session
    @AppStorage("velozloads.payoutMethod") private var method = "None"
    @AppStorage("velozloads.payoutNickname") private var nickname = ""

    private let methods = ["ACH", "Zelle", "Cash App", "Direct Deposit"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ScreenHeader(eyebrow: session.localized("Settlements"), title: session.localized("Wallet"), subtitle: session.localized("Paid totals come only from completed trips that include a payout."))
                VelozCard(accent: VelozColor.green.opacity(0.4)) {
                    Text(session.localized("COMPLETED"))
                        .font(.caption2.weight(.heavy))
                        .tracking(1.2)
                        .foregroundStyle(VelozColor.muted)
                    Text(velozMoney(session.completedPayout))
                        .font(.largeTitle.weight(.heavy))
                        .foregroundStyle(VelozColor.green)
                    Text(session.localized(session.completedPayout == 0 ? "No completed payout on file." : "From assigned shipments marked delivered or completed."))
                        .foregroundStyle(VelozColor.muted)
                        .padding(.top, 4)
                }
                if let trip = session.activeTrip, trip.hasPayout {
                    StatPill(label: session.localized("Active offer pay"), value: velozMoney(trip.payout), tone: VelozColor.cyan)
                }
                Text(session.localized("PAYOUT METHOD"))
                    .font(.caption.weight(.heavy))
                    .tracking(1.1)
                    .foregroundStyle(VelozColor.muted)
                VelozCard {
                    Text(session.localized("Bank numbers are not stored on this iPhone."))
                        .font(.footnote)
                        .foregroundStyle(VelozColor.muted)
                    HStack(spacing: 8) {
                        ForEach(methods, id: \.self) { item in
                            ChipButton(title: item, selected: method == item) { method = item }
                        }
                    }
                    .padding(.top, 8)
                    FieldBox(title: session.localized("Nickname only"), text: $nickname)
                        .padding(.top, 8)
                }
                if session.trips.isEmpty {
                    Text(session.localized("Trip pay will list here after a shipment is assigned and completed."))
                        .foregroundStyle(VelozColor.muted)
                } else {
                    ForEach(session.trips) { trip in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(trip.loadNumber).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                                Text(session.localized(trip.status)).font(.caption).foregroundStyle(VelozColor.muted)
                            }
                            Spacer()
                            Text(trip.hasPayout ? velozMoney(trip.payout) : "—")
                                .font(.headline.weight(.heavy))
                                .foregroundStyle(VelozColor.ink)
                        }
                        .padding(.vertical, 6)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 28)
        }
        .velozScreen()
        .navigationTitle(session.localized("Wallet"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { MessagesLink() } }
    }
}
