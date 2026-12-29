import Foundation
import Observation

enum DriverLanguage: String, CaseIterable {
    case english = "en"
    case spanish = "es"

    var label: String { self == .english ? "English" : "Español" }
}

@Observable
final class DriverSession {
    enum Phase { case booting, signedOut, signedIn }

    var language: DriverLanguage {
        didSet { UserDefaults.standard.set(language.rawValue, forKey: "velozloads.language.v1") }
    }
    var phase: Phase = .booting
    var email = ""
    var uid = ""
    var displayName = "Driver"
    var carrierType = "Owner Operator"
    var cdlStatus = "Non-CDL"
    var transportType = "Open"
    var statusLabel = "active"
    var phone: String?
    var offers: [MarketplaceOffer] = []
    var trips: [AssignedTrip] = []
    var backhaulRecommendations: [DriverBackhaulRecommendation] = []
    var backhaulError: String?
    var backhaulLoading = false
    var emergencies: [EmergencyCase] = []
    var conversations: [ConversationThread] = []
    var documents: [DriverDocument] = []
    var maintenance: [MaintenanceItem] = []
    var duty: DutyMode = .available
    var marketplaceError: String?
    var tripsError: String?
    var boardLoading = false
    var acceptingId: String?
    var banner: String?
    var currentShipmentId: String?
    private var idToken = ""
    private var refreshToken = ""
    private var tokenExpiry = Date.distantPast
    private var didRestore = false

    init() {
        language = DriverLanguage(rawValue: UserDefaults.standard.string(forKey: "velozloads.language.v1") ?? "") ?? .english
    }

    func localized(_ english: String) -> String {
        guard language == .spanish else { return english }
        return Self.spanish[english] ?? english
    }

    var activeTrip: AssignedTrip? {
        if let currentShipmentId, let match = trips.first(where: { $0.id == currentShipmentId && !$0.isComplete }) {
            return match
        }
        return trips.first { !$0.isComplete }
    }

    var openEmergency: EmergencyCase? {
        emergencies.first { $0.isOpen }
    }

    var completedPayout: Double {
        trips.filter(\.isComplete).filter(\.hasPayout).reduce(0) { $0 + $1.payout }
    }

    func restore() async {
        guard !didRestore else { return }
        didRestore = true
        guard let stored = KeychainStore.get(account: "refreshToken") else {
            phase = .signedOut
            return
        }
        do {
            try await adopt(try await VelozBackend.refresh(stored))
            phase = .signedIn
            await refreshBoard()
        } catch {
            phase = .signedOut
        }
    }

