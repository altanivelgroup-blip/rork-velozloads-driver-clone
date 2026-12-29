import SwiftUI

struct ProfileView: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router
    @State private var confirmDelete = false
    @State private var isDeleting = false
    @State private var deleteError: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                LanguageSelector()
                VelozCard {
                    HStack(spacing: 14) {
                        Text(initials)
                            .font(.title2.weight(.heavy))
                            .foregroundStyle(.white)
                            .frame(width: 64, height: 64)
                            .background(
                                LinearGradient(colors: [VelozColor.blueDark, VelozColor.blue, VelozColor.cyan], startPoint: .topLeading, endPoint: .bottomTrailing),
                                in: Circle()
                            )
                        VStack(alignment: .leading, spacing: 4) {
                            Text(session.displayName)
                                .font(.title3.weight(.heavy))
                                .foregroundStyle(VelozColor.ink)
                            Text("\(session.localized(session.carrierType)) • \(session.localized(session.cdlStatus)) • \(session.localized(session.transportType))")
                                .font(.caption)
                                .foregroundStyle(VelozColor.muted)
                            HStack(spacing: 6) {
                                LiveDot(color: VelozColor.green)
                                Text(session.localized(session.statusLabel).uppercased())
                                    .font(.caption2.weight(.heavy))
                                    .foregroundStyle(VelozColor.green)
                            }
                        }
                    }
                }
                Text(session.localized("DUTY"))
                    .font(.caption.weight(.heavy))
                    .tracking(1.1)
                    .foregroundStyle(VelozColor.muted)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 120), spacing: 8)], spacing: 8) {
                    ForEach(DutyMode.allCases) { mode in
                        ChipButton(title: session.localized(mode.label), selected: session.duty == mode, tint: mode == .emergency ? VelozColor.red : VelozColor.cyan) {
                            session.setDuty(mode)
                        }
                    }
                }
                VelozCard {
                    link(session.localized("VIN check"), "barcode.viewfinder", .vin)
                    link(session.localized("Documents"), "doc.text", .documents)
                    link(session.localized("Inspection"), "clipboard", .inspection)
                    link(session.localized("Maintenance"), "wrench.and.screwdriver", .maintenance)
                }
                Text(session.email)
                    .font(.footnote)
                    .foregroundStyle(VelozColor.muted)
                Button(session.localized("Sign out"), role: .destructive) {
                    session.signOut()
                }
                .font(.headline.weight(.heavy))
                .frame(maxWidth: .infinity, minHeight: 52)
                Button(session.localized("Delete account"), role: .destructive) {
                    confirmDelete = true
                }
                .font(.headline.weight(.heavy))
                .frame(maxWidth: .infinity, minHeight: 52)
                .disabled(isDeleting)
                if isDeleting {
                    Text(session.localized("Deleting account…"))
                        .font(.footnote)
                        .foregroundStyle(VelozColor.muted)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 28)
        }
        .velozScreen()
        .navigationTitle(session.localized("Profile"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { MessagesLink() } }
        .confirmationDialog(
            session.localized("Delete account?"),
            isPresented: $confirmDelete,
            titleVisibility: .visible
        ) {
            Button(session.localized("Delete"), role: .destructive) {
                Task { await deleteAccount() }
            }
            Button(session.localized("Cancel"), role: .cancel) {}
        } message: {
            Text(session.localized("This permanently removes your VelozOS account, driver profile, and sign-in. This cannot be undone."))
        }
        .alert(session.localized("Could not delete the account. Try again."), isPresented: .init(
            get: { deleteError != nil },
            set: { if !$0 { deleteError = nil } }
        )) {
            Button(session.localized("OK"), role: .cancel) {}
        }
    }

    private func deleteAccount() async {
        isDeleting = true
        defer { isDeleting = false }
        do {
            try await session.deleteAccount()
        } catch {
            deleteError = error.localizedDescription
        }
    }

    private var initials: String {
        let parts = session.displayName.split(separator: " ").prefix(2)
        let letters = parts.compactMap(\.first)
        return letters.isEmpty ? "VL" : String(letters).uppercased()
    }

    private func link(_ title: String, _ symbol: String, _ route: DriverRoute) -> some View {
        Button {
            router.open(route)
        } label: {
            HStack {
                Image(systemName: symbol).foregroundStyle(VelozColor.cyan)
                Text(title).font(.body.weight(.semibold)).foregroundStyle(VelozColor.ink)
                Spacer()
                Image(systemName: "chevron.right").foregroundStyle(VelozColor.muted)
            }
            .frame(minHeight: 44)
        }
        .buttonStyle(.plain)
    }
}
