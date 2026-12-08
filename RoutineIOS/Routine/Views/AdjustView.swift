import SwiftUI

struct AdjustView: View {
    @Environment(RoutineStore.self) private var store
    @State private var showDanKoeReset = false
    @State private var isAnalyzing = false
    @State private var aiError: String?
    @State private var aiRecommendations: [RoutineAdjustment] = []

    var body: some View {
        let week = store.last7Summaries()
        let practicing = store.state.adjustments.filter { !$0.isStabilized }
        let stabilized = store.state.adjustments.filter { $0.isStabilized }
        let recs = aiRecommendations.isEmpty ? store.ruleBasedRecommendations() : aiRecommendations

        NavigationStack {
            ScrollView(showsIndicators: false) {
                VStack(spacing: 16) {
                    // 1. Dan Koe Identity & Anti-Vision Card
                    identityCard

                    // 2. 7-Day Real Schedule Diagnosis + AI Coach Button
                    diagnosisCard(week: week)

                    // 3. 1-Tap Micro-Adjustments (Zero Typing!)
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Image(systemName: "sparkles")
                                .foregroundStyle(Color(hex: "#4F57DB"))
                            Text(aiRecommendations.isEmpty ? "基于作息 · 建议下一步微调" : "AI 教练专属微调建议")
                                .font(.system(size: 15, weight: .bold))
                                .foregroundStyle(Color(hex: "#0F172A"))
                            Spacer()
                            Text("一键采纳")
                                .font(.system(size: 12))
                                .foregroundStyle(Color(hex: "#64748B"))
                        }

                        ForEach(recs) { rec in
                            VStack(alignment: .leading, spacing: 10) {
                                HStack {
                                    Text(rec.category.label)
                                        .font(.system(size: 11, weight: .bold))
                                        .foregroundStyle(rec.category.color)
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 3)
                                        .background(rec.category.tintColor, in: Capsule())
                                    Spacer()
                                }

                                Text(rec.title)
                                    .font(.system(size: 16, weight: .bold))
                                    .foregroundStyle(Color(hex: "#0F172A"))

                                Text(rec.reason)
                                    .font(.system(size: 13))
                                    .foregroundStyle(Color(hex: "#475569"))

                                Text("锚点：\(rec.cueWhen) → \(rec.actionThen)")
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundStyle(Color(hex: "#334155"))
                                    .padding(10)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Color(hex: "#F8FAFC"), in: RoundedRectangle(cornerRadius: 12))

                                Button {
                                    store.adoptAdjustment(rec)
                                } label: {
                                    HStack {
                                        Image(systemName: "checkmark")
                                        Text("一键采纳，加入本周在练")
                                            .font(.system(size: 14, weight: .semibold))
                                    }
                                    .foregroundStyle(.white)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 44)
                                    .background(Color(hex: "#0F172A"), in: RoundedRectangle(cornerRadius: 14))
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(16)
                            .background(.white, in: RoundedRectangle(cornerRadius: 22))
                            .shadow(color: .black.opacity(0.03), radius: 8, y: 2)
                        }
                    }

                    // 4. Currently Practicing Adjustments
                    if !practicing.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("本周正在练习（\(practicing.count)）")
                                .font(.system(size: 15, weight: .bold))
                                .foregroundStyle(Color(hex: "#0F172A"))

                            ForEach(practicing) { adj in
                                VStack(alignment: .leading, spacing: 10) {
                                    HStack {
                                        Text(adj.title)
                                            .font(.system(size: 15, weight: .bold))
                                            .foregroundStyle(Color(hex: "#0F172A"))
                                        Spacer()
                                        Button {
                                            store.removeAdjustment(id: adj.id)
                                        } label: {
                                            Image(systemName: "pause.circle")
                                                .foregroundStyle(Color(hex: "#94A3B8"))
                                        }
                                        .buttonStyle(.plain)
                                    }

                                    Text("\(adj.cueWhen) → \(adj.actionThen)")
                                        .font(.system(size: 12.5))
                                        .foregroundStyle(Color(hex: "#64748B"))

                                    HStack {
                                        Text("已自动达标 \(adj.completedDateKeys.count) 天")
                                            .font(.system(size: 12, weight: .medium))
                                            .foregroundStyle(adj.category.color)
                                        Spacer()
                                        Button {
                                            store.stabilizeAdjustment(id: adj.id)
                                        } label: {
                                            Text("已很自然 · 固化为 Routine")
                                                .font(.system(size: 12, weight: .semibold))
                                                .foregroundStyle(.white)
                                                .padding(.horizontal, 12)
                                                .padding(.vertical, 6)
                                                .background(Color(hex: "#158A60"), in: Capsule())
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                                .padding(15)
                                .background(.white, in: RoundedRectangle(cornerRadius: 20))
                            }
                        }
                    }

                    // 5. Stabilized Routine Badges
                    if !stabilized.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("已固化的 Routine（\(stabilized.count)）")
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(Color(hex: "#64748B"))

                            ForEach(stabilized) { adj in
                                HStack {
                                    Image(systemName: "checkmark.seal.fill")
                                        .foregroundStyle(Color(hex: "#158A60"))
                                    Text(adj.title)
                                        .font(.system(size: 14, weight: .semibold))
                                    Spacer()
                                }
                                .padding(14)
                                .background(.white, in: RoundedRectangle(cornerRadius: 16))
                            }
                        }
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 28)
            }
            .background(Color(hex: "#F2F3F7").ignoresSafeArea())
            .navigationTitle("作息调整")
            .sheet(isPresented: $showDanKoeReset) {
                AIChatGoalSheet()
            }
        }
    }

    private var identityCard: some View {
        let id = store.state.identity
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("身份与反愿景（Dan Koe 协议）")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(.white.opacity(0.75))
                Spacer()
                Button {
                    showDanKoeReset = true
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "sparkles")
                        Text(id.identityStatement.isEmpty ? "AI 3分钟建目标" : "重新校准")
                    }
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(Color(hex: "#0F172A"))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(.white, in: Capsule())
                }
                .buttonStyle(.plain)
            }

            if id.identityStatement.isEmpty {
                Text("靠意志力坚持作息很难，靠身份认同很容易。")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(.white)
                Text("用 3 分钟和 AI 聊出你的「反愿景 + 理想身份 + 本月主线」，并自动生成白天打断自动驾驶的本地推送。")
                    .font(.system(size: 12.5))
                    .foregroundStyle(.white.opacity(0.8))
            } else {
                Text(id.identityStatement)
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(.white)
                if !id.monthlyBoss.isEmpty {
                    Text("本月主线：\(id.monthlyBoss)")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Color(hex: "#FCD34D"))
                }
                if !id.antiVision.isEmpty {
                    Text("反愿景警醒：\(id.antiVision)")
                        .font(.system(size: 12))
                        .foregroundStyle(.white.opacity(0.75))
                }
            }
        }
        .padding(18)
        .background(
            LinearGradient(
                colors: [Color(hex: "#0F172A"), Color(hex: "#1E293B")],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ),
            in: RoundedRectangle(cornerRadius: 24)
        )
    }

    private func diagnosisCard(week: [DaySummary]) -> some View {
        let sleepDays = week.filter { $0.sleepMinutes > 0 }
        let avgSleep = sleepDays.isEmpty ? 0 : sleepDays.reduce(0) { $0 + $1.sleepMinutes } / sleepDays.count
        let workDays = week.filter { $0.workMinutes > 0 }
        let avgWork = workDays.isEmpty ? 0 : workDays.reduce(0) { $0 + $1.workMinutes } / workDays.count
        let avgLearn = week.reduce(0) { $0 + $1.learnMinutes } / 7
        let avgLife = week.reduce(0) { $0 + $1.lifeMinutes } / 7

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("近 7 天真实作息诊断")
                    .font(.system(size: 14, weight: .bold))
                Spacer()
                Button {
                    Task { await runAICoach(week: week) }
                } label: {
                    HStack(spacing: 4) {
                        if isAnalyzing {
                            ProgressView().controlSize(.mini)
                        } else {
                            Image(systemName: "wand.and.stars")
                        }
                        Text(isAnalyzing ? "分析中..." : "AI 深度复盘")
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Color(hex: "#4F57DB"))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Color(hex: "#F1F2FF"), in: Capsule())
                }
                .disabled(isAnalyzing)
                .buttonStyle(.plain)
            }

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                diagTile(.sleep, text: avgSleep > 0 ? "均 \(RoutineStore.formatHours(avgSleep))" : "暂无记录")
                diagTile(.work, text: avgWork > 0 ? "均 \(RoutineStore.formatHours(avgWork))" : "暂无记录")
                diagTile(.learn, text: "日均 \(avgLearn)m")
                diagTile(.life, text: "日均 \(RoutineStore.formatHours(avgLife))")
            }

            if let summary = store.state.latestAICoachSummary, !summary.isEmpty {
                Text(summary)
                    .font(.system(size: 13))
                    .foregroundStyle(Color(hex: "#334155"))
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(hex: "#F8FAFC"), in: RoundedRectangle(cornerRadius: 14))
            }

            if let aiError {
                Text(aiError)
                    .font(.system(size: 12))
                    .foregroundStyle(.red)
            }
        }
        .padding(16)
        .background(.white, in: RoundedRectangle(cornerRadius: 22))
    }

    private func diagTile(_ cat: ModuleCategory, text: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 5) {
                Image(systemName: cat.symbolName)
                    .font(.system(size: 12))
                    .foregroundStyle(cat.color)
                Text(cat.label)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(cat.color)
            }
            Text(text)
                .font(.system(size: 15, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(Color(hex: "#0F172A"))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(cat.tintColor, in: RoundedRectangle(cornerRadius: 14))
    }

    private func runAICoach(week: [DaySummary]) async {
        isAnalyzing = true
        aiError = nil
        do {
            let res = try await AIService.shared.analyzeWeeklySchedule(
                summaries: week,
                identity: store.state.identity,
                settings: store.state.settings,
                config: store.state.aiConfig
            )
            store.state.latestAICoachSummary = res.diagnosisSummary
            store.save()
            aiRecommendations = res.adjustments.map { dto in
                RoutineAdjustment(
                    title: dto.title,
                    category: ModuleCategory(rawValue: dto.category) ?? .sleep,
                    reason: dto.reason,
                    cueWhen: dto.cueWhen,
                    actionThen: dto.actionThen,
                    targetValue: dto.targetValue ?? ""
                )
            }
        } catch {
            aiError = error.localizedDescription
        }
        isAnalyzing = false
    }
}
