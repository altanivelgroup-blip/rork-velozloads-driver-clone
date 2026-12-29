import Foundation

/// Public VelozOS client identity. Same Firebase web config the Driver app already ships.
nonisolated enum VelozFirebase {
    static let apiKey = "AIzaSyBtLMurMcgPjiNs88gS54Dp1mzfco05Jfk"
    static let projectId = "veloz-os"
    static let acceptURL = URL(string: "https://us-central1-veloz-os.cloudfunctions.net/acceptMarketplaceShipment")!
    static let backhaulURL = URL(string: "https://us-central1-veloz-os.cloudfunctions.net/getDriverBackhaulRecommendations")!
    static let inAppOnlyEmails: Set<String> = ["altanivelgroup@gmail.com"]
}

nonisolated struct VelozFailure: Error, LocalizedError, Sendable {
    let message: String
    var errorDescription: String? { message }
}

nonisolated enum VelozBackend {
    static func signIn(email: String, password: String) async throws -> AuthSession {
        try await identity(path: "accounts:signInWithPassword", body: [
            "email": email,
            "password": password,
            "returnSecureToken": true
        ])
    }

    static func signUp(email: String, password: String, displayName: String) async throws -> AuthSession {
        var session = try await identity(path: "accounts:signUp", body: [
            "email": email,
            "password": password,
            "returnSecureToken": true
        ])
        if !displayName.isEmpty {
            let updated = try? await identity(path: "accounts:update", body: [
                "idToken": session.idToken,
                "displayName": displayName,
                "returnSecureToken": true
            ])
            if let updated {
                session = AuthSession(
                    idToken: updated.idToken,
                    refreshToken: updated.refreshToken,
                    expiresIn: updated.expiresIn,
                    uid: session.uid,
                    email: session.email,
                    displayName: displayName
                )
            } else {
                session = AuthSession(
                    idToken: session.idToken,
                    refreshToken: session.refreshToken,
                    expiresIn: session.expiresIn,
                    uid: session.uid,
                    email: session.email,
                    displayName: displayName
                )
            }
        }
        return session
    }

    static func sendReset(email: String) async throws {
        let url = URL(string: "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=\(VelozFirebase.apiKey)")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "requestType": "PASSWORD_RESET",
            "email": email
        ])
        let (data, response) = try await URLSession.shared.data(for: request)
        try throwIfAuthError(data: data, response: response, fallback: "Could not send the reset email.")
    }

    static func deleteAccount(idToken: String) async throws {
        let url = URL(string: "https://identitytoolkit.googleapis.com/v1/accounts:delete?key=\(VelozFirebase.apiKey)")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["idToken": idToken])
        let (data, response) = try await URLSession.shared.data(for: request)
        try throwIfAuthError(data: data, response: response, fallback: "Could not delete the account. Try again.")
    }

    static func deleteProfile(token: String, uid: String) async {
        _ = try? await deleteDocument(token: token, path: "drivers/\(uid)")
        _ = try? await deleteDocument(token: token, path: "users/\(uid)")
    }

    static func refresh(_ token: String) async throws -> AuthSession {
        let url = URL(string: "https://securetoken.googleapis.com/v1/token?key=\(VelozFirebase.apiKey)")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let body = "grant_type=refresh_token&refresh_token=\(token.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? token)"
        request.httpBody = body.data(using: .utf8)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let idToken = json["id_token"] as? String,
              let refreshToken = json["refresh_token"] as? String,
              let uid = json["user_id"] as? String else {
            throw VelozFailure(message: "Your session expired. Sign in again.")
        }
        let expires = Int(json["expires_in"] as? String ?? "") ?? 3600
        return AuthSession(idToken: idToken, refreshToken: refreshToken, expiresIn: expires, uid: uid, email: "", displayName: nil)
    }

    static func fetchProfile(token: String, uid: String, email: String) async -> DriverProfile {
        let userDoc = try? await getDocument(token: token, path: "users/\(uid)")
        let driverDoc = try? await getDocument(token: token, path: "drivers/\(uid)")
        let fields = driverDoc ?? userDoc ?? [:]
        let name = string(fields, "displayName") ?? email.split(separator: "@").first.map(String.init) ?? "Driver"
        return DriverProfile(
            displayName: name,
            email: string(fields, "email") ?? email,
            carrierType: string(fields, "carrierType") ?? "Owner Operator",
            cdlStatus: string(fields, "cdlStatus") ?? "Non-CDL",
            transportType: string(fields, "transportType") ?? "Open",
            status: string(fields, "status") ?? "active",
            currentShipmentId: string(fields, "currentShipmentId"),
            phone: string(fields, "phone")
        )
    }

    static func writePilotProfile(token: String, uid: String, email: String, displayName: String, cdl: String, transport: String, carrier: String, trucks: Int, trailers: Int) async {
        let normalized = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !VelozFirebase.inAppOnlyEmails.contains(normalized) else { return }
        let fields: [String: Any] = [
            "uid": ["stringValue": uid],
            "driverId": ["stringValue": uid],
            "email": ["stringValue": normalized],
            "role": ["stringValue": "DRIVER"],
            "displayName": ["stringValue": displayName.isEmpty ? normalized : displayName],
            "cdlStatus": ["stringValue": cdl],
            "transportType": ["stringValue": transport],
            "carrierType": ["stringValue": carrier],
            "truckCount": ["integerValue": String(trucks)],
            "trailerCount": ["integerValue": String(trailers)],
            "isPilot": ["booleanValue": true],
            "onboardingComplete": ["booleanValue": true],
            "status": ["stringValue": "active"]
        ]
        _ = try? await createDocument(token: token, collection: "drivers", documentId: uid, fields: fields)
    }

    static func fetchOffers(token: String) async throws -> [MarketplaceOffer] {
        let filters: [[String: Any]] = [
            equal("marketplaceStatus", string: "published"),
            equal("visible", bool: true),
            equal("isActive", bool: true),
            equal("archived", bool: false)
        ]
        let docs = try await runQuery(token: token, collection: "marketplaceListings", filters: filters, limit: 100)
        return docs.compactMap(normalizeOffer).sorted { $0.updatedAt > $1.updatedAt }
    }

    static func fetchTrips(token: String, uid: String) async throws -> [AssignedTrip] {
        let docs = try await runQuery(
            token: token,
            collection: "shipments",
            filters: [equal("driverId", string: uid)],
            limit: 50
        )
        return docs.compactMap { normalizeTrip($0, uid: uid) }.sorted { $0.updatedAt > $1.updatedAt }
    }

    static func fetchBackhaul(token: String, shipmentId: String) async throws -> [DriverBackhaulRecommendation] {
        var request = URLRequest(url: VelozFirebase.backhaulURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["shipmentId": shipmentId])
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw VelozFailure(message: status == 401 ? "Your session expired. Sign in again." : "Backhaul suggestions are temporarily unavailable.")
        }
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = json["recommendations"] as? [[String: Any]] else {
            throw VelozFailure(message: "Backhaul suggestions returned an invalid response.")
        }
        return items.compactMap { item in
            guard let shipmentId = item["shipmentId"] as? String,
                  let pickup = item["pickup"] as? [String: Any],
                  let delivery = item["delivery"] as? [String: Any] else { return nil }
            return DriverBackhaulRecommendation(
                shipmentId: shipmentId,
                loadNumber: item["loadNumber"] as? String ?? shipmentId,
                pickupCity: pickup["city"] as? String ?? "",
                pickupState: pickup["state"] as? String ?? "",
                deliveryCity: delivery["city"] as? String ?? "",
                deliveryState: delivery["state"] as? String ?? "",
                payout: (item["payout"] as? NSNumber)?.doubleValue ?? 0,
                miles: (item["miles"] as? NSNumber)?.doubleValue ?? 0,
                rpm: (item["rpm"] as? NSNumber)?.doubleValue ?? 0,
                equipment: item["equipment"] as? String ?? "Unspecified",
                deadheadEstimateMiles: (item["deadheadEstimateMiles"] as? NSNumber)?.doubleValue ?? 0,
                reason: item["reason"] as? String ?? ""
            )
        }
    }

    static func accept(token: String, shipmentId: String) async throws {
        var request = URLRequest(url: VelozFirebase.acceptURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["shipmentId": shipmentId])
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw VelozFailure(message: acceptMessage(status))
        }
        let json = (try? JSONSerialization.jsonObject(with: data)) ?? [:]
        guard acceptedPayload(json) else {
            throw VelozFailure(message: "Marketplace returned an invalid response. Retry shortly.")
        }
    }

    static func fetchEmergencies(token: String, uid: String) async throws -> [EmergencyCase] {
        let docs = try await runQuery(
            token: token,
            collection: "emergencyRequests",
            filters: [equal("driverId", string: uid)],
            limit: 25
        )
        return docs.compactMap(normalizeEmergency).sorted { $0.createdAt > $1.createdAt }
    }

    static func createEmergency(token: String, uid: String, issue: String, shipmentId: String?, loadNumber: String?, phone: String?) async throws -> String {
        let fields: [String: Any] = [
            "source": ["stringValue": "driver_app"],
            "category": ["stringValue": "mechanical_cargo_emergency"],
            "priority": ["stringValue": "high"],
            "driverUid": ["stringValue": uid],
            "createdBy": ["stringValue": uid],
            "driverId": ["stringValue": uid],
            "driverPhone": fsOptional(phone),
            "shipmentId": fsOptional(shipmentId),
            "loadNumber": fsOptional(loadNumber ?? shipmentId),
            "issueType": ["stringValue": issue],
            "severity": ["stringValue": "high"],
            "status": ["stringValue": "open"],
            "paymentStatus": ["stringValue": "authorization_pending"],
            "feeUsd": ["integerValue": "100"],
            "activationFeeAmount": ["integerValue": "100"],
            "activationFeeCurrency": ["stringValue": "USD"],
            "escalation": ["stringValue": "ai-intake"],
            "resolutionProgress": ["integerValue": "0"],
            "createdAt": ["timestampValue": isoNow()],
            "updatedAt": ["timestampValue": isoNow()]
        ]
        let name = try await createDocument(token: token, collection: "emergencyRequests", documentId: nil, fields: fields)
        let id = name.split(separator: "/").last.map(String.init) ?? UUID().uuidString
        let conversationId = "emergency-\(id)"
        _ = try? await patchDocument(token: token, name: name, fields: [
            "id": ["stringValue": id],
            "incidentId": ["stringValue": id],
            "conversationId": ["stringValue": conversationId]
        ])
        _ = try? await createDocument(
            token: token,
            collection: "emergencyRequests/\(id)/timeline",
            documentId: nil,
            fields: [
                "kind": ["stringValue": "sos_activated"],
                "label": ["stringValue": "SOS button pressed from driver app"],
                "detail": ["stringValue": issue],
                "actor": ["stringValue": "driver"],
                "createdAt": ["timestampValue": isoNow()]
            ]
        )
        return id
    }

    static func fetchTimeline(token: String, sosId: String) async throws -> [TimelineNote] {
        let docs = try await listDocuments(token: token, path: "emergencyRequests/\(sosId)/timeline")
        return docs.compactMap { doc in
            TimelineNote(
                id: doc.id,
                label: string(doc.fields, "label") ?? "Update",
                detail: string(doc.fields, "detail") ?? "",
                createdAt: date(doc.fields, "createdAt") ?? doc.updateTime ?? .distantPast
            )
        }.sorted { $0.createdAt < $1.createdAt }
    }

    static func fetchConversations(token: String, uid: String) async throws -> [ConversationThread] {
        let docs = try await runQuery(
            token: token,
            collection: "conversations",
            filters: [arrayContains("participants", uid)],
            limit: 30
        )
        return docs.map { doc in
            ConversationThread(
                id: doc.id,
                title: string(doc.fields, "title") ?? string(doc.fields, "subject") ?? string(doc.fields, "scope")?.capitalized ?? "HQ",
                preview: string(doc.fields, "lastMessagePreview") ?? string(doc.fields, "lastMessage") ?? "No messages yet",
                scope: string(doc.fields, "scope") ?? string(doc.fields, "type") ?? "hq",
                updatedAt: date(doc.fields, "updatedAt") ?? doc.updateTime ?? .distantPast
            )
        }.sorted { $0.updatedAt > $1.updatedAt }
    }

    static func fetchMessages(token: String, conversationId: String, uid: String) async throws -> [ChatMessage] {
        let nested = (try? await listDocuments(token: token, path: "conversations/\(conversationId)/messages")) ?? []
        let top = (try? await runQuery(
            token: token,
            collection: "messages",
            filters: [equal("conversationId", string: conversationId)],
            limit: 50
        )) ?? []
        let combined = Dictionary(grouping: nested + top, by: \.id).compactMap(\.value.first)
        return combined.map { doc in
            let sender = string(doc.fields, "senderId") ?? ""
            return ChatMessage(
                id: doc.id,
                text: string(doc.fields, "text") ?? string(doc.fields, "body") ?? "[attachment]",
                senderName: string(doc.fields, "senderName") ?? "Dispatch",
                isMine: sender == uid,
                createdAt: date(doc.fields, "createdAt") ?? doc.updateTime ?? .distantPast
            )
        }.sorted { $0.createdAt < $1.createdAt }
    }

    static func sendMessage(token: String, conversationId: String, uid: String, name: String, text: String, emergency: Bool) async throws {
        let fields: [String: Any] = [
            "conversationId": ["stringValue": conversationId],
            "senderId": ["stringValue": uid],
            "senderName": ["stringValue": name],
            "senderRole": ["stringValue": "driver"],
            "text": ["stringValue": text],
            "body": ["stringValue": text],
            "driverId": ["stringValue": uid],
            "messageType": ["stringValue": "text"],
            "createdAt": ["timestampValue": isoNow()],
            "updatedAt": ["timestampValue": isoNow()]
        ]
        if emergency {
            _ = try await createDocument(token: token, collection: "messages", documentId: nil, fields: fields)
        } else {
            _ = try await createDocument(token: token, collection: "conversations/\(conversationId)/messages", documentId: nil, fields: fields)
        }
        _ = try? await patchDocument(
            token: token,
            name: "projects/\(VelozFirebase.projectId)/databases/(default)/documents/conversations/\(conversationId)",
            fields: [
                "lastMessage": ["stringValue": String(text.prefix(140))],
                "lastMessagePreview": ["stringValue": String(text.prefix(120))],
                "lastSenderId": ["stringValue": uid],
                "updatedAt": ["timestampValue": isoNow()]
            ]
        )
    }

    static func fetchDocuments(token: String, uid: String) async throws -> [DriverDocument] {
        try await listDocuments(token: token, path: "drivers/\(uid)/documents").map { doc in
            DriverDocument(
                id: doc.id,
                docType: string(doc.fields, "docType") ?? doc.id,
                status: string(doc.fields, "status") ?? "on file",
                expires: string(doc.fields, "expiresAtIso")
            )
        }
    }

    static func fetchMaintenance(token: String, uid: String) async throws -> [MaintenanceItem] {
        try await runQuery(
            token: token,
            collection: "maintenance",
            filters: [equal("driverId", string: uid)],
            limit: 25
        ).map { doc in
            MaintenanceItem(
                id: doc.id,
                title: string(doc.fields, "title") ?? string(doc.fields, "type") ?? "Service",
                detail: string(doc.fields, "notes") ?? string(doc.fields, "detail") ?? "",
                status: string(doc.fields, "status") ?? "open",
                due: string(doc.fields, "dueAtIso") ?? string(doc.fields, "due")
            )
        }
    }

    static func addMaintenance(token: String, uid: String, title: String, detail: String) async throws {
        _ = try await createDocument(token: token, collection: "maintenance", documentId: nil, fields: [
            "driverId": ["stringValue": uid],
            "title": ["stringValue": title],
            "notes": ["stringValue": detail],
            "status": ["stringValue": "open"],
            "createdAt": ["timestampValue": isoNow()]
        ])
    }

    static func fetchWeather(city: String, state: String) async throws -> CorridorWeather {
        let query = "\(city) \(state)".addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? city
        let geoURL = URL(string: "https://geocoding-api.open-meteo.com/v1/search?name=\(query)&count=1")!
        let (geoData, _) = try await URLSession.shared.data(from: geoURL)
        guard let geo = try JSONSerialization.jsonObject(with: geoData) as? [String: Any],
              let results = geo["results"] as? [[String: Any]],
              let first = results.first,
              let lat = first["latitude"] as? Double,
              let lon = first["longitude"] as? Double else {
            throw VelozFailure(message: "No forecast for that city yet.")
        }
        let forecastURL = URL(string: "https://api.open-meteo.com/v1/forecast?latitude=\(lat)&longitude=\(lon)&current=temperature_2m,weather_code,wind_speed_10m")!
        let (data, _) = try await URLSession.shared.data(from: forecastURL)
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let current = json["current"] as? [String: Any] else {
            throw VelozFailure(message: "Forecast is temporarily unavailable.")
        }
        let temp = current["temperature_2m"] as? Double ?? 0
        let wind = current["wind_speed_10m"] as? Double ?? 0
        let code = current["weather_code"] as? Int ?? 0
        return CorridorWeather(
            place: "\(city), \(state)",
            temperature: "\(Int(temp.rounded()))°",
            wind: "\(Int(wind.rounded())) mph",
            summary: weatherLabel(code)
        )
    }
}

