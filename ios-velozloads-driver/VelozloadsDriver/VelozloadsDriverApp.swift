import SwiftUI

@main
struct VelozloadsDriverApp: App {
    @State private var session = DriverSession()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(session)
                .preferredColorScheme(.dark)
                .tint(VelozColor.cyan)
        }
    }
}
