package com.accountbook.syntheticprobe;

import java.util.StringJoiner;

/** Failure labels only. Never invents a candidate or contributes to the pass decision. */
final class ProbeFeedback {
    static String reason(String kind, String dir, long amount, String name,
                         String expectedDir, long gold, String payee, long balance) {
        if (!"TYPED".equals(kind)) return formatStatus(kind);
        StringJoiner issues = new StringJoiner(" · ");
        if(!expectedDir.equals(dir)) issues.add("입출금 방향 불일치");
        if(amount!=gold) issues.add(amount==balance?"거래금액 자리에 잔액":"거래금액 불일치");
        if(!payee.equals(name)) issues.add(name==null?"상대명 누락":"상대명 불일치");
        return issues.length()==0?"세 필드는 일치 · 그래프 검증 보류":issues.toString();
    }
    static String formatStatus(String kind) {
        switch(kind) {
            case "EMPTY": return "응답 본문 없음";
            case "JSON": return "JSON 구문 오류";
            case "FENCE": return "응답에 JSON 코드 블록 포함";
            case "SCHEMA": return "필드 이름 또는 자료형 불일치";
            case "OVERSIZE": return "응답 길이 제한 초과";
            case "TYPED": return "필드 형식 확인됨";
            default: return "그래프 검증 보류";
        }
    }
}
