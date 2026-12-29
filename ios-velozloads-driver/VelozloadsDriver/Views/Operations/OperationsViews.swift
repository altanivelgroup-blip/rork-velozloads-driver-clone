import SwiftUI
import AVFoundation
import Photos

struct MessagesView: View {
    @Environment(DriverSession.self) private var session
    @Environment(DriverRouter.self) private var router

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                ScreenHeader(eyebrow: session.localized("Dispatch"), title: session.localized("Messages"), subtitle: session.localized("Threads you already belong to."))
                if session.conversations.isEmpty {
                    VelozCard {
                        Text(session.localized("No conversations yet"))
                            .font(.headline.weight(.heavy))
                            .foregroundStyle(VelozColor.ink)
                        Text(session.localized("HQ threads appear when you are a participant. This screen does not invent messages."))
                            .foregroundStyle(VelozColor.muted)
                    }
                } else {
                    ForEach(session.conversations) { thread in
                        Button { router.open(.thread(thread.id)) } label: {
                            VelozCard {
                                Text(thread.title).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                                Text(thread.preview).lineLimit(2).foregroundStyle(VelozColor.muted)
                                Text(session.localized(thread.scope).uppercased())
                                    .font(.caption2.weight(.heavy))
                                    .foregroundStyle(VelozColor.cyan)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("Messages"))
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await session.refreshBoard() }
    }
}

struct ThreadView: View {
    @Environment(DriverSession.self) private var session
    var conversationId: String
    @State private var messages: [ChatMessage] = []
    @State private var draft = ""
    @State private var error: String?
    @State private var busy = false

