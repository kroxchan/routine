import SwiftUI

@main
struct RoutineApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var store = RoutineStore.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .preferredColorScheme(.light)
                .onChange(of: scenePhase) { _, newPhase in
                    if newPhase == .active {
                        store.syncLiveActivity()
                    }
                }
                .task {
                    if store.state.settings.onboardingDone {
                        store.syncLiveActivity()
                        await NotificationManager.shared.rescheduleAll(using: store.state)
                    }
                }
        }
    }
}
