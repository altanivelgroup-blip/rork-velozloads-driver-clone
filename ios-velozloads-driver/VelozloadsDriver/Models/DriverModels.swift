import Foundation

enum CargoKind: String, CaseIterable, Sendable {
    case auto
    case freight
    case equipment

    var title: String {
        switch self {
        case .auto: "AUTO"
        case .freight: "FREIGHT"
        case .equipment: "EQUIPMENT"
        }
    }

    var tintName: String {
        switch self {
        case .auto: "blue"
        case .freight: "cyan"
        case .equipment: "purple"
        }
    }
}

enum DutyMode: String, CaseIterable, Identifiable, Sendable {
    case available
    case enRoute = "en-route"
    case loading
    case inTransit = "in-transit"
    case delivered
    case resting
    case offDuty = "off-duty"
    case emergency

    var id: String { rawValue }

    var label: String {
        switch self {
        case .available: "Available"
        case .enRoute: "En Route"
        case .loading: "Loading"
        case .inTransit: "In Transit"
        case .delivered: "Delivered"
        case .resting: "Resting"
        case .offDuty: "Off Duty"
        case .emergency: "Emergency"
        }
    }

    var symbol: String {
        switch self {
        case .available: "checkmark.shield"
        case .enRoute: "location.north.line"
        case .loading: "shippingbox"
        case .inTransit: "truck.box"
        case .delivered: "checkmark.seal"
        case .resting: "cup.and.saucer"
        case .offDuty: "moon"
        case .emergency: "lifepreserver"
        }
    }
}

enum DriverTab: String, CaseIterable, Identifiable {
    case dashboard, loads, trips, emergency, wallet, profile
    var id: String { rawValue }

    var title: String {
        switch self {
        case .dashboard: "Dashboard"
        case .loads: "Loads"
        case .trips: "Trips"
        case .emergency: "Emergency"
        case .wallet: "Wallet"
        case .profile: "Profile"
        }
    }

    var symbol: String {
        switch self {
        case .dashboard: "square.grid.2x2"
        case .loads: "truck.box"
        case .trips: "point.topleft.down.to.point.bottomright.curvepath"
        case .emergency: "lifepreserver"
        case .wallet: "dollarsign.circle"
        case .profile: "person.crop.circle"
        }
    }
}

enum DriverRoute: Hashable {
    case load(String)
    case messages
    case thread(String)
    case documents
    case inspection
    case maintenance
    case weather
    case vin
    case activity
    case timeline(String)
    case scanner
    case bol(String)
    case emergencyCase(String)
}

nonisolated struct AuthSession: Sendable {
    var idToken: String
    var refreshToken: String
    var expiresIn: Int
    var uid: String
    var email: String
    var displayName: String?
}

nonisolated struct DriverProfile: Sendable {
    var displayName: String
    var email: String
    var carrierType: String
    var cdlStatus: String
    var transportType: String
    var status: String
    var currentShipmentId: String?
    var phone: String?
}

nonisolated struct MarketplaceOffer: Identifiable, Hashable, Sendable {
    var id: String
    var loadNumber: String
    var cargo: CargoKind
    var pickupCity: String
    var pickupState: String
    var deliveryCity: String
    var deliveryState: String
    var payout: Double
    var hasPayout: Bool
    var rpm: Double
    var deadhead: Double
    var miles: Double
    var commodity: String
    var equipment: String
    var weightLbs: Double?
    var pieceCount: Double?
    var palletCount: Double?
    var hotDemand: Bool
    var aiConfidence: Double
    var updatedAt: Date
    var transportType: String
    var fuelEstimate: Double
    var tolls: Double

    var routeLabel: String {
        "\(pickupCity), \(pickupState) → \(deliveryCity), \(deliveryState)"
    }

    var profit: Double {
        max(0, payout - fuelEstimate - tolls)
    }
}

nonisolated struct DriverBackhaulRecommendation: Identifiable, Hashable, Sendable {
    var id: String { shipmentId }
    var shipmentId: String
    var loadNumber: String
    var pickupCity: String
    var pickupState: String
    var deliveryCity: String
    var deliveryState: String
    var payout: Double
    var miles: Double
    var rpm: Double
    var equipment: String
    var deadheadEstimateMiles: Double
    var reason: String

    var routeLabel: String {
        "\(pickupCity), \(pickupState) → \(deliveryCity), \(deliveryState)"
    }
}

