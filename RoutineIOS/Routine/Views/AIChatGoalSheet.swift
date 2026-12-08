import SwiftUI

struct AIChatGoalSheet: View {
    @Environment(RoutineStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var antiVisionInput = ""
    @State private var idealDayInput = ""
    @State private var monthlyFocusInput = ""
    @State private var isGenerating = false
    @State private var errorMsg: String?
    @State private var result: DanKoeAIPlan?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Text("不用填复杂表单。花 2 分钟随口写下下面 3 件事，AI 会按 Dan Koe 协议帮你提炼反愿景、身份宣言、8+8+8 起步节奏和白天打断推送。")
                        .font(.system(size: 13.5))
                        .foregroundStyle(Color(hex: "#475569"))

                    questionBox(
                        title: "1. 你现在最受不了的状态 / 5 年后最不想活成的样子？",
                        placeholder: "例：每天熬夜刷手机、下班精疲力竭、想学的东西一拖再拖",
                        text: $antiVisionInput
                    )

                    questionBox(
                        title: "2. 你理想中充实又松弛的一天长什么样？",
                        placeholder: "例：早上7:30清醒起床，高效工作8小时不内耗，有时间运动读书陪家人",
                        text: $idealDayInput
                    )

                    questionBox(
                        title: "3. 这个月最想拿下的 1 件核心小事？",
                        placeholder: "例：把起床稳在 8 点前，并坚持每天学 30 分钟英语",
                        text: $monthlyFocusInput
                    )

                    Button {
                        Task { await generate() }
                    } label: {
                        HStack {
                            if isGenerating {
                                ProgressView().tint(.white)
                            } else {
                                Image(systemName: "sparkles")
                            }
                            Text(isGenerating ? "AI 正在为你提炼人生结构..." : "让 AI 生成我的身份与 Routine")
                                .font(.system(size: 15, weight: .semibold))
                        }
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 50)
                        .background(Color(hex: "#4F57DB"), in: RoundedRectangle(cornerRadius: 16))
                    }
                    .disabled(isGenerating || antiVisionInput.isEmpty || idealDayInput.isEmpty)
                    .buttonStyle(.plain)

                    if let errorMsg {
                        Text(errorMsg)
                            .font(.system(size: 12.5))
                            .foregroundStyle(.red)
                    }

                    if let plan = result {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("AI 已为你生成专属结构")
                                .font(.system(size: 15, weight: .bold))

                            labeledRow("身份宣言", plan.identityStatement)
                            labeledRow("反愿景警醒", plan.antiVision)
                            labeledRow("本月主线", plan.monthlyBoss)
                            labeledRow("建议作息", "\(plan.wakeTargetHHMM) 起床 · 学习「\(plan.learningTrack)」")
                            labeledRow("第一步微调", "\(plan.firstAdjustmentTitle)（\(plan.firstAdjustmentCue) → \(plan.firstAdjustmentAction)）")

                            Button {
                                apply(plan)
                                dismiss()
                            } label: {
                                Text("一键应用全部，并更新每日打断推送")
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 48)
                                    .background(Color(hex: "#158A60"), in: RoundedRectangle(cornerRadius: 14))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(16)
                        .background(.white, in: RoundedRectangle(cornerRadius: 20))
                    }
                }
                .padding(18)
            }
            .background(Color(hex: "#F2F3F7").ignoresSafeArea())
            .navigationTitle("AI 身份与目标建构")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("关闭") { dismiss() }
                }
            }
        }
    }

    private func questionBox(title: String, placeholder: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.system(size: 13.5, weight: .bold))
                .foregroundStyle(Color(hex: "#0F172A"))
            TextField(placeholder, text: text, axis: .vertical)
                .lineLimit(2...4)
                .padding(12)
                .background(.white, in: RoundedRectangle(cornerRadius: 14))
        }
    }

    private func labeledRow(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.system(size: 11.5, weight: .bold))
                .foregroundStyle(Color(hex: "#64748B"))
            Text(value)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(Color(hex: "#0F172A"))
        }
    }

    private func generate() async {
        isGenerating = true
        errorMsg = nil
        do {
            result = try await AIService.shared.generateDanKoeIdentityAndPlan(
                antiVisionInput: antiVisionInput,
                idealDayInput: idealDayInput,
                monthlyFocusInput: monthlyFocusInput.isEmpty ? "稳住日常节奏" : monthlyFocusInput,
                config: store.state.aiConfig
            )
        } catch {
            errorMsg = error.localizedDescription
        }
        isGenerating = false
    }

    private func apply(_ plan: DanKoeAIPlan) {
        store.state.identity = IdentityProfile(
            antiVision: plan.antiVision,
            visionStatement: plan.visionStatement,
            identityStatement: plan.identityStatement,
            monthlyBoss: plan.monthlyBoss,
            interruptQuestions: plan.interruptQuestions.isEmpty
                ? IdentityProfile.empty.interruptQuestions
                : plan.interruptQuestions
        )
        store.state.settings.wakeTargetHHMM = plan.wakeTargetHHMM
        store.addLearningTrack(plan.learningTrack)
        store.adoptAdjustment(RoutineAdjustment(
            title: plan.firstAdjustmentTitle,
            category: .sleep,
            reason: "由 AI 结合你的反愿景与本月主线生成的起步杠杆。",
            cueWhen: plan.firstAdjustmentCue,
            actionThen: plan.firstAdjustmentAction,
            targetValue: plan.wakeTargetHHMM
        ))
        store.save()
        Task {
            await NotificationManager.shared.rescheduleAll(using: store.state)
        }
    }
}
