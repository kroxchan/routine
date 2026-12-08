import AppIntents
import Foundation

public enum RoutineCategoryAppEnum: String, AppEnum {
    case sleep
    case work
    case learn
    case life

    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "状态类型"

    public static var caseDisplayRepresentations: [RoutineCategoryAppEnum: DisplayRepresentation] = [
        .sleep: "睡觉",
        .work: "工作",
        .learn: "学习",
        .life: "生活",
    ]

    public var moduleCategory: ModuleCategory {
        switch self {
        case .sleep: return .sleep
        case .work: return .work
        case .learn: return .learn
        case .life: return .life
        }
    }
}

/// Runs directly in the Main App background process when tapped on Dynamic Island or Lock Screen!
/// Works with a FREE Apple ID (requires ZERO App Groups entitlement).
public struct SwitchRoutineCategoryIntent: LiveActivityIntent {
    public static var title: LocalizedStringResource = "切换 Routine 状态"
    public static var description = IntentDescription("一键切换到睡觉、工作、学习或生活并实时更新灵动岛。")
    public static var openAppWhenRun: Bool = false

    @Parameter(title: "状态")
    public var category: RoutineCategoryAppEnum

    public init() {
        self.category = .work
    }

    public init(category: RoutineCategoryAppEnum) {
        self.category = category
    }

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        #if !WIDGET_EXTENSION
        await MainActor.run {
            let store = RoutineStore.shared
            let target = category.moduleCategory
            if target == .life {
                // Switching to Life closes active work/learn/sleep cleanly (no forced dimension!)
                store.closeActiveEntry()
            } else if store.activeEntry?.category == target {
                // Tapping currently active Sleep/Work/Learn ends it cleanly
                if target == .sleep {
                    store.recordWakeUp(source: .liveActivity)
                } else {
                    store.closeActiveEntry()
                }
            } else {
                let defaultLabel: String? = (target == .learn) ? store.state.settings.learningTracks.first : nil
                store.startCategory(target, label: defaultLabel, source: .liveActivity)
            }
        }
        #endif
        return .result(dialog: "已切换至\(category.moduleCategory.label)")
    }
}

/// Bind this in iPhone Shortcuts Automation: "When Wake-Up Alarm Stops -> Run 记录起床"
public struct WakeUpRoutineIntent: LiveActivityIntent {
    public static var title: LocalizedStringResource = "记录起床"
    public static var description = IntentDescription("结算昨晚睡眠并切回清醒生活。可绑定起床闹钟自动触发。")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        #if !WIDGET_EXTENSION
        await MainActor.run {
            RoutineStore.shared.recordWakeUp(source: .shortcut)
        }
        #endif
        return .result(dialog: "早安，已自动记录起床并更新灵动岛")
    }
}

public struct EndCurrentRoutineIntent: LiveActivityIntent {
    public static var title: LocalizedStringResource = "结束当前计时"
    public static var description = IntentDescription("结束当前工作/学习/睡眠，自动回到自由生活。")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        #if !WIDGET_EXTENSION
        await MainActor.run {
            RoutineStore.shared.closeActiveEntry()
        }
        #endif
        return .result(dialog: "已结束当前记录，回到生活状态")
    }
}

public struct RoutineAppShortcuts: AppShortcutsProvider {
    public static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: WakeUpRoutineIntent(),
            phrases: [
                "用 \(.applicationName) 记录起床",
                "在 \(.applicationName) 起床了",
            ],
            shortTitle: "记录起床",
            systemImageName: "sun.max.fill"
        )
        AppShortcut(
            intent: SwitchRoutineCategoryIntent(category: .work),
            phrases: [
                "用 \(.applicationName) 开始工作",
            ],
            shortTitle: "开始工作",
            systemImageName: "briefcase.fill"
        )
        AppShortcut(
            intent: SwitchRoutineCategoryIntent(category: .learn),
            phrases: [
                "用 \(.applicationName) 开始学习",
            ],
            shortTitle: "开始学习",
            systemImageName: "book.fill"
        )
        AppShortcut(
            intent: SwitchRoutineCategoryIntent(category: .sleep),
            phrases: [
                "用 \(.applicationName) 开始睡觉",
            ],
            shortTitle: "开始睡觉",
            systemImageName: "moon.stars.fill"
        )
    }
}
