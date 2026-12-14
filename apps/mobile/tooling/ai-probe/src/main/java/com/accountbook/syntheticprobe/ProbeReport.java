package com.accountbook.syntheticprobe;

/** Plain text for the developer on this device; never used as input to scoring. */
final class ProbeReport {
    static final int RESPONSE_LIMIT = 2048;

    static String preview(String response) {
        if (response.isEmpty()) return "(빈 응답)";
        if (response.length() <= RESPONSE_LIMIT) return response;
        return response.substring(0, RESPONSE_LIMIT) + "\n… (일부만 표시)";
    }

    static String render(String frame, String preview, String route, String kind, String candidate,
                         String decision, String expected) {
        String method = "UNWRAPPED".equals(route) ? "코드 블록 제거 → JSON 해석"
                      : "DIRECT".equals(route) ? "원문 그대로 JSON 해석" : "해석하지 않음";
        return "1. 모델에 전달한 합성 알림\n" + frame
            + "\n\n2. Qwen 실제 응답 (텍스트)\n" + preview
            + "\n\n3. 응답 해석\n" + method + " · " + ProbeFeedback.formatStatus(kind)
            + "\n\n4. 추출한 값\n" + (candidate.isEmpty() ? "추출되지 않음" : candidate)
            + "\n\n5. 합성 정답 (모델에 제공하지 않음)\n" + expected
            + "\n\n6. 그래프 판정 (실제 저장 없음)\n" + decision;
    }
}
