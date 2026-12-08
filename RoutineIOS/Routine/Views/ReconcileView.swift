import SwiftUI

struct ReconcileView: View {
    @Environment(RoutineStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var mode: DayMode = .workday
    @State private var sleepHours: Double = 8.0
    @State private var wakeHHMM: String = "07:30"
    @State private var workHours: Double = 8.0
    @State private var learnMinutes: Int = 30
    @State private var selectedDims: Set<String> = []
    @State private var smile: String = ""

    private let wakeCycle = ["07:00", "07:30", "08:00", "08:15", "08:30", "09:00"]
    private let quickSmiles = ["喝到好喝的", "看到好风景", "完成今日计划"]

    private var effectiveWorkHours: Double { mode == .holiday ? 0 : workHours }
    private var autoLifeHours: Double {
        max(0, 24.0 - sleepHours - effectiveWorkHours - Double(learnMinutes) / 60.0)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    // 24h Stepper Card
                    VStack(spacing: 14) {
                        HStack {
                            Text("今日 24h 账单")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(Color(hex: "#64748B"))
                            Spacer()
                            Button {
                                mode = (mode == .holiday) ? .workday : .holiday
                                if mode == .workday && workHours == 0 {
                                    workHours = store.state.settings.workTargetHours
                                }
                            } label: {
                                Text(mode == .holiday ? "休息日（点此切工作日）" : "工作日（点此切休息日）")
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(mode == .holiday ? Color(hex: "#0E6245") : Color(hex: "#4F57DB"))
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(
                                        mode == .holiday ? Color(hex: "#E7F6EF") : Color(hex: "#F1F2FF"),
                                        in: Capsule()
                                    )
                            }
                            .buttonStyle(.plain)
                        }

                        // 24h Visual Strip
                        GeometryReader { geo in
                            let w = geo.size.width
                            HStack(spacing: 1.5) {
                                if sleepHours > 0 {
                                    Capsule().fill(ModuleCategory.sleep.color)
                                        .frame(width: w * CGFloat(sleepHours / 24.0))
                                }
                                if effectiveWorkHours > 0 {
                                    Capsule().fill(ModuleCategory.work.color)
                                        .frame(width: w * CGFloat(effectiveWorkHours / 24.0))
                                }
                                if learnMinutes > 0 {
                                    Capsule().fill(ModuleCategory.learn.color)
                                        .frame(width: max(4, w * CGFloat(Double(learnMinutes) / 1440.0)))
                                }
                                if autoLifeHours > 0 {
                                    Capsule().fill(ModuleCategory.life.color)
                                        .frame(width: w * CGFloat(autoLifeHours / 24.0))
                                }
                            }
                        }
                        .frame(height: 9)

                        Divider()

                        // Sleep Row
                        HStack {
                            Circle().fill(ModuleCategory.sleep.color).frame(width: 9, height: 9)
                            Text("睡觉").font(.system(size: 15, weight: .semibold))
                            Button {
                                let idx = wakeCycle.firstIndex(of: wakeHHMM) ?? 0
                                wakeHHMM = wakeCycle[(idx + 1) % wakeCycle.count]
                            } label: {
                                Text("\(wakeHHMM) 起")
                                    .font(.system(size: 12, weight: .semibold))
                                    .monospacedDigit()
                                    .foregroundStyle(Color(hex: "#4F57DB"))
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(Color(hex: "#F1F2FF"), in: Capsule())
                            }
                            .buttonStyle(.plain)

                            Spacer()
                            stepperControls(
                                text: String(format: "%.1fh", sleepHours),
                                onMinus: { sleepHours = max(3, sleepHours - 0.5) },
                                onPlus: { sleepHours = min(12, sleepHours + 0.5) }
                            )
                        }

                        Divider()

                        // Work Row
                        HStack {
                            Circle().fill(ModuleCategory.work.color).frame(width: 9, height: 9)
                            Text("工作").font(.system(size: 15, weight: .semibold))
                            Spacer()
                            if mode == .holiday {
                                Text("休息日免计")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(Color(hex: "#0E6245"))
                            } else {
                                stepperControls(
                                    text: String(format: "%.1fh", workHours),
                                    onMinus: { workHours = max(0, workHours - 0.5) },
                                    onPlus: { workHours = min(14, workHours + 0.5) }
                                )
                            }
                        }

                        Divider()

                        // Learn Row
                        HStack {
                            Circle().fill(ModuleCategory.learn.color).frame(width: 9, height: 9)
                            Text("学习").font(.system(size: 15, weight: .semibold))
                            Spacer()
                            stepperControls(
                                text: "\(learnMinutes)m",
                                onMinus: { learnMinutes = max(0, learnMinutes - 15) },
                                onPlus: { learnMinutes = min(240, learnMinutes + 15) }
                            )
                        }

                        Divider()

                        // Auto-settled Life Row
                        HStack {
                            Circle().fill(ModuleCategory.life.color).frame(width: 9, height: 9)
                            Text("生活").font(.system(size: 15, weight: .semibold))
                            Text("自动结算").font(.system(size: 12)).foregroundStyle(Color(hex: "#94A3B8"))
                            Spacer()
                            Text(String(format: "%.1fh", autoLifeHours))
                                .font(.system(size: 18, weight: .bold, design: .rounded))
                                .monospacedDigit()
                                .foregroundStyle(Color(hex: "#0E6245"))
                        }
                    }
                    .padding(16)
                    .background(.white, in: RoundedRectangle(cornerRadius: 22))

                    // Optional Life Dimensions
                    VStack(alignment: .leading, spacing: 10) {
                        Text("点亮今日照顾到的生活（可选）")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(Color(hex: "#64748B"))

                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                            ForEach(store.state.lifeDimensions) { dim in
                                let on = selectedDims.contains(dim.id)
                                Button {
                                    if on { selectedDims.remove(dim.id) } else { selectedDims.insert(dim.id) }
                                } label: {
                                    HStack(spacing: 4) {
                                        Image(systemName: dim.symbolName)
                                            .font(.system(size: 12))
                                        Text(dim.nameZh)
                                            .font(.system(size: 13, weight: .semibold))
                                    }
                                    .foregroundStyle(on ? Color(hex: "#0A4430") : Color(hex: "#475569"))
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 40)
                                    .background(on ? Color(hex: "#E7F6EF") : .white, in: RoundedRectangle(cornerRadius: 12))
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 12)
                                            .stroke(on ? Color(hex: "#158A60") : Color.black.opacity(0.05), lineWidth: 1)
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    // Optional Smile
                    VStack(alignment: .leading, spacing: 8) {
                        Text("今日小确幸（可选）")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(Color(hex: "#64748B"))

                        HStack(spacing: 8) {
                            ForEach(quickSmiles, id: \.self) { s in
                                Button {
                                    smile = s
                                } label: {
                                    Text(s)
                                        .font(.system(size: 12, weight: .medium))
                                        .foregroundStyle(smile == s ? .white : Color(hex: "#475569"))
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 6)
                                        .background(smile == s ? Color(hex: "#0F172A") : .white, in: Capsule())
                                }
                                .buttonStyle(.plain)
                            }
                        }

                        TextField("或者写一句...", text: $smile)
                            .padding(12)
                            .background(.white, in: RoundedRectangle(cornerRadius: 14))
                    }

                    Button {
                        store.saveQuickReconcile(
                            mode: mode,
                            sleepHours: sleepHours,
                            wakeHHMM: wakeHHMM,
                            workHours: effectiveWorkHours,
                            learnMinutes: learnMinutes,
                            lifeDimensionIds: Array(selectedDims),
                            customTags: [],
                            smile: smile
                        )
                        dismiss()
                    } label: {
                        Text("确认今日账单")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .frame(height: 52)
                            .background(Color(hex: "#0F172A"), in: RoundedRectangle(cornerRadius: 18))
                    }
                    .buttonStyle(.plain)
                }
                .padding(18)
            }
            .background(Color(hex: "#F2F3F7").ignoresSafeArea())
            .navigationTitle("晚间对账")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("关闭") { dismiss() }
                }
            }
            .onAppear { preload() }
        }
    }

    private func stepperControls(text: String, onMinus: @escaping () -> Void, onPlus: @escaping () -> Void) -> some View {
        HStack(spacing: 10) {
            Button(action: onMinus) {
                Image(systemName: "minus")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(Color(hex: "#334155"))
                    .frame(width: 32, height: 32)
                    .background(Color(hex: "#F1F5F9"), in: RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)

            Text(text)
                .font(.system(size: 16, weight: .bold, design: .rounded))
                .monospacedDigit()
                .frame(minWidth: 48)

            Button(action: onPlus) {
                Image(systemName: "plus")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(Color(hex: "#334155"))
                    .frame(width: 32, height: 32)
                    .background(Color(hex: "#F1F5F9"), in: RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)
        }
    }

    private func preload() {
        let s = store.summary()
        mode = s.dayMode
        sleepHours = s.sleepMinutes > 0
            ? (Double(s.sleepMinutes) / 60.0 * 2).rounded() / 2
            : store.state.settings.sleepTargetHours
        if let wake = s.wakeTimeMinutes {
            wakeHHMM = String(format: "%02d:%02d", wake / 60, wake % 60)
        } else {
            wakeHHMM = store.state.settings.wakeTargetHHMM
        }
        workHours = mode == .holiday
            ? 0
            : (s.workMinutes > 0 ? (Double(s.workMinutes) / 60.0 * 2).rounded() / 2 : store.state.settings.workTargetHours)
        learnMinutes = s.learnMinutes > 0 ? (s.learnMinutes / 15) * 15 : 0

        if let existing = store.state.reviews.first(where: { $0.dateKey == s.dateKey }) {
            selectedDims = Set(existing.lifeDimensionIds)
            smile = existing.smile
        }
    }
}