nonisolated struct AssignedTrip: Identifiable, Hashable, Sendable {
    var id: String
    var loadNumber: String
    var status: String
    var pickupCity: String
    var pickupState: String
    var deliveryCity: String
    var deliveryState: String
    var payout: Double
    var hasPayout: Bool
    var miles: Double
    var commodity: String
    var equipment: String
    var etaIso: String?
    var weatherRisk: String
    var updatedAt: Date
    var cargo: String

    var routeLabel: String {
        "\(pickupCity), \(pickupState) → \(deliveryCity), \(deliveryState)"
    }

    var isComplete: Bool {
        let key = status.lowercased()
        return key.contains("deliver") || key.contains("complete")
    }
}

nonisolated struct EmergencyCase: Identifiable, Hashable, Sendable {
    var id: String
    var issueType: String
    var status: String
    var severity: String
    var createdAt: Date
    var shipmentId: String?
    var loadNumber: String?
    var paymentStatus: String

    var isOpen: Bool {
        let key = status.lowercased()
        return !key.contains("resolv") && !key.contains("closed") && !key.contains("cancel")
    }
}

nonisolated struct TimelineNote: Identifiable, Hashable, Sendable {
    var id: String
    var label: String
    var detail: String
    var createdAt: Date
}

nonisolated struct ConversationThread: Identifiable, Hashable, Sendable {
    var id: String
    var title: String
    var preview: String
    var scope: String
    var updatedAt: Date
}

nonisolated struct ChatMessage: Identifiable, Hashable, Sendable {
    var id: String
    var text: String
    var senderName: String
    var isMine: Bool
    var createdAt: Date
}

nonisolated struct DriverDocument: Identifiable, Hashable, Sendable {
    var id: String
    var docType: String
    var status: String
    var expires: String?
}

nonisolated struct MaintenanceItem: Identifiable, Hashable, Sendable {
    var id: String
    var title: String
    var detail: String
    var status: String
    var due: String?
}

nonisolated struct CorridorWeather: Sendable {
    var place: String
    var temperature: String
    var wind: String
    var summary: String
}

nonisolated struct InspectionCheck: Identifiable, Codable, Sendable {
    var id: String
    var title: String
    var passed: Bool
}

enum LoadSort: String, CaseIterable, Identifiable {
    case newest, payout, rpm, deadhead, ai
    var id: String { rawValue }
    var label: String {
        switch self {
        case .newest: "Newest"
        case .payout: "Payout"
        case .rpm: "RPM"
        case .deadhead: "Deadhead"
        case .ai: "AI Ranked"
        }
    }
}

enum VelozBlocklist {
    static let numbers: Set<String> = ["L-319861", "319861"]

    static func containsBlocked(_ value: String) -> Bool {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if numbers.contains(trimmed) { return true }
        return numbers.contains { trimmed.localizedCaseInsensitiveContains($0) }
    }
}

enum VINCheck {
    static func verdict(for raw: String) -> String {
        let vin = raw.uppercased().filter { !$0.isWhitespace }
        guard vin.count == 17 else { return "Enter all 17 characters." }
        let banned = CharacterSet(charactersIn: "IOQ")
        if vin.unicodeScalars.contains(where: { banned.contains($0) }) {
            return "VIN cannot contain I, O, or Q."
        }
        return checkDigitPasses(vin) ? "Check digit matches. HQ still confirms the unit." : "Check digit does not match. Recheck the plate."
    }

    private static func checkDigitPasses(_ vin: String) -> Bool {
        let map: [Character: Int] = [
            "A": 1, "B": 2, "C": 3, "D": 4, "E": 5, "F": 6, "G": 7, "H": 8,
            "J": 1, "K": 2, "L": 3, "M": 4, "N": 5, "P": 7, "R": 9,
            "S": 2, "T": 3, "U": 4, "V": 5, "W": 6, "X": 7, "Y": 8, "Z": 9,
            "0": 0, "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9
        ]
        let weights = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2]
        var sum = 0
        for (index, character) in vin.enumerated() {
            guard let value = map[character] else { return false }
            sum += value * weights[index]
        }
        let remainder = sum % 11
        let expected: Character = remainder == 10 ? "X" : Character(String(remainder))
        let checkIndex = vin.index(vin.startIndex, offsetBy: 8)
        return vin[checkIndex] == expected
    }
}
