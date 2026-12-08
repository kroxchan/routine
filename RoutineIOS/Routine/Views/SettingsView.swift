import SwiftUI

struct SettingsView: View {
    @Environment(RoutineStore.self) private var store
    @State private var testPushStatus: String?
    @State private var newTrackName = ""

    var body: some View {
        @Bindable var bindableStore = store

        NavigationStack {
            Form {
                // 1. Dynamic Island & Lock Screen Live Activity
                Section {
                    Toggle("自动常驻灵动岛与锁屏", isOn: $bindableStore.state.settings.autoStartLiveActivity)
                        .onChange(of: store.state.settings.autoStartLiveActivity) { _, enabled in
                            store.save()
                            if enabled {
                                store.syncLiveActivity()
                            } else {
                                LiveActivityManager.shared.endAll()
                            }
                        }

                    Button("立即刷新 / 唤醒灵动岛") {
                        store.syncLiveActivity()
                    }
                } header: {
                    Text("灵动岛与锁屏一键打卡")
                } footer: {
                    Text("无需解锁、无需打开 App，直接在锁屏常驻条或长按灵动岛即可切换 睡觉 / 工作 / 学习 / 生活。")
                }

                // 2. Real Local Push + Dan Koe Pattern Interrupts
                Section {
                    Toggle("每日早晚固定提醒", isOn: $bindableStore.state.settings.enableFixedPush)
                        .onChange(of: store.state.settings.enableFixedPush) { _, _ in saveAndReschedule() }

                    Toggle("Dan Koe 白天随机打断提问", isOn: $bindableStore.state.settings.enableDanKoeInterrupts)
                        .onChange(of: store.state.settings.enableDanKoeInterrupts) { _, _ in saveAndReschedule() }

                    if store.state.settings.enableDanKoeInterrupts {
                        Stepper(
                            "每天打断 \(store.state.settings.interruptCountPerDay) 次",
                            value: $bindableStore.state.settings.interruptCountPerDay,
                            in: 1...4
                        )
                        .onChange(of: store.state.settings.interruptCountPerDay) { _, _ in saveAndReschedule() }
                    }

                    Button("发送 3 秒测试推送（锁屏看效果）") {
                        Task {
                            let ok = await NotificationManager.shared.sendTestNotificationNow(
                                identity: store.state.identity
                            )
                            testPushStatus = ok
                                ? "已安排！请立刻锁屏或切回桌面，3 秒后弹出推送。"
                                : "通知权限未开启，请在 iPhone 设置中允许 Routine 通知。"
                        }
                    }

                    if let testPushStatus {
                        Text(testPushStatus)
                            .font(.caption)
                            .foregroundStyle(Color(hex: "#4F57DB"))
                    }
                } header: {
                    Text("原生本地 Push（免费账号可用）")
                }

                // 3. Universal OpenAI-Compatible AI API
                Section {
                    Picker("模型服务商", selection: $bindableStore.state.aiConfig.provider) {
                        ForEach(AIProviderPreset.allCases) { p in
                            Text(p.displayName).tag(p)
                        }
                    }
                    .onChange(of: store.state.aiConfig.provider) { _, preset in
                        store.state.aiConfig.baseURL = preset.defaultBaseURL
                        store.state.aiConfig.model = preset.defaultModel
                        store.save()
                    }

                    TextField("Base URL", text: $bindableStore.state.aiConfig.baseURL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onChange(of: store.state.aiConfig.baseURL) { _, _ in store.save() }

                    TextField("Model / Endpoint ID", text: $bindableStore.state.aiConfig.model)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onChange(of: store.state.aiConfig.model) { _, _ in store.save() }

                    SecureField("填入 API Key（仅存本机）", text: $bindableStore.state.aiConfig.apiKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onChange(of: store.state.aiConfig.apiKey) { _, _ in store.save() }
                } header: {
                    Text("AI 接口配置（OpenAI 兼容协议）")
                } footer: {
                    Text("支持 DeepSeek、豆包火山方舟（Model 填推理接入点 ep-xxx 或模型名）、OpenAI、Gemini 等。Key 仅保存在你手机本地。")
                }

                // 4. iOS Shortcuts Automation Guide ("Alarm Stops -> Auto Wake Up")
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("如何实现「不打卡也自动知道我几点起床」？")
                            .font(.system(size: 14, weight: .bold))
                        Text("1. 打开 iPhone 自带的「快捷指令」App → 底部「自动化」→「+」\n2. 选择「闹钟」→「停止时」→ 选「立即运行」\n3. 添加操作搜索「Routine」→ 选「记录起床」\n之后每天早上关掉闹钟，系统会自动结算睡眠并更新灵动岛！")
                            .font(.system(size: 12.5))
                            .foregroundStyle(Color(hex: "#475569"))
                            .lineSpacing(3)
                    }
                    .padding(.vertical, 4)
                } header: {
                    Text("无感自动起床（iOS 快捷指令）")
                }

                // 5. Learning Tracks & 8+8+8 Quick Targets
                Section("学习方向") {
                    ForEach(store.state.settings.learningTracks, id: \.self) { track in
                        Text(track)
                    }
                    .onDelete { offsets in
                        store.state.settings.learningTracks.remove(atOffsets: offsets)
                        store.save()
                    }
                    HStack {
                        TextField("添加方向（如：雅思 7.0）", text: $newTrackName)
                        Button("添加") {
                            store.addLearningTrack(newTrackName)
                            newTrackName = ""
                        }
                        .disabled(newTrackName.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }

                Section("8+8+8 理想结构") {
                    Stepper(
                        "睡眠目标 \(String(format: "%.1f", store.state.settings.sleepTargetHours))h",
                        value: $bindableStore.state.settings.sleepTargetHours,
                        in: 6...10,
                        step: 0.5
                    )
                    .onChange(of: store.state.settings.sleepTargetHours) { _, _ in store.save() }

                    Stepper(
                        "工作日目标 \(String(format: "%.1f", store.state.settings.workTargetHours))h",
                        value: $bindableStore.state.settings.workTargetHours,
                        in: 4...12,
                        step: 0.5
                    )
                    .onChange(of: store.state.settings.workTargetHours) { _, _ in store.save() }

                    Stepper(
                        "学习目标 \(store.state.settings.learnTargetMinutes) 分钟",
                        value: $bindableStore.state.settings.learnTargetMinutes,
                        in: 15...240,
                        step: 15
                    )
                    .onChange(of: store.state.settings.learnTargetMinutes) { _, _ in store.save() }
                }

                Section("数据管理") {
                    ShareLink(item: store.exportCSV(), subject: Text("Routine 时间记录 CSV")) {
                        Label("导出全部记录 (CSV)", systemImage: "square.and.arrow.up")
                    }

                    Button("清空全部本地数据（重置为空白）", role: .destructive) {
                        store.state = .fresh
                        store.save()
                        LiveActivityManager.shared.endAll()
                    }
                }
            }
            .navigationTitle("我的")
        }
    }

    private func saveAndReschedule() {
        store.save()
        Task {
            await NotificationManager.shared.rescheduleAll(using: store.state)
        }
    }
}
