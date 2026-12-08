import SwiftUI

struct RootView: View {
    @Environment(RoutineStore.self) private var store
    @State private var selectedTab: Int = 0

    var body: some View {
        if !store.state.settings.onboardingDone {
            OnboardingView()
        } else {
            TabView(selection: $selectedTab) {
                TodayView(onGoAdjust: { selectedTab = 1 })
                    .tabItem {
                        Label("今日", systemImage: "circle.inset.filled")
                    }
                    .tag(0)

                AdjustView()
                    .tabItem {
                        Label("调整", systemImage: "slider.horizontal.3")
                    }
                    .tag(1)

                SettingsView()
                    .tabItem {
                        Label("我的", systemImage: "safari.fill")
                    }
                    .tag(2)
            }
            .tint(Color(hex: "#0F172A"))
        }
    }
}

private struct OnboardingView: View {
    @Environment(RoutineStore.self) private var store
    @State private var wakeHHMM: String = "07:30"
    private let choices = ["07:00", "07:30", "08:00", "08:30"]

    var body: some View {
        ZStack {
            Color(hex: "#F2F3F7").ignoresSafeArea()

            VStack(alignment: .leading, spacing: 28) {
                Image(systemName: "safari.fill")
                    .font(.system(size: 26))
                    .foregroundStyle(.white)
                    .frame(width: 52, height: 52)
                    .background(Color(hex: "#0F172A"), in: RoundedRectangle(cornerRadius: 16))
                    .padding(.top, 24)

                VStack(alignment: .leading, spacing: 10) {
                    Text("8 + 8 + 8 ROUTINE")
                        .font(.system(size: 12, weight: .bold))
                        .tracking(1.6)
                        .foregroundStyle(Color(hex: "#64748B"))

                    Text("不用苦撑自律，\n用灵动岛与 24h 结构拿回自由")
                        .font(.system(size: 28, weight: .bold))
                        .foregroundStyle(Color(hex: "#0F172A"))
                        .lineSpacing(4)

                    Text("每天 0 点自动清空，锁屏和灵动岛一键切换状态；忘了打卡随时补录或让 AI 一句话记账。")
                        .font(.system(size: 14))
                        .foregroundStyle(Color(hex: "#475569"))
                        .lineSpacing(4)
                }

                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text("你理想中几点起床？")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(Color(hex: "#0F172A"))
                        Spacer()
                        Text("对应 \(RoutineStore.bedTimeHHMM(wakeHHMM: wakeHHMM, sleepHours: 8)) 入睡")
                            .font(.system(size: 12))
                            .monospacedDigit()
                            .foregroundStyle(Color(hex: "#64748B"))
                    }

                    HStack(spacing: 10) {
                        ForEach(choices, id: \.self) { t in
                            let selected = wakeHHMM == t
                            Button {
                                wakeHHMM = t
                            } label: {
                                Text(t)
                                    .font(.system(size: 15, weight: .bold, design: .rounded))
                                    .monospacedDigit()
                                    .foregroundStyle(selected ? .white : Color(hex: "#334155"))
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 48)
                                    .background(
                                        selected ? Color(hex: "#4F57DB") : Color(hex: "#F8FAFC"),
                                        in: RoundedRectangle(cornerRadius: 14)
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(18)
                .background(.white, in: RoundedRectangle(cornerRadius: 24))
                .shadow(color: .black.opacity(0.04), radius: 14, y: 4)

                Spacer()

                Button {
                    store.completeOnboarding(wakeHHMM: wakeHHMM)
                } label: {
                    HStack {
                        Text("开始我的 24 小时（启动灵动岛）")
                            .font(.system(size: 16, weight: .semibold))
                        Image(systemName: "arrow.right")
                    }
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .frame(height: 54)
                    .background(Color(hex: "#0F172A"), in: RoundedRectangle(cornerRadius: 18))
                }
                .buttonStyle(.plain)
                .padding(.bottom, 12)
            }
            .padding(.horizontal, 24)
        }
    }
}
