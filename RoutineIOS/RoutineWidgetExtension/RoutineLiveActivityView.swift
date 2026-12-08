import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

struct RoutineLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RoutineActivityAttributes.self) { context in
            // Lock Screen / Notification Banner Presentation
            LockScreenRoutineBanner(state: context.state)
                .activityBackgroundTint(Color(hex: "#0F172A"))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                // Expanded Dynamic Island
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 8) {
                        Image(systemName: context.state.category.symbolName)
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 30, height: 30)
                            .background(context.state.category.color, in: RoundedRectangle(cornerRadius: 9))
                        VStack(alignment: .leading, spacing: 1) {
                            Text(context.state.isAutoLife ? "此刻 · 生活" : "正在\(context.state.category.label)")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(.white)
                            Text(context.state.subtitle)
                                .font(.system(size: 11))
                                .foregroundStyle(.white.opacity(0.72))
                                .lineLimit(1)
                        }
                    }
                    .padding(.leading, 4)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 2) {
                        if context.state.isAutoLife {
                            Text(formatHoursCompact(context.state.lifeMinutesToday))
                                .font(.system(size: 18, weight: .bold, design: .rounded))
                                .monospacedDigit()
                                .foregroundStyle(Color(hex: "#6EE7B7"))
                            Text("今日生活")
                                .font(.system(size: 10))
                                .foregroundStyle(.white.opacity(0.65))
                        } else {
                            Text(context.state.startedAt, style: .timer)
                                .font(.system(size: 18, weight: .bold, design: .rounded))
                                .monospacedDigit()
                                .foregroundStyle(.white)
                                .multilineTextAlignment(.trailing)
                            Text(context.state.category == .sleep ? "睡眠中" : "实时计时")
                                .font(.system(size: 10))
                                .foregroundStyle(.white.opacity(0.65))
                        }
                    }
                    .padding(.trailing, 4)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    // 4 Interactive 1-Tap Switch Buttons directly inside Dynamic Island!
                    HStack(spacing: 6) {
                        IslandSwitchPill(
                            target: .sleep,
                            isCurrent: !context.state.isAutoLife && context.state.category == .sleep,
                            activeLabel: "起床"
                        )
                        IslandSwitchPill(
                            target: .work,
                            isCurrent: !context.state.isAutoLife && context.state.category == .work,
                            activeLabel: "下班"
                        )
                        IslandSwitchPill(
                            target: .learn,
                            isCurrent: !context.state.isAutoLife && context.state.category == .learn,
                            activeLabel: "结束"
                        )
                        IslandSwitchPill(
                            target: .life,
                            isCurrent: context.state.isAutoLife || context.state.category == .life,
                            activeLabel: "生活"
                        )
                    }
                    .padding(.top, 6)
                }
            } compactLeading: {
                HStack(spacing: 4) {
                    Image(systemName: context.state.category.symbolName)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(context.state.category.color)
                    Text(context.state.category.label)
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(.white)
                }
                .padding(.leading, 2)
            } compactTrailing: {
                if context.state.isAutoLife {
                    Text(formatHoursCompact(context.state.lifeMinutesToday))
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(Color(hex: "#6EE7B7"))
                        .padding(.trailing, 2)
                } else {
                    Text(context.state.startedAt, style: .timer)
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .frame(maxWidth: 52, alignment: .trailing)
                        .padding(.trailing, 2)
                }
            } minimal: {
                Image(systemName: context.state.category.symbolName)
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(context.state.category.color)
            }
        }
    }

    private func formatHoursCompact(_ mins: Int) -> String {
        String(format: "%.1fh", Double(max(0, mins)) / 60.0)
    }
}

private struct LockScreenRoutineBanner: View {
    let state: RoutineActivityAttributes.ContentState

    var body: some View {
        VStack(spacing: 12) {
            HStack(alignment: .center) {
                HStack(spacing: 10) {
                    Image(systemName: state.category.symbolName)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 34, height: 34)
                        .background(state.category.color, in: RoundedRectangle(cornerRadius: 10))

                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(state.isAutoLife ? "此刻 · 自由生活" : "此刻 · 正在\(state.category.label)")
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(.white)
                            if state.dayMode == .holiday {
                                Text("休息日")
                                    .font(.system(size: 10, weight: .semibold))
                                    .foregroundStyle(Color(hex: "#6EE7B7"))
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.white.opacity(0.12), in: Capsule())
                            }
                        }
                        Text(state.subtitle)
                            .font(.system(size: 12))
                            .foregroundStyle(.white.opacity(0.72))
                            .lineLimit(1)
                    }
                }

                Spacer()

                if state.isAutoLife {
                    Text(String(format: "%.1fh", Double(max(0, state.lifeMinutesToday)) / 60.0))
                        .font(.system(size: 22, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(Color(hex: "#6EE7B7"))
                } else {
                    Text(state.startedAt, style: .timer)
                        .font(.system(size: 22, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.trailing)
                }
            }

            // 4 Interactive 1-Tap Switch Buttons directly on Lock Screen!
            HStack(spacing: 8) {
                IslandSwitchPill(
                    target: .sleep,
                    isCurrent: !state.isAutoLife && state.category == .sleep,
                    activeLabel: "起床"
                )
                IslandSwitchPill(
                    target: .work,
                    isCurrent: !state.isAutoLife && state.category == .work,
                    activeLabel: "下班"
                )
                IslandSwitchPill(
                    target: .learn,
                    isCurrent: !state.isAutoLife && state.category == .learn,
                    activeLabel: "结束"
                )
                IslandSwitchPill(
                    target: .life,
                    isCurrent: state.isAutoLife || state.category == .life,
                    activeLabel: "生活"
                )
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
    }
}

private struct IslandSwitchPill: View {
    let target: RoutineCategoryAppEnum
    let isCurrent: Bool
    let activeLabel: String

    var body: some View {
        let mod = target.moduleCategory
        Button(intent: SwitchRoutineCategoryIntent(category: target)) {
            HStack(spacing: 4) {
                Image(systemName: mod.symbolName)
                    .font(.system(size: 11, weight: .semibold))
                Text(isCurrent ? activeLabel : mod.label)
                    .font(.system(size: 12, weight: .semibold))
            }
            .foregroundStyle(isCurrent ? .white : .white.opacity(0.9))
            .frame(maxWidth: .infinity)
            .frame(height: 32)
            .background(
                isCurrent ? mod.color : Color.white.opacity(0.14),
                in: RoundedRectangle(cornerRadius: 10)
            )
        }
        .buttonStyle(.plain)
    }
}
