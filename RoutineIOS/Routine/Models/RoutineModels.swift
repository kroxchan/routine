import Foundation
import SwiftUI

public enum ModuleCategory: String, Codable, CaseIterable, Identifiable, Sendable {
    case sleep
    case work
    case learn
    case life

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .sleep: return "睡觉"
        case .work: return "工作"
        case .learn: return "学习"
        case .life: return "生活"
        }
    }

    public var englishLabel: String {
        switch self {
        case .sleep: return "Sleep"
        case .work: return "Work"
        case .learn: return "Learn"
        case .life: return "Life"
        }
    }

    public var symbolName: String {
        switch self {
        case .sleep: return "moon.stars.fill"
        case .work: return "briefcase.fill"
        case .learn: return "book.fill"
        case .life: return "leaf.fill"
        }
    }

    public var accentHex: String {
        switch self {
        case .sleep: return "#4F57DB"
        case .work: return "#334155"
        case .learn: return "#D97706"
        case .life: return "#158A60"
        }
    }

    public var tintHex: String {
        switch self {
        case .sleep: return "#F1F2FF"
        case .work: return "#F1F4F8"
        case .learn: return "#FFF6EA"
        case .life: return "#ECF9F3"
        }
    }

    public var color: Color { Color(hex: accentHex) }
    public var tintColor: Color { Color(hex: tintHex) }
}

public enum DayMode: String, Codable, Sendable {
    case workday
    case holiday

    public var label: String {
        self == .holiday ? "休息日" : "工作日"
    }
}

public enum EntrySource: String, Codable, Sendable {
    case checkin
    case backfill
    case shortcut
    case ai
    case liveActivity
}

public struct TimeEntry: Identifiable, Codable, Equatable, Sendable {
    public var id: String
    public var category: ModuleCategory
    public var label: String?        // Optional plan name, life tag, or custom note
    public var lifeDimensionId: String?
    public var startAt: Date
    public var endAt: Date?          // nil = currently active
    public var plannedEndAt: Date?
    public var source: EntrySource

    public init(
        id: String = UUID().uuidString,
        category: ModuleCategory,
        label: String? = nil,
        lifeDimensionId: String? = nil,
        startAt: Date = Date(),
        endAt: Date? = nil,
        plannedEndAt: Date? = nil,
        source: EntrySource = .checkin
    ) {
        self.id = id
        self.category = category
        self.label = label
        self.lifeDimensionId = lifeDimensionId
        self.startAt = startAt
        self.endAt = endAt
        self.plannedEndAt = plannedEndAt
        self.source = source
    }

    public func durationMinutes(at now: Date = Date()) -> Int {
        let end = endAt ?? now
        return max(0, Int(end.timeIntervalSince(startAt) / 60))
    }
}

public struct LifeDimension: Identifiable, Codable, Equatable, Sendable {
    public var id: String
    public var nameZh: String
    public var group: String         // "3F" | "3H" | "3S" | "Custom"
    public var symbolName: String
    public var focused: Bool

    public static let defaults: [LifeDimension] = [
        LifeDimension(id: "dim_family", nameZh: "家庭", group: "3F", symbolName: "house.fill", focused: true),
        LifeDimension(id: "dim_friends", nameZh: "朋友", group: "3F", symbolName: "person.2.fill", focused: true),
        LifeDimension(id: "dim_faith", nameZh: "信念", group: "3F", symbolName: "sparkles", focused: false),
        LifeDimension(id: "dim_health", nameZh: "健康", group: "3H", symbolName: "heart.fill", focused: true),
        LifeDimension(id: "dim_hygiene", nameZh: "护理", group: "3H", symbolName: "drop.fill", focused: false),
        LifeDimension(id: "dim_hobbies", nameZh: "爱好", group: "3H", symbolName: "paintpalette.fill", focused: true),
        LifeDimension(id: "dim_soul", nameZh: "精神", group: "3S", symbolName: "brain.head.profile", focused: false),
        LifeDimension(id: "dim_service", nameZh: "助人", group: "3S", symbolName: "hands.sparkles.fill", focused: false),
        LifeDimension(id: "dim_smile", nameZh: "笑容", group: "3S", symbolName: "face.smiling.fill", focused: false),
    ]
}

public struct DailyReview: Identifiable, Codable, Equatable, Sendable {
    public var id: String { dateKey }
    public var dateKey: String       // yyyy-MM-dd
    public var lifeDimensionIds: [String]
    public var customLifeTags: [String]
    public var smile: String
    public var completedAt: Date
}

/// Dan Koe 1-Day Reset Identity & Game Layer
public struct IdentityProfile: Codable, Equatable, Sendable {
    public var antiVision: String            // 5 年后最不想活成的平庸一天
    public var visionStatement: String       // 理想生活与想成为的人
    public var identityStatement: String     // "我是一个..."
    public var monthlyBoss: String           // 本月唯一要拿下的核心小 Boss
    public var interruptQuestions: [String]  // 白天打断自动驾驶的戳心提问

    public static let empty = IdentityProfile(
        antiVision: "",
        visionStatement: "",
        identityStatement: "",
        monthlyBoss: "",
        interruptQuestions: [
            "过去两小时你在做的事，是在靠近你想成为的人，还是在逃避什么？",
            "如果未来 5 年的每一天都像今天这样过，你能接受吗？",
            "此刻最值得立刻动手、而你一直在拖延的那 1 件小事是什么？",
        ]
    )
}

