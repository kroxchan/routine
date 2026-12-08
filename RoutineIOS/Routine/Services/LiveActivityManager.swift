import ActivityKit
import Foundation

@MainActor
public final class LiveActivityManager {
    public static let shared = LiveActivityManager()
    private init() {}

    public var isSupported: Bool {
        ActivityAuthorizationInfo().areActivitiesEnabled
    }

    public var hasActiveIsland: Bool {
        !Activity<RoutineActivityAttributes>.activities.isEmpty
    }

    public func upsert(dayKey: String, state: RoutineActivityAttributes.ContentState) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

        let content = ActivityContent(state: state, staleDate: nil)
        let existing = Activity<RoutineActivityAttributes>.activities

        if let current = existing.first {
            Task {
                await current.update(content)
            }
            // Keep only one clean Live Activity instance
            for extra in existing.dropFirst() {
                Task {
                    await extra.end(nil, dismissalPolicy: .immediate)
                }
            }
            return
        }

        let attributes = RoutineActivityAttributes(dayKey: dayKey)
        do {
            _ = try Activity.request(
                attributes: attributes,
                content: content,
                pushType: nil
            )
        } catch {
            // Silently ignore if user temporarily disabled Live Activities
        }
    }

    public func endAll() {
        for activity in Activity<RoutineActivityAttributes>.activities {
            Task {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }
}
