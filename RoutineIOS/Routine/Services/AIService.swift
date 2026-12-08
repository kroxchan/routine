import Foundation

public struct ParsedTimeBlock: Codable, Identifiable, Sendable {
    public var id: String { "\(category)_\(startHHMM)_\(endHHMM)" }
    public var category: String          // sleep | work | learn | life
    public var startHHMM: String         // HH:mm
    public var endHHMM: String           // HH:mm
    public var startYesterday: Bool?
    public var label: String?
    public var lifeDimensionId: String?

    public var moduleCategory: ModuleCategory {
        ModuleCategory(rawValue: category) ?? .life
    }
}

public struct NLParseResponse: Codable, Sendable {
    public var blocks: [ParsedTimeBlock]
    public var smile: String?
    public var note: String?
}

public struct DanKoeAIPlan: Codable, Sendable {
    public var antiVision: String
    public var visionStatement: String
    public var identityStatement: String
    public var monthlyBoss: String
    public var wakeTargetHHMM: String
    public var learningTrack: String
    public var interruptQuestions: [String]
    public var firstAdjustmentTitle: String
    public var firstAdjustmentCue: String
    public var firstAdjustmentAction: String
}

public struct WeeklyCoachAdjustmentDTO: Codable, Sendable {
    public var title: String
    public var category: String
    public var reason: String
    public var cueWhen: String
    public var actionThen: String
    public var targetValue: String?
}

public struct WeeklyCoachResponse: Codable, Sendable {
    public var diagnosisSummary: String
    public var adjustments: [WeeklyCoachAdjustmentDTO]
}

public enum AIServiceError: LocalizedError {
    case notConfigured
    case invalidURL
    case httpError(Int, String)
    case invalidJSON(String)

    public var errorDescription: String? {
        switch self {
        case .notConfigured:
            return "请先在「我的 → AI 接口配置」里填入 API Key"
        case .invalidURL:
            return "API Base URL 格式不正确"
        case .httpError(let code, let msg):
            return "AI 接口返回错误 (\(code))：\(msg)"
        case .invalidJSON(let detail):
            return "AI 返回结果解析失败：\(detail)"
        }
    }
}