private extension VelozBackend {
    struct FirestoreDoc {
        var id: String
        var fields: [String: Any]
        var updateTime: Date?
    }

    static func identity(path: String, body: [String: Any]) async throws -> AuthSession {
        let url = URL(string: "https://identitytoolkit.googleapis.com/v1/\(path)?key=\(VelozFirebase.apiKey)")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: request)
        try throwIfAuthError(data: data, response: response, fallback: "Unable to sign in right now. Please try again.")
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let idToken = json["idToken"] as? String,
              let refresh = json["refreshToken"] as? String,
              let uid = json["localId"] as? String else {
            throw VelozFailure(message: "VelozOS sign-in is not configured for this environment. Contact support.")
        }
        let expires = Int(json["expiresIn"] as? String ?? "") ?? 3600
        return AuthSession(
            idToken: idToken,
            refreshToken: refresh,
            expiresIn: expires,
            uid: uid,
            email: (json["email"] as? String) ?? (body["email"] as? String) ?? "",
            displayName: json["displayName"] as? String
        )
    }

    static func throwIfAuthError(data: Data, response: URLResponse, fallback: String) throws {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard !(200..<300).contains(status) else { return }
        let raw = ((try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? [String: Any])?["message"] as? String ?? ""
        throw VelozFailure(message: mapAuth(raw, fallback: fallback))
    }

    static func mapAuth(_ raw: String, fallback: String) -> String {
        let code = raw.uppercased()
        if code.contains("INVALID_LOGIN") || code.contains("INVALID_PASSWORD") || code.contains("EMAIL_NOT_FOUND") || code.contains("INVALID_CREDENTIAL") {
            return "Email or password is incorrect. Check your credentials and try again."
        }
        if code.contains("INVALID_EMAIL") { return "That email address looks invalid. Check it and try again." }
        if code.contains("EMAIL_EXISTS") { return "An account with that email already exists. Sign in instead." }
        if code.contains("WEAK_PASSWORD") { return "Use a password of at least 6 characters." }
        if code.contains("TOO_MANY_ATTEMPTS") { return "Too many attempts. Wait a moment and try again." }
        if code.contains("USER_DISABLED") { return "This account has been disabled. Contact VelozOS support." }
        if code.contains("API_KEY") || code.contains("CONFIGURATION_NOT_FOUND") {
            return "VelozOS sign-in is not configured for this environment. Contact support."
        }
        return raw.isEmpty ? fallback : raw.replacingOccurrences(of: "Firebase: ", with: "")
    }

    static func acceptMessage(_ status: Int) -> String {
        switch status {
        case 403: "This Driver account is not eligible to accept marketplace loads."
        case 404: "This load is no longer available."
        case 409: "Another Driver already accepted this load."
        case 422: "This marketplace request is invalid."
        case 429: "Too many attempts. Wait a moment and retry."
        default: status >= 500 ? "Marketplace acceptance is temporarily unavailable." : "The load could not be accepted."
        }
    }

    static func acceptedPayload(_ json: Any) -> Bool {
        guard let dict = json as? [String: Any] else { return false }
        if dict["accepted"] as? Bool == true { return true }
        if let result = dict["result"] as? [String: Any], result["accepted"] as? Bool == true { return true }
        if let data = dict["data"] as? [String: Any], data["accepted"] as? Bool == true { return true }
        return false
    }

    static func equal(_ field: String, string: String) -> [String: Any] {
        ["fieldFilter": ["field": ["fieldPath": field], "op": "EQUAL", "value": ["stringValue": string]]]
    }

    static func equal(_ field: String, bool: Bool) -> [String: Any] {
        ["fieldFilter": ["field": ["fieldPath": field], "op": "EQUAL", "value": ["booleanValue": bool]]]
    }

    static func arrayContains(_ field: String, _ value: String) -> [String: Any] {
        ["fieldFilter": ["field": ["fieldPath": field], "op": "ARRAY_CONTAINS", "value": ["stringValue": value]]]
    }

    static func runQuery(token: String, collection: String, filters: [[String: Any]], limit: Int) async throws -> [FirestoreDoc] {
        let url = firestoreURL("documents:runQuery")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let whereClause: [String: Any] = filters.count == 1
            ? filters[0]
            : ["compositeFilter": ["op": "AND", "filters": filters]]
        let body: [String: Any] = [
            "structuredQuery": [
                "from": [["collectionId": collection]],
                "where": whereClause,
                "limit": limit
            ]
        ]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: request)
        try throwIfFirestore(data: data, response: response, context: collection)
        guard let rows = try JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return rows.compactMap(parseDocument)
    }

    static func getDocument(token: String, path: String) async throws -> [String: Any] {
        var request = URLRequest(url: firestoreURL("documents/\(path)"))
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status),
              let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let fields = json["fields"] as? [String: Any] else {
            throw VelozFailure(message: "Profile is not available yet.")
        }
        return fields
    }

    static func listDocuments(token: String, path: String) async throws -> [FirestoreDoc] {
        var components = URLComponents(url: firestoreURL("documents/\(path)"), resolvingAgainstBaseURL: false)
        components?.queryItems = [URLQueryItem(name: "pageSize", value: "40")]
        guard let url = components?.url else { return [] }
        var request = URLRequest(url: url)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: request)
        try throwIfFirestore(data: data, response: response, context: path)
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [] }
        let rows = json["documents"] as? [[String: Any]] ?? []
        return rows.compactMap { parseDocument(["document": $0]) }
    }

    static func createDocument(token: String, collection: String, documentId: String?, fields: [String: Any]) async throws -> String {
        var components = URLComponents(url: firestoreURL("documents/\(collection)"), resolvingAgainstBaseURL: false)
        if let documentId {
            components?.queryItems = [URLQueryItem(name: "documentId", value: documentId)]
        }
        guard let url = components?.url else { throw VelozFailure(message: "Could not reach VelozOS.") }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["fields": fields])
        let (data, response) = try await URLSession.shared.data(for: request)
        try throwIfFirestore(data: data, response: response, context: collection)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        return json?["name"] as? String ?? documentId ?? ""
    }

    static func deleteDocument(token: String, path: String) async throws {
        var request = URLRequest(url: firestoreURL("documents/\(path)"))
        request.httpMethod = "DELETE"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: request)
        try throwIfFirestore(data: data, response: response, context: "profile deletion")
    }

    static func patchDocument(token: String, name: String, fields: [String: Any]) async throws {
        let encoded = name.replacingOccurrences(of: "(default)", with: "%28default%29")
        var components = URLComponents(string: "https://firestore.googleapis.com/v1/\(encoded)")
        components?.queryItems = fields.keys.map { URLQueryItem(name: "updateMask.fieldPaths", value: $0) }
        guard let url = components?.url else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "PATCH"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["fields": fields])
        let (data, response) = try await URLSession.shared.data(for: request)
        try throwIfFirestore(data: data, response: response, context: "update")
    }

    static func throwIfFirestore(data: Data, response: URLResponse, context: String) throws {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard !(200..<300).contains(status) else { return }
        let message = ((try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? [String: Any])?["status"] as? String ?? ""
        if message == "PERMISSION_DENIED" || status == 403 {
            throw VelozFailure(message: "\(context) access is not active for this Driver yet.")
        }
        if message == "FAILED_PRECONDITION" || status == 400 {
            throw VelozFailure(message: "VelozOS is waiting for a required database index.")
        }
        throw VelozFailure(message: "VelozOS is temporarily unavailable.")
    }

    static func fsOptional(_ value: String?) -> [String: Any] {
        if let value, !value.isEmpty { return ["stringValue": value] }
        return ["nullValue": NSNull()]
    }

    static func firestoreURL(_ suffix: String) -> URL {
        let raw = "https://firestore.googleapis.com/v1/projects/\(VelozFirebase.projectId)/databases/%28default%29/\(suffix)"
        return URL(string: raw) ?? URL(string: "https://firestore.googleapis.com")!
    }

    static func parseDocument(_ row: [String: Any]) -> FirestoreDoc? {
        guard let document = row["document"] as? [String: Any] ?? (row["name"] != nil ? row : nil),
              let name = document["name"] as? String else { return nil }
        let id = name.split(separator: "/").last.map { String($0).removingPercentEncoding ?? String($0) } ?? name
        let fields = document["fields"] as? [String: Any] ?? [:]
        return FirestoreDoc(id: id, fields: fields, updateTime: parseDate(document["updateTime"] as? String))
    }

    static func normalizeOffer(_ doc: FirestoreDoc) -> MarketplaceOffer? {
        let fields = doc.fields
        guard string(fields, "marketplaceStatus") == "published",
              bool(fields, "visible") == true,
              bool(fields, "isActive") == true,
              bool(fields, "archived") == false else { return nil }
        let shipmentId = string(fields, "shipmentId") ?? string(fields, "canonicalShipmentId") ?? doc.id
        let loadNumber = string(fields, "loadNumber") ?? shipmentId
        if isBlocked(id: shipmentId, loadNumber: loadNumber, fields: fields) { return nil }
        let payout = number(fields, "payout") ?? number(fields, "carrierPay")
        return MarketplaceOffer(
            id: shipmentId,
            loadNumber: loadNumber,
            cargo: cargo(fields),
            pickupCity: endpoint(fields, "pickup", "origin").city,
            pickupState: endpoint(fields, "pickup", "origin").state,
            deliveryCity: endpoint(fields, "delivery", "destination").city,
            deliveryState: endpoint(fields, "delivery", "destination").state,
            payout: payout ?? 0,
            hasPayout: payout != nil,
            rpm: number(fields, "rpm") ?? 0,
            deadhead: number(fields, "deadhead") ?? number(fields, "deadheadMiles") ?? 0,
            miles: number(fields, "miles") ?? number(fields, "distanceMiles") ?? 0,
            commodity: string(fields, "commodityDescription") ?? "Freight",
            equipment: string(fields, "equipmentType") ?? string(fields, "trailerType") ?? "Open",
            weightLbs: number(fields, "weightLbs"),
            pieceCount: number(fields, "pieceCount"),
            palletCount: number(fields, "palletCount"),
            hotDemand: bool(fields, "hotDemand") == true,
            aiConfidence: number(fields, "aiConfidence") ?? 0,
            updatedAt: date(fields, "updatedAt") ?? date(fields, "postedAt") ?? date(fields, "postedAtIso") ?? doc.updateTime ?? .distantPast,
            transportType: string(fields, "transportType") ?? "Open",
            fuelEstimate: number(fields, "fuelEstimate") ?? 0,
            tolls: number(fields, "tolls") ?? 0
        )
    }

    static func normalizeTrip(_ doc: FirestoreDoc, uid: String) -> AssignedTrip? {
        let fields = doc.fields
        guard string(fields, "driverId") == uid else { return nil }
        let loadNumber = string(fields, "loadNumber") ?? doc.id
        if isBlocked(id: doc.id, loadNumber: loadNumber, fields: fields) { return nil }
        let payout = number(fields, "payout") ?? number(fields, "carrierPay")
        let ends = endpoint(fields, "pickup", "origin")
        let dest = endpoint(fields, "delivery", "destination")
        return AssignedTrip(
            id: doc.id,
            loadNumber: loadNumber,
            status: string(fields, "status") ?? "Load Accepted",
            pickupCity: ends.city,
            pickupState: ends.state,
            deliveryCity: dest.city,
            deliveryState: dest.state,
            payout: payout ?? 0,
            hasPayout: payout != nil,
            miles: number(fields, "miles") ?? 0,
            commodity: string(fields, "commodityDescription") ?? string(fields, "vehicles") ?? "Assigned freight",
            equipment: string(fields, "equipmentType") ?? "Assigned",
            etaIso: string(fields, "etaIso"),
            weatherRisk: string(fields, "weatherRisk") ?? "Pending",
            updatedAt: date(fields, "updatedAt") ?? doc.updateTime ?? .distantPast,
            cargo: string(fields, "cargoType") ?? "auto"
        )
    }

    static func normalizeEmergency(_ doc: FirestoreDoc) -> EmergencyCase? {
        EmergencyCase(
            id: doc.id,
            issueType: string(doc.fields, "issueType") ?? "SOS",
            status: string(doc.fields, "status") ?? "open",
            severity: string(doc.fields, "severity") ?? "high",
            createdAt: date(doc.fields, "createdAt") ?? doc.updateTime ?? .distantPast,
            shipmentId: string(doc.fields, "shipmentId"),
            loadNumber: string(doc.fields, "loadNumber"),
            paymentStatus: string(doc.fields, "paymentStatus") ?? "authorization_pending"
        )
    }

    static func isBlocked(id: String, loadNumber: String, fields: [String: Any]) -> Bool {
        if VelozBlocklist.containsBlocked(id) || VelozBlocklist.containsBlocked(loadNumber) { return true }
        let keys = ["loadNumber", "loadId", "id", "shipmentId", "canonicalShipmentId", "reference", "name"]
        if keys.contains(where: { VelozBlocklist.containsBlocked(string(fields, $0) ?? "") }) { return true }
        let flags = ["isDemo", "demo", "isTest", "test", "seed", "isSeed", "mock", "isMock", "sample", "isSample", "nonProduction", "environment", "env"]
        let blocked = Set(["demo", "test", "seed", "mock", "sample", "fake", "dev"])
        return flags.contains { key in
            guard let value = string(fields, key)?.lowercased() else { return false }
            return blocked.contains(value) || value == "true"
        }
    }

    static func cargo(_ fields: [String: Any]) -> CargoKind {
        let explicit = string(fields, "cargoType")?.lowercased()
        if explicit == "freight" { return .freight }
        if explicit == "equipment" { return .equipment }
        if explicit == "auto" { return .auto }
        let transport = string(fields, "transportType")?.uppercased()
        if transport == "FREIGHT" { return .freight }
        if transport == "EQUIPMENT" { return .equipment }
        return .auto
    }

    static func endpoint(_ fields: [String: Any], _ kind: String, _ legacy: String) -> (city: String, state: String) {
        let direct = map(fields, kind)
        let old = map(fields, legacy)
        let city = string(fields, "\(kind)City") ?? string(direct, "city") ?? string(old, "city") ?? "Area withheld"
        let state = string(fields, "\(kind)State") ?? string(direct, "state") ?? string(old, "state") ?? ""
        return (city, state)
    }

    static func string(_ fields: [String: Any]?, _ key: String) -> String? {
        guard let raw = fields?[key] else { return nil }
        if let text = raw as? String, !text.isEmpty { return text }
        guard let typed = raw as? [String: Any] else { return nil }
        if let text = typed["stringValue"] as? String, !text.isEmpty { return text }
        if let int = typed["integerValue"] as? String, !int.isEmpty { return int }
        return nil
    }

    static func bool(_ fields: [String: Any], _ key: String) -> Bool? {
        guard let typed = fields[key] as? [String: Any] else { return fields[key] as? Bool }
        return typed["booleanValue"] as? Bool
    }

    static func number(_ fields: [String: Any], _ key: String) -> Double? {
        guard let typed = fields[key] else { return nil }
        if let value = typed as? Double { return value }
        if let value = typed as? Int { return Double(value) }
        guard let box = typed as? [String: Any] else { return nil }
        if let value = box["doubleValue"] as? Double { return value }
        if let value = box["integerValue"] as? String, let number = Double(value) { return number }
        if let value = box["stringValue"] as? String {
            let cleaned = value.replacingOccurrences(of: "[$,]", with: "", options: .regularExpression)
            return Double(cleaned)
        }
        return nil
    }

    static func map(_ fields: [String: Any], _ key: String) -> [String: Any]? {
        guard let typed = fields[key] as? [String: Any] else { return nil }
        if let nested = typed["mapValue"] as? [String: Any], let inner = nested["fields"] as? [String: Any] {
            return inner
        }
        return typed
    }

    static func date(_ fields: [String: Any], _ key: String) -> Date? {
        guard let typed = fields[key] else { return nil }
        if let text = typed as? String { return parseDate(text) }
        guard let box = typed as? [String: Any] else { return nil }
        if let text = box["timestampValue"] as? String { return parseDate(text) }
        if let text = box["stringValue"] as? String { return parseDate(text) }
        if let seconds = box["integerValue"] as? String, let value = Double(seconds) {
            return Date(timeIntervalSince1970: value > 10_000_000_000 ? value / 1000 : value)
        }
        return nil
    }

    static func parseDate(_ text: String?) -> Date? {
        guard let text else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = fractional.date(from: text) { return date }
        return ISO8601DateFormatter().date(from: text) ?? ISO8601DateFormatter().date(from: text.replacingOccurrences(of: "Z", with: "+00:00"))
    }

    static func isoNow() -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: Date())
    }

    static func weatherLabel(_ code: Int) -> String {
        switch code {
        case 0: "Clear"
        case 1, 2, 3: "Cloudy"
        case 45, 48: "Fog"
        case 51, 53, 55, 61, 63, 65: "Rain"
        case 71, 73, 75, 77: "Snow"
        case 95, 96, 99: "Storm"
        default: "Corridor watch"
        }
    }
}