public struct RoutineAdjustment: Identifiable, Codable, Equatable, Sendable {
    public var id: String
    public var title: String
    public var category: ModuleCategory
    public var reason: String
    public var cueWhen: String
    public var actionThen: String
    public var targetValue: String
    public var isStabilized: Bool
    public var createdAt: Date
    public var completedDateKeys: [String]

    public init(
        id: String = UUID().uuidString,
        title: String,
        category: ModuleCategory,
        reason: String,
        cueWhen: String,
        actionThen: String,
        targetValue: String = "",
        isStabilized: Bool = false,
        createdAt: Date = Date(),
        completedDateKeys: [String] = []
    ) {
        self.id = id
        self.title = title
        self.category = category
        self.reason = reason
        self.cueWhen = cueWhen
        self.actionThen = actionThen
        self.targetValue = targetValue
        self.isStabilized = isStabilized
        self.createdAt = createdAt
        self.completedDateKeys = completedDateKeys
    }
}

public enum AIProviderPreset: String, Codable, CaseIterable, Identifiable, Sendable {
    case deepseek
    case doubaoArk
    case openai
    case gemini
    case custom

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .deepseek: return "DeepSeek"
        case .doubaoArk: return "豆包 / 火山方舟"
        case .openai: return "OpenAI"
        case .gemini: return "Gemini (兼容)"
        case .custom: return "自定义兼容接口"
        }
    }

    public var defaultBaseURL: String {
        switch self {
        case .deepseek: return "https://api.deepseek.com/v1"
        case .doubaoArk: return "https://ark.cn-beijing.volces.com/api/v3"
        case .openai: return "https://api.openai.com/v1"
        case .gemini: return "https://generativelanguage.googleapis.com/v1beta/openai"
        case .custom: return "https://api.openai.com/v1"
        }
    }

    public var defaultModel: String {
        switch self {
        case .deepseek: return "deepseek-chat"
        case .doubaoArk: return "doubao-1-5-pro-32k-250115"
        case .openai: return "gpt-4o-mini"
        case .gemini: return "gemini-2.5-flash"
        case .custom: return "gpt-4o-mini"
        }
    }
}

public struct AIConfig: Codable, Equatable, Sendable {
    public var provider: AIProviderPreset
    public var baseURL: String
    public var model: String
    public var apiKey: String

    public static let `default` = AIConfig(
        provider: .deepseek,
        baseURL: AIProviderPreset.deepseek.defaultBaseURL,
        model: AIProviderPreset.deepseek.defaultModel,
        apiKey: ""
    )

    public var isConfigured: Bool {
        !apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        !baseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        !model.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

public struct UserSettings: Codable, Equatable, Sendable {
    public var onboardingDone: Bool
    public var sleepTargetHours: Double
    public var wakeTargetHHMM: String       // "07:30"
    public var workTargetHours: Double
    public var learnTargetMinutes: Int
    public var eveningReconcileHHMM: String // "21:30"
    public var enableFixedPush: Bool
    public var enableDanKoeInterrupts: Bool
    public var interruptCountPerDay: Int
    public var autoStartLiveActivity: Bool
    public var dayModeOverrides: [String: DayMode]
    public var customLifeTags: [String]
    public var learningTracks: [String]

    public static let `default` = UserSettings(
        onboardingDone: false,
        sleepTargetHours: 8.0,
        wakeTargetHHMM: "07:30",
        workTargetHours: 8.0,
        learnTargetMinutes: 60,
        eveningReconcileHHMM: "21:30",
        enableFixedPush: true,
        enableDanKoeInterrupts: true,
        interruptCountPerDay: 3,
        autoStartLiveActivity: true,
        dayModeOverrides: [:],
        customLifeTags: ["通勤", "吃饭", "运动", "放空"],
        learningTracks: ["英语提升", "每日阅读"]
    )
}

public struct DaySummary: Equatable, Sendable {
    public let dateKey: String
    public let dayMode: DayMode
    public let sleepMinutes: Int
    public let workMinutes: Int
    public let learnMinutes: Int
    public let lifeMinutes: Int
    public let elapsedDayMinutes: Int
    public let sleepTargetMinutes: Int
    public let workTargetMinutes: Int
    public let learnTargetMinutes: Int
    public let lifeTargetMinutes: Int
    public let wakeTimeMinutes: Int?
}

public struct RoutinePersistedState: Codable, Equatable, Sendable {
    public var settings: UserSettings
    public var entries: [TimeEntry]
    public var reviews: [DailyReview]
    public var lifeDimensions: [LifeDimension]
    public var adjustments: [RoutineAdjustment]
    public var identity: IdentityProfile
    public var aiConfig: AIConfig
    public var latestAICoachSummary: String?

    public static let fresh = RoutinePersistedState(
        settings: .default,
        entries: [],
        reviews: [],
        lifeDimensions: LifeDimension.defaults,
        adjustments: [],
        identity: .empty,
        aiConfig: .default,
        latestAICoachSummary: nil
    )
}

public extension Color {
    init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&int)
        let r = Double((int >> 16) & 0xFF) / 255.0
        let g = Double((int >> 8) & 0xFF) / 255.0
        let b = Double(int & 0xFF) / 255.0
        self.init(.sRGB, red: r, green: g, blue: b, opacity: 1.0)
    }
}