    func signIn(email: String, password: String) async throws {
        let session = try await VelozBackend.signIn(email: email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), password: password)
        try await adopt(session)
        phase = .signedIn
        await refreshBoard()
    }

    func signUp(email: String, password: String, displayName: String, cdl: String, transport: String, carrier: String, trucks: Int, trailers: Int) async throws {
        let normalized = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let session = try await VelozBackend.signUp(email: normalized, password: password, displayName: displayName)
        try await adopt(session)
        await VelozBackend.writePilotProfile(
            token: idToken,
            uid: uid,
            email: normalized,
            displayName: displayName,
            cdl: cdl,
            transport: transport,
            carrier: carrier,
            trucks: trucks,
            trailers: trailers
        )
        self.displayName = displayName.isEmpty ? self.displayName : displayName
        cdlStatus = cdl
        transportType = transport
        carrierType = carrier
        phase = .signedIn
        await refreshBoard()
    }

    func sendReset(email: String) async throws {
        try await VelozBackend.sendReset(email: email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
    }

    /// Permanently removes the driver profile document and the Firebase Identity account.
    func deleteAccount() async throws {
        try await ensureToken()
        await VelozBackend.deleteProfile(token: idToken, uid: uid)
        try await VelozBackend.deleteAccount(idToken: idToken)
        signOut()
    }

    func signOut() {
        KeychainStore.remove(account: "refreshToken")
        idToken = ""
        refreshToken = ""
        uid = ""
        offers = []
        trips = []
        backhaulRecommendations = []
        backhaulError = nil
        emergencies = []
        conversations = []
        phase = .signedOut
    }

    func setDuty(_ mode: DutyMode) {
        duty = mode
        UserDefaults.standard.set(mode.rawValue, forKey: dutyKey)
    }

    func refreshBoard() async {
        guard phase == .signedIn else { return }
        boardLoading = true
        defer { boardLoading = false }
        do {
            try await ensureToken()
            offers = try await VelozBackend.fetchOffers(token: idToken)
            marketplaceError = nil
        } catch {
            marketplaceError = error.localizedDescription
        }
        do {
            try await ensureToken()
            trips = try await VelozBackend.fetchTrips(token: idToken, uid: uid)
            tripsError = nil
        } catch {
            tripsError = error.localizedDescription
        }
        if let planningTrip = activeTrip ?? trips.first {
            backhaulLoading = true
            do {
                try await ensureToken()
                backhaulRecommendations = try await VelozBackend.fetchBackhaul(token: idToken, shipmentId: planningTrip.id)
                backhaulError = nil
            } catch {
                backhaulRecommendations = []
                backhaulError = error.localizedDescription
            }
            backhaulLoading = false
        } else {
            backhaulRecommendations = []
            backhaulError = nil
            backhaulLoading = false
        }
        emergencies = (try? await VelozBackend.fetchEmergencies(token: idToken, uid: uid)) ?? emergencies
        conversations = (try? await VelozBackend.fetchConversations(token: idToken, uid: uid)) ?? conversations
        documents = (try? await VelozBackend.fetchDocuments(token: idToken, uid: uid)) ?? documents
        maintenance = (try? await VelozBackend.fetchMaintenance(token: idToken, uid: uid)) ?? maintenance
    }

    func accept(_ offer: MarketplaceOffer) async throws {
        acceptingId = offer.id
        defer { acceptingId = nil }
        try await ensureToken()
        try await VelozBackend.accept(token: idToken, shipmentId: offer.id)
        offers.removeAll { $0.id == offer.id }
        VelozHaptic.success()
        await refreshBoard()
        if activeTrip == nil {
            banner = "Accepted. Trips updates when dispatch writes this load to your driver ID."
        }
    }

    func triggerSOS(issue: String) async throws -> String {
        try await ensureToken()
        let id = try await VelozBackend.createEmergency(
            token: idToken,
            uid: uid,
            issue: issue,
            shipmentId: activeTrip?.id,
            loadNumber: activeTrip?.loadNumber,
            phone: phone
        )
        duty = .emergency
        await refreshBoard()
        return id
    }

    func timeline(for sosId: String) async -> [TimelineNote] {
        try? await ensureToken()
        return (try? await VelozBackend.fetchTimeline(token: idToken, sosId: sosId)) ?? []
    }

    func messages(for conversationId: String) async throws -> [ChatMessage] {
        try await ensureToken()
        return try await VelozBackend.fetchMessages(token: idToken, conversationId: conversationId, uid: uid)
    }

    func send(text: String, to thread: ConversationThread) async throws {
        try await ensureToken()
        try await VelozBackend.sendMessage(
            token: idToken,
            conversationId: thread.id,
            uid: uid,
            name: displayName,
            text: text,
            emergency: thread.scope.localizedCaseInsensitiveContains("emergency") || thread.id.hasPrefix("emergency-")
        )
    }

    func addMaintenance(title: String, detail: String) async throws {
        try await ensureToken()
        try await VelozBackend.addMaintenance(token: idToken, uid: uid, title: title, detail: detail)
        maintenance = (try? await VelozBackend.fetchMaintenance(token: idToken, uid: uid)) ?? maintenance
    }

    func weather(for trip: AssignedTrip?) async throws -> [CorridorWeather] {
        guard let trip else { throw VelozFailure(message: "Accept a load to see corridor weather.") }
        async let pickup = VelozBackend.fetchWeather(city: trip.pickupCity, state: trip.pickupState)
        async let delivery = VelozBackend.fetchWeather(city: trip.deliveryCity, state: trip.deliveryState)
        return try await [pickup, delivery]
    }

    private var dutyKey: String { "velozloads.dutyMode.v1.\(uid)" }

    private static let spanish: [String: String] = [
        "Welcome back, driver": "Te damos la bienvenida, conductor",
        "Sign in with your VelozOS account. Driver access is verified against the same ecosystem identity.": "Inicia sesión con tu cuenta de VelozOS. El acceso de conductor se verifica de forma segura.",
        "Email": "Correo electrónico",
        "Password": "Contraseña",
        "Signing in…": "Iniciando sesión…",
        "Login to Command Center": "Iniciar sesión en el centro de control",
        "Forgot password?": "¿Olvidaste tu contraseña?",
        "Create account": "Crear cuenta",
        "Email and password are required.": "El correo electrónico y la contraseña son obligatorios.",
        "New driver": "Nuevo conductor",
        "Create your command seat": "Crea tu espacio de trabajo",
        "Display name": "Nombre para mostrar",
        "CDL": "Licencia CDL",
        "Transport": "Transporte",
        "Carrier": "Transportista",
        "Trucks": "Camiones",
        "Trailers": "Remolques",
        "Creating…": "Creando…",
        "Enter an email and a password of at least 6 characters.": "Ingresa un correo electrónico y una contraseña de al menos 6 caracteres.",
        "Recovery": "Recuperación",
        "Reset your password": "Restablecer contraseña",
        "We’ll email a VelozOS reset link. It does not change your password until you open it.": "Te enviaremos un enlace para restablecer la contraseña de VelozOS. La contraseña no cambiará hasta que abras el enlace.",
        "Sending…": "Enviando…",
        "Send reset link": "Enviar enlace de restablecimiento",
        "Reset link sent. Check your inbox.": "Enlace enviado. Revisa tu correo.",
        "Profile": "Perfil",
        "Settings": "Configuración",
        "Language": "Idioma",
        "Sign out": "Cerrar sesión",
        "Delete account": "Eliminar cuenta",
        "Delete account?": "¿Eliminar cuenta?",
        "Delete": "Eliminar",
        "Cancel": "Cancelar",
        "This permanently removes your VelozOS account, driver profile, and sign-in. This cannot be undone.": "Esto elimina permanentemente tu cuenta de VelozOS, tu perfil de conductor y tu acceso. No se puede deshacer.",
        "Deleting account…": "Eliminando cuenta…",
        "Could not delete the account. Try again.": "No se pudo eliminar la cuenta. Inténtalo de nuevo.",
        "DUTY": "SERVICIO",
        "VIN check": "Verificación de VIN",
        "Documents": "Documentos",
        "Inspection": "Inspección",
        "Maintenance": "Mantenimiento",
        "Dashboard": "Panel",
        "Loads": "Cargas",
        "Trips": "Viajes",
        "AI Backhaul Planning": "Planificación de viajes de regreso con IA",
        "Planned options for after this delivery. You decide whether to accept a load.": "Opciones planificadas para después de esta entrega. Tú decides si aceptas una carga.",
        "Deadhead is an estimated city-to-city route, not truck navigation.": "El recorrido vacío es una estimación entre ciudades, no navegación para camiones.",
        "PLANNED RELOAD": "REASIGNACIÓN PLANIFICADA",
        "No matching reloads are available near this delivery yet.": "Aún no hay cargas de regreso disponibles cerca de esta entrega.",
        "Finding nearby reloads…": "Buscando cargas de regreso cercanas…",
        "estimated city-to-city deadhead": "millas vacías estimadas entre ciudades",
        "Backhaul suggestions are temporarily unavailable.": "Las sugerencias de regreso no están disponibles temporalmente.",
        "Your session expired. Sign in again.": "Tu sesión expiró. Inicia sesión de nuevo.",
        "Backhaul suggestions returned an invalid response.": "Las sugerencias de regreso devolvieron una respuesta no válida.",
        "Wallet": "Billetera",
        "Available loads": "Cargas disponibles",
        "Accept load": "Aceptar carga",
        "Accept": "Aceptar",
        "Trip details": "Detalles del viaje",
        "Pickup": "Recogida",
        "Delivery": "Entrega",
        "Evidence": "Evidencia",
        "Capture VIN": "Capturar VIN",
        "Bill of Lading": "Conocimiento de embarque",
        "Messages": "Mensajes",
        "Message shipper": "Enviar mensaje al remitente",
        "Type a message": "Escribe un mensaje",
        "Send": "Enviar",
        "SOS active": "SOS activo",
        "Emergency assistance": "Asistencia de emergencia",
        "Press SOS": "Presiona SOS",
        "Breakdown": "Avería",
        "Accident": "Accidente",
        "Medical": "Emergencia médica",
        "Cargo": "Carga",
        "Other": "Otro",
        "No messages yet": "Aún no hay mensajes",
        "No trips yet": "Aún no hay viajes",
        "Accept a load to see corridor weather.": "Acepta una carga para consultar el clima de la ruta.",
        "Accepted. Trips updates when dispatch writes this load to your driver ID.": "Carga aceptada. Los viajes se actualizarán cuando despacho asigne esta carga a tu perfil.",
        "Non-CDL": "Sin CDL",
        "Open": "Abierto",
        "Enclosed": "Cerrado",
        "Owner Operator": "Propietario-operador",
        "Fleet": "Flota",
        "Available": "Disponible",
        "En Route": "En camino",
        "In Transit": "En tránsito",
        "Delivered": "Entregado",
        "Loading": "Cargando",
        "Resting": "Descansando",
        "Off Duty": "Fuera de servicio",
        "Emergency": "Emergencia",
        "Verified": "Verificado",
        "Trusted": "De confianza",
        "DRIVER": "Conductor",
        "EQUIPMENT": "EQUIPO",
        "AUTO": "AUTOS",
        "FREIGHT": "CARGA",
        "Open active emergency": "Abrir emergencia activa",
        "Start emergency command": "Iniciar centro de emergencias",
        "QUICK ACTIONS": "ACCIONES RÁPIDAS",
        "Available Loads": "Cargas disponibles",
        "Offers": "Ofertas",
        "Paid": "Pagado",
        "Open trip": "Abrir viaje",
        "Navigate": "Navegar",
        "No active shipment": "No hay un envío activo",
        "Open loads": "Abrir cargas",
        "Threads you already belong to.": "Conversaciones a las que ya perteneces.",
        "No conversations yet": "Aún no hay conversaciones",
        "HQ threads appear when you are a participant. This screen does not invent messages.": "Las conversaciones de la central aparecen cuando participas en ellas. Esta pantalla no crea mensajes.",
        "Files stored on your driver record.": "Archivos guardados en tu perfil de conductor.",
        "No documents on file yet.": "Aún no hay documentos guardados.",
        "Pre-trip": "Antes del viaje",
        "Lights and reflectors": "Luces y reflectores",
        "Tires and wheels": "Llantas y ruedas",
        "Brakes and air": "Frenos y aire",
        "Coupling and kingpin": "Acoplamiento y perno rey",
        "Cargo securement": "Sujeción de carga",
        "Documents and permits": "Documentos y permisos",
        "Service title": "Título del servicio",
        "Notes": "Notas",
        "Add reminder": "Agregar recordatorio",
        "No open reminders.": "No hay recordatorios pendientes.",
        "VIN": "VIN",
        "Check digit": "Verificar dígito",
        "Unit check": "Verificación de unidad",
        "Local check digit only. It does not mark the unit verified with HQ.": "Solo verifica el dígito local. No confirma la unidad con la central.",
        "Enter a 17-character VIN.": "Ingresa un VIN de 17 caracteres.",
        "Enter all 17 characters.": "Ingresa los 17 caracteres.",
        "VIN cannot contain I, O, or Q.": "El VIN no puede contener I, O ni Q.",
        "Check digit matches. HQ still confirms the unit.": "El dígito coincide. La central aún debe confirmar la unidad.",
        "Check digit does not match. Recheck the plate.": "El dígito no coincide. Revisa la placa.",
        "All items marked. This does not clear a dispatcher hold.": "Todos los elementos están marcados. Esto no elimina una restricción de despacho.",
        "Equipment": "Equipo",
        "Reminders tied to your driver ID.": "Recordatorios vinculados a tu ID de conductor.",
        "Corridor": "Corredor",
        "Needs an assigned trip.": "Necesitas un viaje asignado.",
        "wind": "viento",
        "Shipment risk flag:": "Indicador de riesgo del envío:",
        "Feed": "Actividad",
        "Built from your trips and emergency cases. Nothing is invented.": "Se genera a partir de tus viajes y casos de emergencia. No se inventa nada.",
        "Scanner": "Escáner",
        "Capture a photo first.": "Primero toma una foto.",
        "OK": "Aceptar",
        "Message HQ": "Enviar mensaje a la central",
        "Thread": "Conversación",
        "Dispatch": "Despacho",
        "Compliance": "Cumplimiento",
        "Expires": "Vence",
        "shipper": "remitente",
        "Emergency Ops": "Operaciones de emergencia",
        "active": "activo",
        "pending": "pendiente",
        "complete": "completado",
        "completed": "completado",
        "Activity": "Actividad",
        "No operational events yet.": "Aún no hay eventos operativos.",
        "Capture": "Capturar",
        "Save to Photos": "Guardar en Fotos",
        "Camera access is off": "El acceso a la cámara está desactivado",
        "Turn it on in Settings to scan a BOL or VIN plate.": "Actívalo en Configuración para escanear un conocimiento de embarque o una placa VIN.",
        "Open Settings": "Abrir configuración",
        "No camera found": "No se encontró una cámara",
        "Connect a camera and try again.": "Conecta una cámara e inténtalo de nuevo.",
        "Settlements": "Liquidaciones",
        "Paid totals come only from completed trips that include a payout.": "Los totales pagados incluyen solo viajes completados con un pago registrado.",
        "COMPLETED": "COMPLETADO",
        "Active offer pay": "Pago de oferta activa",
        "PAYOUT METHOD": "MÉTODO DE PAGO",
        "Bank numbers are not stored on this iPhone.": "Los datos bancarios no se guardan en este iPhone.",
        "Nickname only": "Solo apodo",
        "Trip pay will list here after a shipment is assigned and completed.": "El pago del viaje aparecerá aquí después de asignar y completar un envío.",
        "Your trips": "Tus viajes",
        "Only shipments written to your driver ID.": "Solo los envíos asignados a tu ID de conductor.",
        "Timeline": "Cronología",
        "BOL": "Conocimiento de embarque",
        "Navigate delivery": "Navegar a la entrega",
        "No assigned trip": "No hay viajes asignados",
        "Accepting a marketplace load does not assign it here until the backend writes your driver ID on the shipment.": "Aceptar una carga del mercado no la asigna aquí hasta que el sistema registre tu ID de conductor en el envío.",
        "HISTORY": "HISTORIAL",
        "Status": "Estado",
        "Bill of lading": "Conocimiento de embarque",
        "Photos stay on this iPhone until HQ storage is connected. They are not marked uploaded.": "Las fotos permanecen en este iPhone hasta conectar el almacenamiento de la central. No se marcan como subidas.",
        "Scan document": "Escanear documento",
        "Marketplace": "Mercado",
        "Published, visible, active, and not archived.": "Publicadas, visibles, activas y no archivadas.",
        "Search city or load": "Buscar ciudad o carga",
        "showing": "mostrando",
        "The board only reads marketplace listings with the four publication guards. HQ must write that document before a posted shipment appears.": "El tablero solo muestra publicaciones del mercado que cumplen las cuatro condiciones. La central debe registrar el documento antes de que aparezca un envío.",
        "LIVE": "EN VIVO",
        "HIGH DEMAND": "ALTA DEMANDA",
        "Profit": "Ganancia",
        "Deadhead": "Millas vacías",
        "View details": "Ver detalles",
        "Payout": "Pago",
        "Pending": "Pendiente",
        "Miles": "Millas",
        "Navigate pickup": "Navegar a la recogida",
        "This offer is no longer on the board.": "Esta oferta ya no está disponible.",
        "Load": "Carga",
        "Active Trip": "Viaje activo",
        "Fuel": "Combustible",
        "Risk": "Riesgo",
        "No active trip": "No hay un viaje activo",
        "Accept a published load to begin a trip.": "Acepta una carga publicada para comenzar un viaje.",
        "Emergency command": "Centro de emergencias",
        "Opens a case HQ can see. It does not charge a card.": "Abre un caso visible para la central. No cobra a ninguna tarjeta.",
        "Activation fee stays authorization pending until payment is actually connected.": "La tarifa queda pendiente de autorización hasta conectar el pago.",
        "ISSUE": "INCIDENTE",
        "CASES": "CASOS",
        "TIMELINE": "CRONOLOGÍA",
        "Waiting for the incident timeline.": "Esperando la cronología del incidente.",
        "Message Shipper": "Enviar mensaje al remitente",
        "Open, visible": "Abierta y visible",
        "No active trip. Accept a load to start.": "No hay un viaje activo. Acepta una carga para comenzar."
    ]

    private func adopt(_ session: AuthSession) async throws {
        idToken = session.idToken
        refreshToken = session.refreshToken
        tokenExpiry = Date().addingTimeInterval(TimeInterval(session.expiresIn))
        uid = session.uid
        email = session.email.isEmpty ? email : session.email
        KeychainStore.set(session.refreshToken, account: "refreshToken")
        let profile = await VelozBackend.fetchProfile(token: idToken, uid: uid, email: email)
        displayName = session.displayName ?? profile.displayName
        carrierType = profile.carrierType
        cdlStatus = profile.cdlStatus
        transportType = profile.transportType
        statusLabel = profile.status
        phone = profile.phone
        currentShipmentId = profile.currentShipmentId
        if let stored = UserDefaults.standard.string(forKey: dutyKey), let mode = DutyMode(rawValue: stored) {
            duty = mode
        }
    }

    private func ensureToken() async throws {
        guard tokenExpiry.timeIntervalSinceNow < 60 else { return }
        let next = try await VelozBackend.refresh(refreshToken)
        idToken = next.idToken
        refreshToken = next.refreshToken
        tokenExpiry = Date().addingTimeInterval(TimeInterval(next.expiresIn))
        KeychainStore.set(next.refreshToken, account: "refreshToken")
    }
}
