import Foundation
import Observation

@MainActor
@Observable
public final class RoutineStore {
    public static let shared = RoutineStore()

    public var state: RoutinePersistedState

    private let fileURL: URL
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    private init() {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        self.fileURL = docs.appendingPathComponent("routine_state_v1.json")

        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted]
        self.encoder = enc

        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        self.decoder = dec

        if let data = try? Data(contentsOf: fileURL),
           let loaded = try? dec.decode(RoutinePersistedState.self, from: data) {
            self.state = loaded
        } else {
            // 100% clean fresh state — NEVER fabricates fake sleep or work entries!
            self.state = .fresh
        }
    }

    public func save() {
        guard let data = try? encoder.encode(state) else { return }
        try? data.write(to: fileURL, options: [.atomic])
    }

    // MARK: - Date Helpers

    public static func dateKey(for date: Date = Date()) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f.string(from: date)
    }

    public static func startOfDay(_ date: Date = Date()) -> Date {
        Calendar.current.startOfDay(for: date)
    }

    public static func hhmm(for date: Date) -> String {
        let f = DateFormatter()
        f.dateFormat = "HH:mm"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f.string(from: date)
    }

    public static func parseHHMM(_ hhmm: String) -> Int {
        let parts = hhmm.split(separator: ":")
        let h = Int(parts.first ?? "0") ?? 0
        let m = parts.count > 1 ? (Int(parts[1]) ?? 0) : 0
        return h * 60 + m
    }

    public static func formatMinutes(_ minutes: Int) -> String {
        let clamped = max(0, minutes)
        let h = clamped / 60
        let m = clamped % 60
        if h == 0 { return "\(m)m" }
        if m == 0 { return "\(h)h" }
        return "\(h)h \(m)m"
    }

    public static func formatHours(_ minutes: Int) -> String {
        String(format: "%.1fh", Double(max(0, minutes)) / 60.0)
    }

    public static func bedTimeHHMM(wakeHHMM: String, sleepHours: Double) -> String {
        let wakeMin = parseHHMM(wakeHHMM)
        let raw = wakeMin - Int(sleepHours * 60)
        let norm = ((raw % 1440) + 1440) % 1440
        return String(format: "%02d:%02d", norm / 60, norm % 60)
    }

    // MARK: - Active Entry & Day Mode

    public var activeEntry: TimeEntry? {
        state.entries.last(where: { $0.endAt == nil })
    }

    public var currentCategory: ModuleCategory {
        activeEntry?.category ?? .life
    }

    public func dayMode(for date: Date = Date()) -> DayMode {
        let key = Self.dateKey(for: date)
        if let override = state.settings.dayModeOverrides[key] {
            return override
        }
        let weekday = Calendar.current.component(.weekday, from: date)
        // 1 = Sunday, 7 = Saturday
        return (weekday == 1 || weekday == 7) ? .holiday : .workday
    }

    public func toggleDayMode(for date: Date = Date()) {
        let key = Self.dateKey(for: date)
        let next: DayMode = dayMode(for: date) == .holiday ? .workday : .holiday
        state.settings.dayModeOverrides[key] = next
        save()
        syncLiveActivity()
    }

    public func setDayMode(_ mode: DayMode, for date: Date = Date()) {
        let key = Self.dateKey(for: date)
        state.settings.dayModeOverrides[key] = mode
        save()
        syncLiveActivity()
    }

    // MARK: - 00:00 Midnight Reset & 24h Real Accounting

    public func summary(for date: Date = Date(), now: Date = Date()) -> DaySummary {
        let key = Self.dateKey(for: date)
        let todayKey = Self.dateKey(for: now)
        let mode = dayMode(for: date)
        let dayStart = Self.startOfDay(date)
        let dayEnd = Calendar.current.date(byAdding: .day, value: 1, to: dayStart) ?? dayStart.addingTimeInterval(86400)

        var sleepMins = 0
        var inDaySleepMins = 0
        var workMins = 0
        var learnMins = 0
        var explicitLifeMins = 0
        var wakeMin: Int?

        for entry in state.entries {
            let start = entry.startAt
            let end = entry.endAt ?? now
            guard end > start else { continue }

            if entry.category == .sleep {
                let endKey = Self.dateKey(for: end)
                let startKey = Self.dateKey(for: start)
                let ongoingToday = entry.endAt == nil && (endKey == key || startKey == key)
                if endKey == key || ongoingToday {
                    sleepMins += Int(end.timeIntervalSince(start) / 60)
                    let cStart = max(start, dayStart)
                    let cEnd = min(end, dayEnd)
                    if cEnd > cStart {
                        inDaySleepMins += Int(cEnd.timeIntervalSince(cStart) / 60)
                    }
                    if entry.endAt != nil {
                        let comps = Calendar.current.dateComponents([.hour, .minute], from: end)
                        wakeMin = (comps.hour ?? 0) * 60 + (comps.minute ?? 0)
                    }
                }
                continue
            }

            let clippedStart = max(start, dayStart)
            let clippedEnd = min(end, dayEnd)
            guard clippedEnd > clippedStart else { continue }
            let mins = Int(clippedEnd.timeIntervalSince(clippedStart) / 60)

            switch entry.category {
            case .work: workMins += mins
            case .learn: learnMins += mins
            case .life: explicitLifeMins += mins
            case .sleep: break
            }
        }

        let isToday = key == todayKey
        let isPast = key < todayKey
        let rawElapsed: Int
        if isToday {
            rawElapsed = min(1440, max(0, Int(now.timeIntervalSince(dayStart) / 60)))
        } else if isPast {
            rawElapsed = 1440
        } else {
            rawElapsed = 0
        }

        let loggedInDay = min(1440, inDaySleepMins + workMins + learnMins + explicitLifeMins)
        let elapsed = max(rawElapsed, loggedInDay)

        let autoLife: Int
        if isPast {
            autoLife = max(0, 1440 - sleepMins - workMins - learnMins)
        } else {
            autoLife = max(explicitLifeMins, max(0, elapsed - inDaySleepMins - workMins - learnMins))
        }

        let sleepTarget = Int(state.settings.sleepTargetHours * 60)
        let workTarget = mode == .holiday ? 0 : Int(state.settings.workTargetHours * 60)
        let learnTarget = state.settings.learnTargetMinutes
        let lifeTarget = max(60, 1440 - sleepTarget - workTarget - learnTarget)

        return DaySummary(
            dateKey: key,
            dayMode: mode,
            sleepMinutes: sleepMins,
            workMinutes: workMins,
            learnMinutes: learnMins,
            lifeMinutes: autoLife,
            elapsedDayMinutes: elapsed,
            sleepTargetMinutes: sleepTarget,
            workTargetMinutes: workTarget,
            learnTargetMinutes: learnTarget,
            lifeTargetMinutes: lifeTarget,
            wakeTimeMinutes: wakeMin
        )
    }

    public func entries(for date: Date = Date()) -> [TimeEntry] {
        let key = Self.dateKey(for: date)
        let dayStart = Self.startOfDay(date)
        let dayEnd = Calendar.current.date(byAdding: .day, value: 1, to: dayStart) ?? dayStart.addingTimeInterval(86400)
        return state.entries.filter { entry in
            if entry.category == .sleep {
                let end = entry.endAt ?? Date()
                return Self.dateKey(for: end) == key || (entry.endAt == nil && Self.dateKey(for: entry.startAt) == key)
            }
            let end = entry.endAt ?? Date()
            return end > dayStart && entry.startAt < dayEnd
        }.sorted { $0.startAt < $1.startAt }
    }

    // MARK: - Live State Switching (App UI + Dynamic Island + Lock Screen + Shortcuts)

    public func startCategory(
        _ category: ModuleCategory,
        label: String? = nil,
        lifeDimensionId: String? = nil,
        source: EntrySource = .checkin,
        at now: Date = Date()
    ) {
        // Close any active entry first
        closeActiveEntry(at: now)

        let plannedEnd = computePlannedEnd(for: category, from: now)
        let newEntry = TimeEntry(
            category: category,
            label: label,
            lifeDimensionId: lifeDimensionId,
            startAt: now,
            endAt: nil,
            plannedEndAt: plannedEnd,
            source: source
        )
        state.entries.append(newEntry)
        save()
        syncLiveActivity()
    }

    /// Ends any active session so user seamlessly returns to default auto-Life
    public func closeActiveEntry(at now: Date = Date()) {
        for idx in state.entries.indices where state.entries[idx].endAt == nil {
            if now > state.entries[idx].startAt {
                state.entries[idx].endAt = now
            } else {
                state.entries[idx].endAt = state.entries[idx].startAt.addingTimeInterval(60)
            }
        }
        save()
        syncLiveActivity()
    }

    /// Used by Wake-Up button OR iOS Shortcuts Automation ("When Alarm Stops -> Record Wake Up")
    public func recordWakeUp(at now: Date = Date(), source: EntrySource = .checkin) {
        if let active = activeEntry, active.category == .sleep {
            closeActiveEntry(at: now)
            return
        }
        // If user forgot to tap Sleep last night, infer a clean sleep block ending now using target sleep hours
        let todaySummary = summary(for: now, now: now)
        if todaySummary.sleepMinutes == 0 {
            let inferredStart = now.addingTimeInterval(-state.settings.sleepTargetHours * 3600)
            addBackfillEntry(
                category: .sleep,
                startAt: inferredStart,
                endAt: now,
                label: source == .shortcut ? "闹钟自动起床" : "起床记录",
                source: source
            )
        }
    }

    // MARK: - Backfill ("刚刚忘了打" + Custom Time Range + AI Natural Language)

    public func addQuickPastBlock(
        category: ModuleCategory,
        minutesAgo: Int,
        label: String? = nil,
        lifeDimensionId: String? = nil,
        source: EntrySource = .backfill,
        now: Date = Date()
    ) {
        let start = now.addingTimeInterval(-Double(minutesAgo) * 60)
        addBackfillEntry(
            category: category,
            startAt: start,
            endAt: now,
            label: label,
            lifeDimensionId: lifeDimensionId,
            source: source
        )
    }

    public func addBackfillEntry(
        category: ModuleCategory,
        startAt: Date,
        endAt: Date,
        label: String? = nil,
        lifeDimensionId: String? = nil,
        source: EntrySource = .backfill
    ) {
        guard endAt > startAt else { return }
        let newEntry = TimeEntry(
            category: category,
            label: label,
            lifeDimensionId: lifeDimensionId,
            startAt: startAt,
            endAt: endAt,
            source: source
        )
        state.entries = resolveOverlaps(existing: state.entries, incoming: newEntry)
        save()
        syncLiveActivity()
    }

    public func deleteEntry(id: String) {
        state.entries.removeAll { $0.id == id }
        save()
        syncLiveActivity()
    }

    private func resolveOverlaps(existing: [TimeEntry], incoming: TimeEntry) -> [TimeEntry] {
        guard let newEnd = incoming.endAt else { return existing + [incoming] }
        let newStart = incoming.startAt
        var next: [TimeEntry] = []

        for item in existing {
            if item.id == incoming.id { continue }
            guard let e = item.endAt else {
                next.append(item)
                continue
            }
            let s = item.startAt
            if e <= newStart || s >= newEnd {
                next.append(item)
            } else if s >= newStart && e <= newEnd {
                continue
            } else if s < newStart && e <= newEnd {
                var copy = item
                copy.endAt = newStart
                next.append(copy)
            } else if s >= newStart && e > newEnd {
                var copy = item
                copy.startAt = newEnd
                next.append(copy)
            } else {
                var left = item
                left.endAt = newStart
                var right = item
                right.id = UUID().uuidString
                right.startAt = newEnd
                next.append(left)
                next.append(right)
            }
        }
        next.append(incoming)
        return next.sorted { $0.startAt < $1.startAt }
    }

    // MARK: - Evening Quick Reconcile

    public func saveQuickReconcile(
        date: Date = Date(),
        mode: DayMode,
        sleepHours: Double,
        wakeHHMM: String,
        workHours: Double,
        learnMinutes: Int,
        lifeDimensionIds: [String],
        customTags: [String],
        smile: String
    ) {
        let key = Self.dateKey(for: date)
        let dayStart = Self.startOfDay(date)
        let dayEnd = Calendar.current.date(byAdding: .day, value: 1, to: dayStart) ?? dayStart.addingTimeInterval(86400)

        // Replace closed entries of target date with clean reconciled blocks
        state.entries.removeAll { entry in
            guard let end = entry.endAt else { return false }
            if entry.category == .sleep {
                return Self.dateKey(for: end) == key
            }
            return end > dayStart && entry.startAt < dayEnd
        }

        if sleepHours > 0 {
            let wakeMin = Self.parseHHMM(wakeHHMM)
            let wakeDate = dayStart.addingTimeInterval(Double(wakeMin) * 60)
            let sleepStart = wakeDate.addingTimeInterval(-sleepHours * 3600)
            state.entries.append(
                TimeEntry(category: .sleep, label: "晚间对账", startAt: sleepStart, endAt: wakeDate, source: .backfill)
            )
        }

        if mode == .workday && workHours > 0 {
            let workStart = dayStart.addingTimeInterval(9.5 * 3600)
            let workEnd = workStart.addingTimeInterval(workHours * 3600)
            state.entries.append(
                TimeEntry(category: .work, label: "晚间对账", startAt: workStart, endAt: workEnd, source: .backfill)
            )
        }

        if learnMinutes > 0 {
            let learnStart = dayStart.addingTimeInterval(20 * 3600)
            let learnEnd = learnStart.addingTimeInterval(Double(learnMinutes) * 60)
            state.entries.append(
                TimeEntry(
                    category: .learn,
                    label: state.settings.learningTracks.first,
                    startAt: learnStart,
                    endAt: learnEnd,
                    source: .backfill
                )
            )
        }

        state.entries.sort { $0.startAt < $1.startAt }
        state.settings.dayModeOverrides[key] = mode

        let review = DailyReview(
            dateKey: key,
            lifeDimensionIds: lifeDimensionIds,
            customLifeTags: customTags,
            smile: smile.trimmingCharacters(in: .whitespacesAndNewlines),
            completedAt: Date()
        )
        state.reviews.removeAll { $0.dateKey == key }
        state.reviews.append(review)

        // Auto-mark practicing adjustments for today
        evaluateAdjustments(for: date)

        save()
        syncLiveActivity()
    }

    // MARK: - Weekly Diagnosis & Adjustments

    public func last7Summaries(endingAt endDate: Date = Date()) -> [DaySummary] {
        (0..<7).reversed().compactMap { offset in
            guard let d = Calendar.current.date(byAdding: .day, value: -offset, to: endDate) else { return nil }
            return summary(for: d, now: endDate)
        }
    }

    public func ruleBasedRecommendations() -> [RoutineAdjustment] {
        let week = last7Summaries()
        let sleepDays = week.filter { $0.sleepMinutes > 0 }
        let avgSleepH = sleepDays.isEmpty ? 0 : Double(sleepDays.reduce(0) { $0 + $1.sleepMinutes }) / Double(sleepDays.count) / 60.0
        let wakeMins = week.compactMap { $0.wakeTimeMinutes }
        let targetWake = Self.parseHHMM(state.settings.wakeTargetHHMM)

        var recs: [RoutineAdjustment] = []

        if !wakeMins.isEmpty {
            let avgWake = wakeMins.reduce(0, +) / wakeMins.count
            if avgWake > targetWake + 15 {
                let nextWake = max(targetWake, avgWake - 15)
                let hhmm = String(format: "%02d:%02d", nextWake / 60, nextWake % 60)
                recs.append(RoutineAdjustment(
                    title: "起床提前 15 分钟至 \(hhmm)",
                    category: .sleep,
                    reason: "近 7 天平均 \(String(format: "%02d:%02d", avgWake / 60, avgWake % 60)) 起床，每次只调 15 分钟最容易稳住。",
                    cueWhen: "当 \(hhmm) 闹钟响起",
                    actionThen: "立刻起身喝一杯温水并拉开窗帘",
                    targetValue: hhmm
                ))
            }
        } else if avgSleepH == 0 {
            recs.append(RoutineAdjustment(
                title: "固定每天 \(state.settings.wakeTargetHHMM) 起床",
                category: .sleep,
                reason: "先用 iOS 快捷指令绑定起床闹钟，连续记录 7 天真实作息基线。",
                cueWhen: "当 \(state.settings.wakeTargetHHMM) 闹钟停止",
                actionThen: "自动记录起床并开始清醒的一天",
                targetValue: state.settings.wakeTargetHHMM
            ))
        }

        let avgLearnM = week.reduce(0) { $0 + $1.learnMinutes } / 7
        if avgLearnM < state.settings.learnTargetMinutes {
            let nextStep = avgLearnM == 0 ? 20 : min(state.settings.learnTargetMinutes, avgLearnM + 15)
            let track = state.settings.learningTracks.first ?? "专注学习"
            recs.append(RoutineAdjustment(
                title: "每天 \(track) \(nextStep) 分钟",
                category: .learn,
                reason: "近 7 天日均学习 \(avgLearnM)m，先从无痛小剂量起步。",
                cueWhen: "当晚饭后收拾完桌面",
                actionThen: "在灵动岛点一下「学习」专注 \(nextStep) 分钟",
                targetValue: "\(nextStep)"
            ))
        }

        return recs
    }

    public func adoptAdjustment(_ adj: RoutineAdjustment) {
        if !state.adjustments.contains(where: { $0.title == adj.title && !$0.isStabilized }) {
            state.adjustments.insert(adj, at: 0)
            save()
        }
    }

    public func stabilizeAdjustment(id: String) {
        if let idx = state.adjustments.firstIndex(where: { $0.id == id }) {
            state.adjustments[idx].isStabilized = true
            save()
        }
    }

    public func removeAdjustment(id: String) {
        state.adjustments.removeAll { $0.id == id }
        save()
    }

    private func evaluateAdjustments(for date: Date) {
        let key = Self.dateKey(for: date)
        let s = summary(for: date)
        for idx in state.adjustments.indices where !state.adjustments[idx].isStabilized {
            var passed = false
            switch state.adjustments[idx].category {
            case .sleep:
                if let wake = s.wakeTimeMinutes, !state.adjustments[idx].targetValue.isEmpty {
                    passed = wake <= Self.parseHHMM(state.adjustments[idx].targetValue) + 15
                }
            case .learn:
                let targetM = Int(state.adjustments[idx].targetValue) ?? 20
                passed = s.learnMinutes >= targetM
            case .work:
                passed = s.workMinutes <= s.workTargetMinutes + 30
            case .life:
                passed = s.lifeMinutes >= 120
            }
            if passed && !state.adjustments[idx].completedDateKeys.contains(key) {
                state.adjustments[idx].completedDateKeys.append(key)
            }
        }
    }

    // MARK: - Onboarding & Settings

    public func completeOnboarding(wakeHHMM: String) {
        state.settings.wakeTargetHHMM = wakeHHMM
        state.settings.onboardingDone = true
        save()
        syncLiveActivity()
        Task {
            await NotificationManager.shared.rescheduleAll(using: state)
        }
    }

    public func addCustomLifeTag(_ tag: String) {
        let trimmed = tag.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !state.settings.customLifeTags.contains(trimmed) else { return }
        state.settings.customLifeTags.append(trimmed)
        save()
    }

    public func addLearningTrack(_ name: String) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !state.settings.learningTracks.contains(trimmed) else { return }
        state.settings.learningTracks.append(trimmed)
        save()
    }

    public func exportCSV() -> String {
        var lines = ["id,category,label,startAt,endAt,source"]
        let iso = ISO8601DateFormatter()
        for e in state.entries {
            let s = iso.string(from: e.startAt)
            let en = e.endAt.map { iso.string(from: $0) } ?? ""
            let lbl = (e.label ?? "").replacingOccurrences(of: "\"", with: "\"\"")
            lines.append("\"\(e.id)\",\"\(e.category.rawValue)\",\"\(lbl)\",\"\(s)\",\"\(en)\",\"\(e.source.rawValue)\"")
        }
        return lines.joined(separator: "\n")
    }

    // MARK: - Helpers

    private func computePlannedEnd(for category: ModuleCategory, from start: Date) -> Date {
        switch category {
        case .sleep:
            let wakeMin = Self.parseHHMM(state.settings.wakeTargetHHMM)
            var candidate = Self.startOfDay(start).addingTimeInterval(Double(wakeMin) * 60)
            if candidate <= start {
                candidate = candidate.addingTimeInterval(86400)
            }
            return candidate
        case .work:
            return start.addingTimeInterval(state.settings.workTargetHours * 3600)
        case .learn:
            return start.addingTimeInterval(Double(max(20, state.settings.learnTargetMinutes)) * 60)
        case .life:
            return start.addingTimeInterval(3600)
        }
    }

    public func syncLiveActivity() {
        #if !WIDGET_EXTENSION
        guard state.settings.autoStartLiveActivity else { return }
        let s = summary()
        let active = activeEntry
        let subtitle: String
        if let active {
            subtitle = active.label ?? "正在\(active.category.label)"
        } else {
            subtitle = "自动计入 · 点下方切换"
        }
        let contentState = RoutineActivityAttributes.ContentState(
            category: active?.category ?? .life,
            subtitle: subtitle,
            startedAt: active?.startAt ?? Self.startOfDay(),
            isAutoLife: active == nil,
            dayMode: s.dayMode,
            sleepMinutesToday: s.sleepMinutes,
            workMinutesToday: s.workMinutes,
            learnMinutesToday: s.learnMinutes,
            lifeMinutesToday: s.lifeMinutes
        )
        LiveActivityManager.shared.upsert(dayKey: s.dateKey, state: contentState)
        #endif
    }
}
