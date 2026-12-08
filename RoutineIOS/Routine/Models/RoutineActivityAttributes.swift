import ActivityKit
import Foundation

public struct RoutineActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var categoryRaw: String
        public var subtitle: String
        public var startedAt: Date
        public var isAutoLife: Bool
        public var dayModeRaw: String
        public var sleepMinutesToday: Int
        public var workMinutesToday: Int
        public var learnMinutesToday: Int
        public var lifeMinutesToday: Int

        public var category: ModuleCategory {
            ModuleCategory(rawValue: categoryRaw) ?? .life
        }

        public var dayMode: DayMode {
            DayMode(rawValue: dayModeRaw) ?? .workday
        }

        public init(
            category: ModuleCategory,
            subtitle: String,
            startedAt: Date,
            isAutoLife: Bool,
            dayMode: DayMode,
            sleepMinutesToday: Int,
            workMinutesToday: Int,
            learnMinutesToday: Int,
            lifeMinutesToday: Int
        ) {
            self.categoryRaw = category.rawValue
            self.subtitle = subtitle
            self.startedAt = startedAt
            self.isAutoLife = isAutoLife
            self.dayModeRaw = dayMode.rawValue
            self.sleepMinutesToday = sleepMinutesToday
            self.workMinutesToday = workMinutesToday
            self.learnMinutesToday = learnMinutesToday
            self.lifeMinutesToday = lifeMinutesToday
        }
    }

    public var dayKey: String

    public init(dayKey: String) {
        self.dayKey = dayKey
    }
}
