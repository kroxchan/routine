import SwiftUI

struct TodayView: View {
    @Environment(RoutineStore.self) private var store
    var onGoAdjust: () -> Void

    @State private var showBackfill = false
    @State private var showReconcile = false
    @State private var showLearnPicker = false
    @State private var showLifeTagSheet = false
    @State private var customTagInput = ""
    @State private var islandActive = LiveActivityManager.shared.hasActiveIsland

    private let columns = [
        GridItem(.flexible(), spacing: 12),
        GridItem(.flexible(), spacing: 12),
    ]

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let now = context.date
            let summary = store.summary(for: now, now: now)
            let active = store.activeEntry
            let currentCategory = active?.category ?? .life
            let isHoliday = summary.dayMode == .holiday

            ZStack {
                Color(hex: "#F2F3F7").ignoresSafeArea()

                ScrollView(showsIndicators: false) {
                    VStack(spacing: 16) {
                        // 1. Clean Top Header
                        topBar(now: now, isHoliday: isHoliday)

                        // 2. Full-Color Sculpted Hero Card + 00:00-24:00 Reset Bar
                        heroCard(now: now, summary: summary, active: active, currentCategory: currentCategory)

                        // 3. 2x2 Tactile Progress & Switch Tiles (Always Visible)
                        LazyVGrid(columns: columns, spacing: 12) {
                            ForEach(ModuleCategory.allCases) { cat in
                                moduleTile(
                                    category: cat,
                                    summary: summary,
                                    active: active,
                                    isHoliday: isHoliday
                                )
                            }
                        }

                        // 4. Quick Backfill / AI 1-Sentence Log Strip
                        HStack(spacing: 10) {
                            Button {
                                showBackfill = true
                            } label: {
                                HStack(spacing: 8) {
                                    Image(systemName: "clock.arrow.circlepath")
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(Color(hex: "#4F57DB"))
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text("忘了打卡？补记一段")
                                            .font(.system(size: 13.5, weight: .bold))
                                            .foregroundStyle(Color(hex: "#0F172A"))
                                        Text("一键追认或 AI 一句话记账")
                                            .font(.system(size: 11))
                                            .foregroundStyle(Color(hex: "#64748B"))
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundStyle(Color(hex: "#94A3B8"))
                                }
                                .padding(.horizontal, 14)
                                .padding(.vertical, 12)
                                .background(.white, in: RoundedRectangle(cornerRadius: 18))
                                .shadow(color: .black.opacity(0.03), radius: 8, y: 2)
                            }
                            .buttonStyle(.plain)
                        }

                        // 5. Dan Koe Identity / Adjustment Direct Link
                        Button {
                            onGoAdjust()
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "sparkles")
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(Color(hex: "#4F57DB"))
                                    .frame(width: 34, height: 34)
                                    .background(Color(hex: "#EEF0FF"), in: RoundedRectangle(cornerRadius: 11))

                                VStack(alignment: .leading, spacing: 2) {
                                    let activeCount = store.state.adjustments.filter { !$0.isStabilized }.count
                                    Text(
                                        activeCount > 0
                                            ? "本周在练 (\(activeCount) 项) · 点此看作息调整"
                                            : "作息诊断 & AI 教练微调"
                                    )
                                    .font(.system(size: 11.5, weight: .semibold))
                                    .foregroundStyle(Color(hex: "#4F57DB"))

                                    Text(
                                        !store.state.identity.identityStatement.isEmpty
                                            ? store.state.identity.identityStatement
                                            : (store.state.adjustments.first(where: { !$0.isStabilized })?.title
                                                ?? "基于你的真实作息生成下一步微调")
                                    )
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(Color(hex: "#0F172A"))
                                    .lineLimit(1)
                                }
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(Color(hex: "#94A3B8"))
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 12)
                            .background(.white, in: RoundedRectangle(cornerRadius: 18))
                            .shadow(color: .black.opacity(0.03), radius: 8, y: 2)
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 18)
                    .padding(.top, 10)
                    .padding(.bottom, 24)
                }
            }
            .sheet(isPresented: $showBackfill) {
                BackfillSheet()
            }
            .sheet(isPresented: $showReconcile) {
                ReconcileView()
            }
            .sheet(isPresented: $showLearnPicker) {
                learnPickerSheet
                    .presentationDetents([.medium])
            }
            .sheet(isPresented: $showLifeTagSheet) {
                lifeOptionalTagSheet
                    .presentationDetents([.medium, .large])
            }
        }
    }

    // MARK: - Subviews

    private func topBar(now: Date, isHoliday: Bool) -> some View {
        let df = DateFormatter()
        df.locale = Locale(identifier: "zh_CN")
        df.dateFormat = "M月d日"
        let weekdayDf = DateFormatter()
        weekdayDf.locale = Locale(identifier: "zh_CN")
        weekdayDf.dateFormat = "EEE"

        return HStack(spacing: 8) {
            Text(df.string(from: now))
                .font(.system(size: 26, weight: .bold))
                .foregroundStyle(Color(hex: "#0F172A"))

            Button {
                store.toggleDayMode(for: now)
            } label: {
                Text("\(weekdayDf.string(from: now)) · \(isHoliday ? "休息日" : "工作日")")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(isHoliday ? Color(hex: "#0E6245") : Color(hex: "#334155"))
                    .padding(.horizontal, 10)
                    .frame(height: 28)
                    .background(isHoliday ? Color(hex: "#E7F6EF") : .white, in: Capsule())
                    .overlay(Capsule().stroke(Color.black.opacity(0.06), lineWidth: 1))
            }
            .buttonStyle(.plain)

            Spacer()

            Button {
                showReconcile = true
            } label: {
                let done = store.state.reviews.contains { $0.dateKey == RoutineStore.dateKey(for: now) }
                HStack(spacing: 4) {
                    if done {
                        Image(systemName: "checkmark")
                            .font(.system(size: 11, weight: .bold))
                    }
                    Text(done ? "已对账" : "晚间对账")
                        .font(.system(size: 13, weight: .semibold))
                }
                .foregroundStyle(done ? Color(hex: "#0E6245") : .white)
                .padding(.horizontal, 13)
                .frame(height: 34)
                .background(done ? Color(hex: "#E7F6EF") : Color(hex: "#0F172A"), in: Capsule())
            }
            .buttonStyle(.plain)
        }
    }

    private func heroCard(
        now: Date,
        summary: DaySummary,
        active: TimeEntry?,
        currentCategory: ModuleCategory
    ) -> some View {
        let minsLeft = max(1, 1440 - summary.elapsedDayMinutes)
        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(.white)
                            .frame(width: 7, height: 7)
                        Text(
                            active == nil
                                ? "此刻 · 自由生活（自动计入）"
                                : "此刻 · 正在\(currentCategory.label)"
                        )
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(.white.opacity(0.88))
                    }

                    if let active {
                        let elapsed = max(0, Int(now.timeIntervalSince(active.startAt)))
                        Text(formatClock(elapsed))
                            .font(.system(size: 40, weight: .bold, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(.white)
                        Text("\(RoutineStore.hhmm(for: active.startAt)) 开始\(active.label.map { " · \($0)" } ?? "")")
                            .font(.system(size: 12.5))
                            .foregroundStyle(.white.opacity(0.8))
                    } else {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(RoutineStore.formatHours(summary.lifeMinutes))
                                .font(.system(size: 38, weight: .bold, design: .rounded))
                                .monospacedDigit()
                                .foregroundStyle(.white)
                            Text("/ \(RoutineStore.formatHours(summary.lifeTargetMinutes))")
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(.white.opacity(0.72))
                        }
                        Text("距 00:00 清空重置还剩 \(RoutineStore.formatMinutes(minsLeft))")
                            .font(.system(size: 12.5))
                            .foregroundStyle(.white.opacity(0.82))
                    }
                }

                Spacer()

                if let active {
                    Button {
                        if active.category == .sleep {
                            store.recordWakeUp(at: now)
                        } else {
                            store.closeActiveEntry(at: now)
                        }
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: active.category == .sleep ? "sun.max.fill" : "stop.fill")
                                .font(.system(size: 12, weight: .bold))
                            Text(active.category == .sleep ? "起床" : "结束")
                                .font(.system(size: 13.5, weight: .bold))
                        }
                        .foregroundStyle(Color(hex: "#0F172A"))
                        .padding(.horizontal, 15)
                        .frame(height: 38)
                        .background(.white, in: Capsule())
                        .shadow(color: .black.opacity(0.15), radius: 8, y: 3)
                    }
                    .buttonStyle(.plain)
                } else {
                    Button {
                        store.syncLiveActivity()
                        islandActive = LiveActivityManager.shared.hasActiveIsland
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "capsule.portrait.tophalf.filled")
                                .font(.system(size: 12))
                            Text(islandActive ? "灵动岛运行中" : "开启灵动岛")
                                .font(.system(size: 12, weight: .semibold))
                        }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12)
                        .frame(height: 34)
                        .background(.white.opacity(0.18), in: Capsule())
                        .overlay(Capsule().stroke(.white.opacity(0.25), lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }

            // Integrated 00:00 -> 24:00 Stacked Day Progress Bar
            VStack(spacing: 6) {
                GeometryReader { geo in
                    let totalW = geo.size.width
                    HStack(spacing: 1.5) {
                        if summary.sleepMinutes > 0 {
                            Capsule().fill(Color(hex: "#A5B4FC"))
                                .frame(width: max(4, totalW * CGFloat(summary.sleepMinutes) / 1440.0))
                        }
                        if summary.workMinutes > 0 {
                            Capsule().fill(Color(hex: "#CBD5E1"))
                                .frame(width: max(4, totalW * CGFloat(summary.workMinutes) / 1440.0))
                        }
                        if summary.learnMinutes > 0 {
                            Capsule().fill(Color(hex: "#FCD34D"))
                                .frame(width: max(4, totalW * CGFloat(summary.learnMinutes) / 1440.0))
                        }
                        if summary.lifeMinutes > 0 {
                            Capsule().fill(Color(hex: "#6EE7B7"))
                                .frame(width: max(4, totalW * CGFloat(summary.lifeMinutes) / 1440.0))
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(1.5)
                    .background(Color.black.opacity(0.22), in: Capsule())
                }
                .frame(height: 9)

                HStack {
                    Text("00:00 清空")
                    Spacer()
                    Text("此刻 \(RoutineStore.hhmm(for: now))")
                    Spacer()
                    Text("24:00 重置")
                }
                .font(.system(size: 11, weight: .medium))
                .monospacedDigit()
                .foregroundStyle(.white.opacity(0.86))
            }
            .padding(.top, 4)
        }
        .padding(18)
        .background(
            LinearGradient(
                colors: heroGradientColors(for: currentCategory),
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ),
            in: RoundedRectangle(cornerRadius: 26)
        )
        .shadow(color: currentCategory.color.opacity(0.28), radius: 18, y: 8)
    }

    private func moduleTile(
        category: ModuleCategory,
        summary: DaySummary,
        active: TimeEntry?,
        isHoliday: Bool
    ) -> some View {
        let isActive: Bool = (active?.category == category) || (active == nil && category == .life)
        let mins: Int = {
            switch category {
            case .sleep: return summary.sleepMinutes
            case .work: return summary.workMinutes
            case .learn: return summary.learnMinutes
            case .life: return summary.lifeMinutes
            }
        }()
        let targetMins: Int = {
            switch category {
            case .sleep: return summary.sleepTargetMinutes
            case .work: return summary.workTargetMinutes
            case .learn: return summary.learnTargetMinutes
            case .life: return summary.lifeTargetMinutes
            }
        }()
        let ratio = targetMins > 0 ? min(1.0, Double(mins) / Double(targetMins)) : (mins > 0 ? 1.0 : 0.0)

        let valueText: String = {
            if category == .work && isHoliday && mins == 0 { return "休息" }
            if category == .learn && mins < 60 { return "\(mins)m" }
            return RoutineStore.formatHours(mins)
        }()
        let targetText: String = {
            if category == .work && isHoliday { return "/ 0h" }
            if category == .learn { return "/ \(targetMins)m" }
            return "/ \(RoutineStore.formatHours(targetMins))"
        }()
        let actionLabel: String = {
            if active?.category == category {
                switch category {
                case .sleep: return "起床"
                case .work: return "下班"
                case .learn: return "结束"
                case .life: return "标维度"
                }
            }
            if category == .life {
                return active == nil ? "标维度" : "切生活"
            }
            return category.label
        }()

        return Button {
            handleTileTap(category: category, active: active)
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Image(systemName: category.symbolName)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(category.color)
                        .frame(width: 34, height: 34)
                        .background(.white, in: RoundedRectangle(cornerRadius: 11))
                        .shadow(color: .black.opacity(0.05), radius: 4, y: 2)

                    Spacer()

                    HStack(spacing: 3) {
                        if !isActive {
                            Image(systemName: "play.fill")
                                .font(.system(size: 9))
                        }
                        Text(actionLabel)
                            .font(.system(size: 11.5, weight: .bold))
                    }
                    .foregroundStyle(isActive ? .white : Color(hex: "#0F172A"))
                    .padding(.horizontal, 10)
                    .frame(height: 26)
                    .background(isActive ? category.color : .white, in: Capsule())
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text(category.label)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(category.color.opacity(0.88))

                    HStack(alignment: .firstTextBaseline, spacing: 3) {
                        Text(valueText)
                            .font(.system(size: 24, weight: .bold, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(Color(hex: "#0F172A"))
                        Text(targetText)
                            .font(.system(size: 12, weight: .medium))
                            .monospacedDigit()
                            .foregroundStyle(Color(hex: "#64748B"))
                    }
                }

                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(category.color.opacity(0.16))
                        if ratio > 0 {
                            Capsule()
                                .fill(category.color)
                                .frame(width: max(8, geo.size.width * CGFloat(ratio)))
                        }
                    }
                }
                .frame(height: 8)
            }
            .padding(14)
            .background(category.tintColor, in: RoundedRectangle(cornerRadius: 22))
            .overlay(
                RoundedRectangle(cornerRadius: 22)
                    .stroke(isActive ? category.color : category.color.opacity(0.22), lineWidth: isActive ? 2 : 1)
            )
            .shadow(color: .black.opacity(0.03), radius: 8, y: 3)
        }
        .buttonStyle(.plain)
    }

    private func handleTileTap(category: ModuleCategory, active: TimeEntry?) {
        if let active, active.category == category {
            if category == .sleep {
                store.recordWakeUp()
            } else if category == .life {
                showLifeTagSheet = true
            } else {
                store.closeActiveEntry()
            }
            return
        }

        switch category {
        case .sleep, .work:
            store.startCategory(category)
        case .learn:
            if store.state.settings.learningTracks.isEmpty {
                store.startCategory(.learn)
            } else {
                showLearnPicker = true
            }
        case .life:
            // NEVER forces picking a dimension!
            if active != nil {
                store.closeActiveEntry()
            } else {
                showLifeTagSheet = true
            }
        }
    }

    private var learnPickerSheet: some View {
        NavigationStack {
            List {
                Section("选一个学习方向直接开练") {
                    ForEach(store.state.settings.learningTracks, id: \.self) { track in
                        Button {
                            store.startCategory(.learn, label: track)
                            showLearnPicker = false
                        } label: {
                            HStack {
                                Image(systemName: "book.fill")
                                    .foregroundStyle(ModuleCategory.learn.color)
                                Text(track)
                                    .font(.system(size: 16, weight: .semibold))
                                    .foregroundStyle(Color(hex: "#0F172A"))
                                Spacer()
                                Image(systemName: "play.circle.fill")
                                    .foregroundStyle(ModuleCategory.learn.color)
                            }
                            .padding(.vertical, 4)
                        }
                    }
                    Button {
                        store.startCategory(.learn, label: "自由学习")
                        showLearnPicker = false
                    } label: {
                        Text("不选具体项目，直接开始学习")
                            .foregroundStyle(Color(hex: "#475569"))
                    }
                }
            }
            .navigationTitle("开始学习")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private var lifeOptionalTagSheet: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    // Always let user stay in free untagged Life in 1 tap!
                    Button {
                        store.closeActiveEntry()
                        showLifeTagSheet = false
                    } label: {
                        HStack {
                            Image(systemName: "leaf.fill")
                            Text("保持自由生活（不标维度，自动计入）")
                                .font(.system(size: 15, weight: .semibold))
                        }
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(ModuleCategory.life.color, in: RoundedRectangle(cornerRadius: 16))
                    }
                    .buttonStyle(.plain)

                    VStack(alignment: .leading, spacing: 10) {
                        Text("常用生活标签（可自定义）")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(Color(hex: "#64748B"))

                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 8)], spacing: 8) {
                            ForEach(store.state.settings.customLifeTags, id: \.self) { tag in
                                Button {
                                    store.startCategory(.life, label: tag)
                                    showLifeTagSheet = false
                                } label: {
                                    Text(tag)
                                        .font(.system(size: 13.5, weight: .semibold))
                                        .foregroundStyle(Color(hex: "#0F172A"))
                                        .frame(maxWidth: .infinity)
                                        .frame(height: 38)
                                        .background(Color(hex: "#F1F5F9"), in: RoundedRectangle(cornerRadius: 12))
                                }
                                .buttonStyle(.plain)
                            }
                        }

                        HStack(spacing: 8) {
                            TextField("新增自定义标签（如：遛狗、发呆）", text: $customTagInput)
                                .textFieldStyle(.roundedBorder)
                            Button("开始") {
                                let trimmed = customTagInput.trimmingCharacters(in: .whitespacesAndNewlines)
                                guard !trimmed.isEmpty else { return }
                                store.addCustomLifeTag(trimmed)
                                store.startCategory(.life, label: trimmed)
                                customTagInput = ""
                                showLifeTagSheet = false
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(ModuleCategory.life.color)
                        }
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Text("3F · 3H · 3S 生活九维（可选）")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(Color(hex: "#64748B"))

                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                            ForEach(store.state.lifeDimensions) { dim in
                                Button {
                                    store.startCategory(.life, label: dim.nameZh, lifeDimensionId: dim.id)
                                    showLifeTagSheet = false
                                } label: {
                                    HStack(spacing: 5) {
                                        Image(systemName: dim.symbolName)
                                            .font(.system(size: 12))
                                        Text(dim.nameZh)
                                            .font(.system(size: 13, weight: .semibold))
                                    }
                                    .foregroundStyle(Color(hex: "#0A4430"))
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 40)
                                    .background(Color(hex: "#ECF9F3"), in: RoundedRectangle(cornerRadius: 12))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(20)
            }
            .navigationTitle("生活记录（不强制分类）")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("关闭") { showLifeTagSheet = false }
                }
            }
        }
    }

    private func heroGradientColors(for category: ModuleCategory) -> [Color] {
        switch category {
        case .sleep: return [Color(hex: "#353CA8"), Color(hex: "#4F57DB")]
        case .work: return [Color(hex: "#1E293B"), Color(hex: "#334155")]
        case .learn: return [Color(hex: "#B45309"), Color(hex: "#D97706")]
        case .life: return [Color(hex: "#0F6A4A"), Color(hex: "#158A60")]
        }
    }

    private func formatClock(_ totalSeconds: Int) -> String {
        let h = totalSeconds / 3600
        let m = (totalSeconds % 3600) / 60
        let s = totalSeconds % 60
        if h > 0 {
            return String(format: "%d:%02d:%02d", h, m, s)
        }
        return String(format: "%02d:%02d", m, s)
    }
}