public actor AIService {
    public static let shared = AIService()
    private init() {}

    // MARK: - 1. Natural Language 1-Sentence Backfill Parser

    public func parseNaturalLanguageLog(
        text: String,
        config: AIConfig,
        now: Date = Date()
    ) async throws -> NLParseResponse {
        let nowHHMM = await MainActor.run { RoutineStore.hhmm(for: now) }
        let systemPrompt = """
        你是 Routine App 的时间记录解析器。用户会用口语描述今天（或昨晚到今早）忘记打卡的时间段。
        现在时间是 \(nowHHMM)。
        请严格输出纯 JSON（不要任何解释文字），格式如下：
        {
          "blocks": [
            {
              "category": "sleep|work|learn|life",
              "startHHMM": "HH:mm",
              "endHHMM": "HH:mm",
              "startYesterday": false,
              "label": "简短标签如开会/跑步/雅思",
              "lifeDimensionId": "仅当 category=life 且明显属于九维时填 dim_family|dim_friends|dim_faith|dim_health|dim_hygiene|dim_hobbies|dim_soul|dim_service|dim_smile，否则 null"
            }
          ],
          "smile": "若用户提到开心小事填一句，否则 null",
          "note": "一句话确认总结"
        }
        规则：
        - 若是昨晚入睡（如 23:30 睡到 07:40 起），startYesterday 设为 true。
        - 如果用户说"刚才 1 小时在开会"，根据当前时间 \(nowHHMM) 自动推算 startHHMM 和 endHHMM。
        """

        let raw = try await complete(system: systemPrompt, user: text, config: config)
        return try decodeJSON(NLParseResponse.self, from: raw)
    }

    // MARK: - 2. Dan Koe 1-Day Reset Identity & Goal Generator

    public func generateDanKoeIdentityAndPlan(
        antiVisionInput: String,
        idealDayInput: String,
        monthlyFocusInput: String,
        config: AIConfig
    ) async throws -> DanKoeAIPlan {
        let systemPrompt = """
        你是融合了 Dan Koe「身份认同 + 反愿景 + 打断自动驾驶」与「8+8+8 结构化生活」的个人成长教练。
        根据用户的 3 段简短回答，提炼出极具共鸣、简短有力（克制不鸡汤）的中文个人定位与起步杠杆。
        严格输出纯 JSON：
        {
          "antiVision": "一句直击痛点的反愿景警示（30字以内）",
          "visionStatement": "理想生活愿景（35字以内）",
          "identityStatement": "我是一个……（20字以内）",
          "monthlyBoss": "本月唯一核心目标（20字以内）",
          "wakeTargetHHMM": "建议起床时间 HH:mm 如 07:30",
          "learningTrack": "建议专注的1个学习方向（10字以内）",
          "interruptQuestions": [
            "白天打断自动驾驶的戳心提问1（结合用户的反愿景，28字以内）",
            "提问2（28字以内）",
            "提问3（28字以内）"
          ],
          "firstAdjustmentTitle": "本周唯一小步微调（15字以内）",
          "firstAdjustmentCue": "当……（固定锚点）",
          "firstAdjustmentAction": "立刻……（极简可执行动作）"
        }
        """

        let userPrompt = """
        1. 我最受不了的现状 / 5年后最不想活成的样子：\(antiVisionInput)
        2. 我理想中充实的一天：\(idealDayInput)
        3. 这个月我最想拿下的 1 件事：\(monthlyFocusInput)
        """

        let raw = try await complete(system: systemPrompt, user: userPrompt, config: config)
        return try decodeJSON(DanKoeAIPlan.self, from: raw)
    }

    // MARK: - 3. Weekly AI Schedule Coach

    public func analyzeWeeklySchedule(
        summaries: [DaySummary],
        identity: IdentityProfile,
        settings: UserSettings,
        config: AIConfig
    ) async throws -> WeeklyCoachResponse {
        let lines = summaries.map { s in
            let wakeStr = s.wakeTimeMinutes.map { String(format: "%02d:%02d", $0 / 60, $0 % 60) } ?? "未记"
            return "\(s.dateKey)(\(s.dayMode.label)): 睡\(String(format: "%.1f", Double(s.sleepMinutes)/60))h(起\(wakeStr)), 工\(String(format: "%.1f", Double(s.workMinutes)/60))h, 学\(s.learnMinutes)m, 生活\(String(format: "%.1f", Double(s.lifeMinutes)/60))h"
        }.joined(separator: "\n")

        let systemPrompt = """
        你是用户的私人 Routine 作息教练。你擅长发现作息中的真实因果链（比如加班导致熬夜），遵循循证原则：
        1. 先稳作息规律（每次提前15m），再控工作边界，再加轻量学习，照顾 3F3H3S 生活；
        2. 每次只建议 1–2 个极小、可执行、带「当…我就…」锚点的微调；
        3. 语气冷静、真诚、不说教。
        严格输出纯 JSON：
        {
          "diagnosisSummary": "2–3 句精准洞察（指出近7天核心问题与杠杆，不超过90字）",
          "adjustments": [
            {
              "title": "具体微调标题（16字以内）",
              "category": "sleep|work|learn|life",
              "reason": "为什么这是当下最有效的一步（40字以内）",
              "cueWhen": "当……",
              "actionThen": "我就……",
              "targetValue": "如 07:45 或 30"
            }
          ]
        }
        """

        let userPrompt = """
        用户目标：起床 \(settings.wakeTargetHHMM)，睡眠 \(settings.sleepTargetHours)h，工作日 \(settings.workTargetHours)h，学习 \(settings.learnTargetMinutes)m。
        反愿景：\(identity.antiVision.isEmpty ? "未填" : identity.antiVision)
        本月主线：\(identity.monthlyBoss.isEmpty ? "未填" : identity.monthlyBoss)

        近 7 天真实作息记录：
        \(lines)
        """

        let raw = try await complete(system: systemPrompt, user: userPrompt, config: config)
        return try decodeJSON(WeeklyCoachResponse.self, from: raw)
    }

    // MARK: - OpenAI-Compatible HTTP Transport

    private func complete(system: String, user: String, config: AIConfig) async throws -> String {
        guard config.isConfigured else { throw AIServiceError.notConfigured }

        let trimmedBase = config.baseURL
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let endpoint = trimmedBase.hasSuffix("/chat/completions")
            ? trimmedBase
            : "\(trimmedBase)/chat/completions"

        guard let url = URL(string: endpoint) else {
            throw AIServiceError.invalidURL
        }

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 35
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(config.apiKey.trimmingCharacters(in: .whitespacesAndNewlines))", forHTTPHeaderField: "Authorization")

        let body: [String: Any] = [
            "model": config.model.trimmingCharacters(in: .whitespacesAndNewlines),
            "temperature": 0.3,
            "messages": [
                ["role": "system", "content": system],
                ["role": "user", "content": user],
            ],
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response) = try await URLSession.shared.data(for: req)
        let httpStatus = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(httpStatus) else {
            let errText = String(data: data, encoding: .utf8) ?? "请求失败"
            throw AIServiceError.httpError(httpStatus, String(errText.prefix(160)))
        }

        struct ChatChoice: Decodable {
            struct Msg: Decodable { let content: String? }
            let message: Msg
        }
        struct ChatResp: Decodable { let choices: [ChatChoice] }

        let decoded = try JSONDecoder().decode(ChatResp.self, from: data)
        guard let content = decoded.choices.first?.message.content, !content.isEmpty else {
            throw AIServiceError.invalidJSON("模型返回空内容")
        }
        return content
    }

    private func decodeJSON<T: Decodable>(_ type: T.Type, from raw: String) throws -> T {
        let cleaned = extractJSONObject(from: raw)
        guard let data = cleaned.data(using: .utf8) else {
            throw AIServiceError.invalidJSON("UTF-8 编码异常")
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw AIServiceError.invalidJSON(error.localizedDescription)
        }
    }

    private func extractJSONObject(from text: String) -> String {
        var s = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("```") {
            if let firstNewline = s.firstIndex(of: "\n") {
                s = String(s[s.index(after: firstNewline)...])
            }
            if let lastFence = s.range(of: "```", options: .backwards) {
                s = String(s[..<lastFence.lowerBound])
            }
        }
        if let firstBrace = s.firstIndex(of: "{"),
           let lastBrace = s.lastIndex(of: "}") {
            return String(s[firstBrace...lastBrace])
        }
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
