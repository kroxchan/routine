import SwiftUI

struct BackfillSheet: View {
    @Environment(RoutineStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var mode: Int = 0 // 0 = AI 一句话补录, 1 = 手动补记一段
    @State private var aiInput: String = ""
    @State private var isParsing = false
    @State private var parseError: String?
    @State private var parsedResult: NLParseResponse?

    // Manual backfill state
    @State private var selectedCategory: ModuleCategory = .work
    @State private var manualLabel: String = ""
    @State private var startDate: Date = Date().addingTimeInterval(-3600)
    @State private var endDate: Date = Date()

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    Picker("补录方式", selection: $mode) {
                        Text("AI 一句话补录").tag(0)
                        Text("一键追认 / 选时段").tag(1)
                    }
                    .pickerStyle(.segmented)

                    if mode == 0 {
                        aiBackfillSection
                    } else {
                        manualBackfillSection
                    }

                    // Today's Real Recorded Timeline (allows deleting mistakes)
                    todayEntriesSection
                }
                .padding(18)
            }
            .background(Color(hex: "#F2F3F7").ignoresSafeArea())
            .navigationTitle("补记时间")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("完成") { dismiss() }
                }
            }
        }
    }

    private var aiBackfillSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("用口语或手机语音听写一句，AI 自动拆成时间段写入：")
                .font(.system(size: 13))
                .foregroundStyle(Color(hex: "#475569"))

            TextField(
                "例如：今早 8:20 醒的，9点半到11点半开了两个会，刚才跑了30分钟步",
                text: $aiInput,
                axis: .vertical
            )
            .lineLimit(3...5)
            .padding(12)
            .background(.white, in: RoundedRectangle(cornerRadius: 16))

            Button {
                Task { await runAIParse() }
            } label: {
                HStack {
                    if isParsing {
                        ProgressView().tint(.white)
                    } else {
                        Image(systemName: "sparkles")
                    }
                    Text(isParsing ? "AI 正在拆解时间段..." : "AI 自动解析")
                        .font(.system(size: 15, weight: .semibold))
                }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .frame(height: 46)
                .background(Color(hex: "#4F57DB"), in: RoundedRectangle(cornerRadius: 14))
            }
            .disabled(isParsing || aiInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            .buttonStyle(.plain)

            if let parseError {
                Text(parseError)
                    .font(.system(size: 12.5))
                    .foregroundStyle(.red)
            }

            if let parsed = parsedResult {
                VStack(alignment: .leading, spacing: 10) {
                    Text("AI 解析结果（核对无误点确认即可写入）")
                        .font(.system(size: 12.5, weight: .bold))
                        .foregroundStyle(Color(hex: "#0F172A"))

                    ForEach(parsed.blocks) { block in
                        HStack {
                            Image(systemName: block.moduleCategory.symbolName)
                                .foregroundStyle(block.moduleCategory.color)
                            Text(block.moduleCategory.label)
                                .font(.system(size: 14, weight: .bold))
                            if let lbl = block.label, !lbl.isEmpty {
                                Text("· \(lbl)")
                                    .font(.system(size: 13))
                                    .foregroundStyle(Color(hex: "#64748B"))
                            }
                            Spacer()
                            Text("\(block.startHHMM)–\(block.endHHMM)")
                                .font(.system(size: 13, weight: .semibold))
                                .monospacedDigit()
                        }
                        .padding(12)
                        .background(Color(hex: "#F8FAFC"), in: RoundedRectangle(cornerRadius: 12))
                    }

                    Button {
                        applyParsedBlocks(parsed)
                        dismiss()
                    } label: {
                        Text("确认写入今日时间轴")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .frame(height: 46)
                            .background(Color(hex: "#158A60"), in: RoundedRectangle(cornerRadius: 14))
                    }
                    .buttonStyle(.plain)
                }
                .padding(14)
                .background(.white, in: RoundedRectangle(cornerRadius: 18))
            }
        }
    }

    private var manualBackfillSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            // Category Selector
            HStack(spacing: 8) {
                ForEach(ModuleCategory.allCases) { cat in
                    let active = selectedCategory == cat
                    Button {
                        selectedCategory = cat
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: cat.symbolName)
                                .font(.system(size: 12))
                            Text(cat.label)
                                .font(.system(size: 13, weight: .semibold))
                        }
                        .foregroundStyle(active ? .white : Color(hex: "#334155"))
                        .frame(maxWidth: .infinity)
                        .frame(height: 38)
                        .background(active ? cat.color : .white, in: RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                }
            }

            // 1-Tap "Just forgot!" Past Duration Buttons
            VStack(alignment: .leading, spacing: 8) {
                Text("刚刚忘了打卡？一键追认：")
                    .font(.system(size: 12.5, weight: .bold))
                    .foregroundStyle(Color(hex: "#64748B"))

                HStack(spacing: 8) {
                    ForEach([30, 60, 90, 120], id: \.self) { mins in
                        Button {
                            store.addQuickPastBlock(
                                category: selectedCategory,
                                minutesAgo: mins,
                                label: manualLabel.isEmpty ? nil : manualLabel
                            )
                            dismiss()
                        } label: {
                            Text("过去 \(mins >= 60 ? "\(mins / 60)h\(mins % 60 == 0 ? "" : "30m")" : "\(mins)m")")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(Color(hex: "#0F172A"))
                                .frame(maxWidth: .infinity)
                                .frame(height: 40)
                                .background(.white, in: RoundedRectangle(cornerRadius: 12))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            // Custom Start / End Time Picker
            VStack(spacing: 12) {
                DatePicker("开始时间", selection: $startDate, displayedComponents: [.date, .hourAndMinute])
                DatePicker("结束时间", selection: $endDate, displayedComponents: [.date, .hourAndMinute])
                TextField("备注标签（可选，如：产品周会）", text: $manualLabel)
                    .textFieldStyle(.roundedBorder)

                Button {
                    store.addBackfillEntry(
                        category: selectedCategory,
                        startAt: startDate,
                        endAt: endDate,
                        label: manualLabel.isEmpty ? nil : manualLabel
                    )
                    dismiss()
                } label: {
                    Text("保存这段记录")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 46)
                        .background(Color(hex: "#0F172A"), in: RoundedRectangle(cornerRadius: 14))
                }
                .disabled(endDate <= startDate)
                .buttonStyle(.plain)
            }
            .padding(14)
            .background(.white, in: RoundedRectangle(cornerRadius: 18))
        }
    }

    private var todayEntriesSection: some View {
        let list = store.entries(for: Date())
        return VStack(alignment: .leading, spacing: 10) {
            Text("今日已登记时间段（\(list.count) 条）")
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(Color(hex: "#64748B"))

            if list.isEmpty {
                Text("今日暂无显式记录，清醒时间正自动计入「生活」。")
                    .font(.system(size: 13))
                    .foregroundStyle(Color(hex: "#94A3B8"))
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(.white, in: RoundedRectangle(cornerRadius: 16))
            } else {
                VStack(spacing: 0) {
                    ForEach(list) { entry in
                        HStack {
                            Circle()
                                .fill(entry.category.color)
                                .frame(width: 8, height: 8)
                            Text(entry.category.label)
                                .font(.system(size: 14, weight: .semibold))
                            if let lbl = entry.label, !lbl.isEmpty {
                                Text("· \(lbl)")
                                    .font(.system(size: 13))
                                    .foregroundStyle(Color(hex: "#64748B"))
                                    .lineLimit(1)
                            }
                            Spacer()
                            Text("\(RoutineStore.hhmm(for: entry.startAt))–\(entry.endAt.map { RoutineStore.hhmm(for: $0) } ?? "进行中")")
                                .font(.system(size: 12.5))
                                .monospacedDigit()
                                .foregroundStyle(Color(hex: "#64748B"))
                            Button {
                                store.deleteEntry(id: entry.id)
                            } label: {
                                Image(systemName: "trash")
                                    .font(.system(size: 13))
                                    .foregroundStyle(Color(hex: "#94A3B8"))
                            }
                            .buttonStyle(.plain)
                            .padding(.leading, 6)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        Divider().padding(.leading, 14)
                    }
                }
                .background(.white, in: RoundedRectangle(cornerRadius: 16))
            }
        }
    }

    private func runAIParse() async {
        isParsing = true
        parseError = nil
        do {
            let res = try await AIService.shared.parseNaturalLanguageLog(
                text: aiInput,
                config: store.state.aiConfig
            )
            parsedResult = res
        } catch {
            parseError = error.localizedDescription
        }
        isParsing = false
    }

    private func applyParsedBlocks(_ parsed: NLParseResponse) {
        let dayStart = RoutineStore.startOfDay()
        for block in parsed.blocks {
            let sMin = RoutineStore.parseHHMM(block.startHHMM)
            let eMin = RoutineStore.parseHHMM(block.endHHMM)
            var sDate = dayStart.addingTimeInterval(Double(sMin) * 60)
            if block.startYesterday == true || (block.moduleCategory == .sleep && sMin > eMin) {
                sDate = sDate.addingTimeInterval(-86400)
            }
            let eDate = dayStart.addingTimeInterval(Double(eMin) * 60)
            if eDate > sDate {
                store.addBackfillEntry(
                    category: block.moduleCategory,
                    startAt: sDate,
                    endAt: eDate,
                    label: block.label,
                    lifeDimensionId: block.lifeDimensionId,
                    source: .ai
                )
            }
        }
    }
}