    private var thread: ConversationThread? { session.conversations.first { $0.id == conversationId } }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if let error {
                        Text(error).foregroundStyle(VelozColor.red).font(.footnote.weight(.semibold))
                    }
                    ForEach(messages) { message in
                        VStack(alignment: message.isMine ? .trailing : .leading, spacing: 4) {
                            Text(message.senderName).font(.caption2.weight(.heavy)).foregroundStyle(VelozColor.muted)
                            Text(message.text)
                                .font(.body)
                                .foregroundStyle(VelozColor.ink)
                                .padding(12)
                                .background(message.isMine ? VelozColor.blue.opacity(0.35) : VelozColor.steel, in: RoundedRectangle(cornerRadius: 16))
                        }
                        .frame(maxWidth: .infinity, alignment: message.isMine ? .trailing : .leading)
                    }
                }
                .padding(16)
            }
            HStack(spacing: 8) {
                TextField(session.localized(thread?.scope == "shipper" ? "Message Shipper" : "Message HQ"), text: $draft)
                    .padding(12)
                    .background(VelozColor.steel, in: RoundedRectangle(cornerRadius: 14))
                    .foregroundStyle(VelozColor.ink)
                Button(session.localized("Send")) { Task { await send() } }
                    .font(.headline.weight(.heavy))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 44)
                    .background(VelozColor.blue, in: Capsule())
                    .disabled(busy || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .padding(12)
        }
        .velozScreen()
        .navigationTitle(thread?.title ?? session.localized("Thread"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func load() async {
        do {
            messages = try await session.messages(for: conversationId)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func send() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let thread, !text.isEmpty else { return }
        busy = true
        defer { busy = false }
        do {
            try await session.send(text: text, to: thread)
            draft = ""
            await load()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct DocumentsView: View {
    @Environment(DriverSession.self) private var session

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                ScreenHeader(eyebrow: session.localized("Compliance"), title: session.localized("Documents"), subtitle: session.localized("Files stored on your driver record."))
                if session.documents.isEmpty {
                    Text(session.localized("No documents on file yet."))
                        .foregroundStyle(VelozColor.muted)
                } else {
                    ForEach(session.documents) { doc in
                        VelozCard {
                            Text(doc.docType).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                            Text(session.localized(doc.status)).foregroundStyle(VelozColor.cyan)
                            if let expires = doc.expires {
                                Text("\(session.localized("Expires")) \(expires)").font(.caption).foregroundStyle(VelozColor.muted)
                            }
                        }
                    }
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("Documents"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct InspectionView: View {
    @Environment(DriverSession.self) private var session
    @State private var checks: [InspectionCheck] = InspectionView.starter

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                ScreenHeader(eyebrow: session.localized("Pre-trip"), title: session.localized("Inspection"), subtitle: "\(session.localized("Saved on this iPhone for")) \(session.displayName).")
                ForEach($checks) { $check in
                    Button {
                        check.passed.toggle()
                        save()
                    } label: {
                        HStack {
                            Image(systemName: check.passed ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(check.passed ? VelozColor.green : VelozColor.muted)
                            Text(session.localized(check.title)).foregroundStyle(VelozColor.ink)
                            Spacer()
                        }
                        .frame(minHeight: 48)
                    }
                    .buttonStyle(.plain)
                }
                let markedCount = checks.filter(\.passed).count
                let summary = checks.allSatisfy(\.passed)
                    ? session.localized("All items marked. This does not clear a dispatcher hold.")
                    : session.language == .spanish
                        ? "\(markedCount) de \(checks.count) marcados."
                        : "\(markedCount) of \(checks.count) marked."
                Text(summary)
                    .foregroundStyle(VelozColor.muted)
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("Inspection"))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { load() }
    }

    private func load() {
        guard let data = UserDefaults.standard.data(forKey: key),
              let saved = try? JSONDecoder().decode([InspectionCheck].self, from: data) else { return }
        checks = saved
    }

    private func save() {
        if let data = try? JSONEncoder().encode(checks) {
            UserDefaults.standard.set(data, forKey: key)
        }
    }

    private var key: String { "velozloads.inspection.v1.\(session.uid)" }

    static let starter: [InspectionCheck] = [
        .init(id: "lights", title: "Lights and reflectors", passed: false),
        .init(id: "tires", title: "Tires and wheels", passed: false),
        .init(id: "brakes", title: "Brakes and air", passed: false),
        .init(id: "coupling", title: "Coupling and kingpin", passed: false),
        .init(id: "cargo", title: "Cargo securement", passed: false),
        .init(id: "docs", title: "Documents and permits", passed: false)
    ]
}

struct MaintenanceView: View {
    @Environment(DriverSession.self) private var session
    @State private var title = ""
    @State private var detail = ""
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                ScreenHeader(eyebrow: session.localized("Equipment"), title: session.localized("Maintenance"), subtitle: session.localized("Reminders tied to your driver ID."))
                if let error {
                    Text(error).foregroundStyle(VelozColor.red)
                }
                if session.maintenance.isEmpty {
                    Text(session.localized("No open reminders.")).foregroundStyle(VelozColor.muted)
                } else {
                    ForEach(session.maintenance) { item in
                        VelozCard {
                            Text(item.title).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                            Text(item.detail).foregroundStyle(VelozColor.muted)
                            Text(session.localized(item.status).uppercased()).font(.caption2.weight(.heavy)).foregroundStyle(VelozColor.amber)
                        }
                    }
                }
                VelozCard {
                    FieldBox(title: session.localized("Service title"), text: $title)
                    FieldBox(title: session.localized("Notes"), text: $detail)
                    VelozButton(title: session.localized("Add reminder")) {
                        Task { await add() }
                    }
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("Maintenance"))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func add() async {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        do {
            try await session.addMaintenance(title: trimmed, detail: detail)
            title = ""
            detail = ""
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct WeatherView: View {
    @Environment(DriverSession.self) private var session
    @State private var reports: [CorridorWeather] = []
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                ScreenHeader(eyebrow: session.localized("Corridor"), title: session.localized("Weather"), subtitle: session.activeTrip?.routeLabel ?? session.localized("Needs an assigned trip."))
                if loading { ProgressView().tint(VelozColor.cyan) }
                if let error { Text(error).foregroundStyle(VelozColor.yellow) }
                ForEach(reports, id: \.place) { report in
                    VelozCard(accent: VelozColor.cyan.opacity(0.35)) {
                        Text(report.place).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                        Text(report.temperature).font(.largeTitle.weight(.heavy)).foregroundStyle(VelozColor.cyan)
                        Text("\(report.summary) • \(session.localized("wind")) \(report.wind)").foregroundStyle(VelozColor.muted)
                    }
                }
                if let risk = session.activeTrip?.weatherRisk {
                    Text("\(session.localized("Shipment risk flag:")) \(session.localized(risk))")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(VelozColor.muted)
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("Weather"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        do {
            reports = try await session.weather(for: session.activeTrip)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct VINView: View {
    @Environment(DriverSession.self) private var session
    @State private var vin = ""
    @State private var verdict = "Enter a 17-character VIN."

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ScreenHeader(eyebrow: session.localized("Unit check"), title: "VIN", subtitle: session.localized("Local check digit only. It does not mark the unit verified with HQ."))
                FieldBox(title: "VIN", text: $vin)
                    .textInputAutocapitalization(.characters)
                Text(session.localized(verdict))
                    .font(.headline.weight(.semibold))
                    .foregroundStyle(verdict.contains("matches") ? VelozColor.green : VelozColor.yellow)
                VelozButton(title: session.localized("Check digit")) {
                    verdict = VINCheck.verdict(for: vin)
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle("VIN")
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct ActivityView: View {
    @Environment(DriverSession.self) private var session

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                ScreenHeader(eyebrow: session.localized("Feed"), title: session.localized("Activity"), subtitle: session.localized("Built from your trips and emergency cases. Nothing is invented."))
                if session.trips.isEmpty && session.emergencies.isEmpty {
                    Text(session.localized("No operational events yet.")).foregroundStyle(VelozColor.muted)
                }
                ForEach(session.emergencies) { item in
                    VelozCard(accent: VelozColor.red.opacity(0.35)) {
                        Text(session.localized(item.issueType)).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                        Text(item.createdAt.formatted(date: .abbreviated, time: .shortened)).foregroundStyle(VelozColor.muted)
                    }
                }
                ForEach(session.trips) { trip in
                    VelozCard {
                        Text(trip.loadNumber).font(.headline.weight(.heavy)).foregroundStyle(VelozColor.ink)
                        Text("\(session.localized(trip.status)) • \(trip.routeLabel)").foregroundStyle(VelozColor.muted)
                    }
                }
            }
            .padding(16)
        }
        .velozScreen()
        .navigationTitle(session.localized("Activity"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct ScannerView: View {
    @Environment(DriverSession.self) private var session
    @State private var camera = EvidenceCamera()
    @State private var savedNote: String?

    var body: some View {
        VStack(spacing: 16) {
            Group {
                if camera.permission == .denied {
                    denied
                } else if !camera.hasDevice {
                    empty
                } else {
                    Color.black
                        .frame(maxWidth: .infinity)
                        .frame(height: 360)
                        .overlay {
                            CameraPreview(session: camera.session)
                                .allowsHitTesting(false)
                        }
                        .clipShape(RoundedRectangle(cornerRadius: 20))
                }
            }
            .padding(.horizontal, 16)
            if let image = camera.lastImage {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxHeight: 120)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
            }
            if let savedNote {
                Text(savedNote).font(.footnote).foregroundStyle(VelozColor.muted)
            }
            VelozButton(title: session.localized("Capture"), systemImage: "camera") {
                camera.capture()
            }
            .padding(.horizontal, 16)
            .disabled(camera.permission != .allowed || !camera.hasDevice)
            GhostButton(title: session.localized("Save to Photos")) {
                save()
            }
            .padding(.horizontal, 16)
            Spacer()
        }
        .velozScreen()
        .navigationTitle(session.localized("Scanner"))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { camera.start() }
        .onDisappear { camera.stop() }
    }

    private var denied: some View {
        VelozCard(accent: VelozColor.red.opacity(0.4)) {
            Text(session.localized("Camera access is off"))
                .font(.headline.weight(.heavy))
                .foregroundStyle(VelozColor.ink)
            Text(session.localized("Turn it on in Settings to scan a BOL or VIN plate."))
                .foregroundStyle(VelozColor.muted)
            Button(session.localized("Open Settings")) {
                if let url = URL(string: UIApplication.openSettingsURLString) {
                    UIApplication.shared.open(url)
                }
            }
            .frame(minHeight: 44)
        }
        .padding(.top, 40)
    }

    private var empty: some View {
        VelozCard {
            Text(session.localized("No camera found"))
                .font(.headline.weight(.heavy))
                .foregroundStyle(VelozColor.ink)
            Text(session.localized("Connect a camera and try again."))
                .foregroundStyle(VelozColor.muted)
        }
        .padding(.top, 40)
    }

    private func save() {
        guard let image = camera.lastImage else {
            savedNote = session.localized("Capture a photo first.")
            return
        }
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                Task { @MainActor in savedNote = "Photo library add access is off." }
                return
            }
            PHPhotoLibrary.shared().performChanges {
                PHAssetChangeRequest.creationRequestForAsset(from: image)
            } completionHandler: { success, _ in
                Task { @MainActor in
                    savedNote = success ? "Saved to Photos. Not uploaded to HQ." : "Could not save the photo."
                }
            }
        }
    }
}

@Observable
final class EvidenceCamera: NSObject, AVCapturePhotoCaptureDelegate {
    let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    private let queue = DispatchQueue(label: "veloz.camera")
    var permission: CameraPermission = .unknown
    var hasDevice = true
    var lastImage: UIImage?

    func start() {
        AVCaptureDevice.requestAccess(for: .video) { granted in
            Task { @MainActor in
                self.permission = granted ? .allowed : .denied
                guard granted else { return }
                self.configure()
            }
        }
    }

    func stop() {
        queue.async { [session] in
            if session.isRunning { session.stopRunning() }
        }
    }

    func capture() {
        let settings = AVCapturePhotoSettings()
        guard output.connection(with: .video)?.isActive == true else { return }
        output.capturePhoto(with: settings, delegate: self)
    }

    nonisolated func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        guard let data = photo.fileDataRepresentation(), let image = UIImage(data: data) else { return }
        Task { @MainActor in
            self.lastImage = image
        }
    }

    private func configure() {
        queue.async { [session, output] in
            session.beginConfiguration()
            session.inputs.forEach { session.removeInput($0) }
            var types: [AVCaptureDevice.DeviceType] = [.builtInWideAngleCamera]
            if #available(iOS 17.0, *) { types.append(.external) }
            let device = AVCaptureDevice.DiscoverySession(deviceTypes: types, mediaType: .video, position: .unspecified).devices.first
            guard let device, let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) else {
                session.commitConfiguration()
                Task { @MainActor in self.hasDevice = false }
                return
            }
            session.addInput(input)
            if session.canAddOutput(output) { session.addOutput(output) }
            session.commitConfiguration()
            session.startRunning()
            Task { @MainActor in self.hasDevice = true }
        }
    }
}

enum CameraPermission { case unknown, allowed, denied }

struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> PreviewHost {
        let view = PreviewHost()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewHost, context: Context) {
        uiView.previewLayer.session = session
    }
}

final class PreviewHost: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
}
