import Foundation
import UserNotifications

@MainActor
public final class NotificationManager {
    public static let shared = NotificationManager()
    private init() {}

    public func requestAuthorization() async -> Bool {
        let center = UNUserNotificationCenter.current()
        do {
            return try await center.requestAuthorization(options: [.alert, .sound, .badge])
        } catch {
            return false
        }
    }

    public func authorizationStatus() async -> UNAuthorizationStatus {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        return settings.authorizationStatus
    }

    public func sendTestNotificationNow(identity: IdentityProfile) async -> Bool {
        let granted = await requestAuthorization()
        guard granted else { return false }

        let content = UNMutableNotificationContent()
        content.title = "Routine · 本地推送已打通"
        let question = identity.interruptQuestions.first
            ?? "过去两小时你在做的事，是在靠近你想成为的人，还是在逃避什么？"
        content.body = question
        content.sound = .default

        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 3, repeats: false)
        let req = UNNotificationRequest(
            identifier: "routine_test_\(UUID().uuidString)",
            content: content,
            trigger: trigger
        )
        try? await UNUserNotificationCenter.current().add(req)
        return true
    }

    public func rescheduleAll(using state: RoutinePersistedState) async {
        let center = UNUserNotificationCenter.current()
        let status = await authorizationStatus()
        if status == .notDetermined {
            _ = await requestAuthorization()
        }

        center.removeAllPendingNotificationRequests()

        // 1. Fixed Daily Routine Anchors (Morning Wake, Work Boundary, Evening Reconcile)
        if state.settings.enableFixedPush {
            let wakeMin = RoutineStore.parseHHMM(state.settings.wakeTargetHHMM)
            let wakeH = wakeMin / 60
            let wakeM = wakeMin % 60
            await scheduleDaily(
                id: "routine_fixed_wake",
                hour: wakeH,
                minute: wakeM,
                title: "早安 · 新的一天 24h",
                body: state.identity.identityStatement.isEmpty
                    ? "在灵动岛点一下「起床」，开启今天的结构。"
                    : "记住你想成为的人：\(state.identity.identityStatement)"
            )

            // Work boundary nudge (18:30 on weekdays)
            await scheduleDaily(
                id: "routine_fixed_work_end",
                hour: 18,
                minute: 30,
                title: "下班边界提醒",
                body: "工作差不多到点了，在灵动岛切回「生活」把时间还给自己。"
            )

            let eveMin = RoutineStore.parseHHMM(state.settings.eveningReconcileHHMM)
            await scheduleDaily(
                id: "routine_fixed_reconcile",
                hour: eveMin / 60,
                minute: eveMin % 60,
                title: "晚间 15 秒对账",
                body: "核对今日 24h 账单，忘记打卡的地方一句话补上就行。"
            )
        }

        // 2. Dan Koe Daytime Pattern Interrupts (Break Autopilot 2-3x/day)
        if state.settings.enableDanKoeInterrupts {
            let slots: [(Int, Int)] = [
                (11, 15),
                (15, 20),
                (19, 10),
                (20, 45),
            ]
            let count = max(1, min(slots.count, state.settings.interruptCountPerDay))
            let pool = state.identity.interruptQuestions.isEmpty
                ? IdentityProfile.empty.interruptQuestions
                : state.identity.interruptQuestions

            for idx in 0..<count {
                let (h, m) = slots[idx]
                let baseQ = pool[idx % pool.count]
                let body: String
                if !state.identity.antiVision.isEmpty && idx == 1 {
                    body = "\(baseQ)\n反愿景警醒：\(state.identity.antiVision)"
                } else {
                    body = baseQ
                }
                await scheduleDaily(
                    id: "routine_dankoe_\(idx)",
                    hour: h,
                    minute: m,
                    title: "暂停 30 秒 · 打断自动驾驶",
                    body: body
                )
            }
        }
    }

    private func scheduleDaily(id: String, hour: Int, minute: Int, title: String, body: String) async {
        var comps = DateComponents()
        comps.hour = hour
        comps.minute = minute

        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default

        let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: true)
        let request = UNNotificationRequest(identifier: id, content: content, trigger: trigger)
        try? await UNUserNotificationCenter.current().add(request)
    }
}
