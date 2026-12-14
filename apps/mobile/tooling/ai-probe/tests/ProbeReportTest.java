package com.accountbook.syntheticprobe;

public class ProbeReportTest {
    static void check(boolean yes) { if (!yes) throw new AssertionError(); }
    public static void main(String[] args) {
        String raw = "  ```json\n{\"amountKrw\":93000}\n```  ";
        check(ProbeReport.preview(raw).equals(raw));
        check(ProbeReport.preview("").contains("빈 응답"));
        String longAnswer = "a".repeat(2048) + "NOT-IN-PREVIEW";
        check(!ProbeReport.preview(longAnswer).contains("NOT-IN-PREVIEW"));
        check(ProbeReport.preview(longAnswer).contains("일부만 표시"));
        String report = ProbeReport.render("합성 입력", raw, "UNWRAPPED", "TYPED", "틀린 후보", "REVIEW_NO_POST", "합성 정답");
        for (String part : new String[]{"합성 입력",raw,"코드 블록 제거","틀린 후보","REVIEW_NO_POST","합성 정답"}) check(report.contains(part));
        String noCandidate = ProbeReport.render("합성 입력", "결과: ?", "DIRECT", "JSON", "", "REVIEW_NO_POST", "정답");
        check(noCandidate.contains("JSON 구문 오류") && noCandidate.contains("추출되지 않음"));
        System.out.println("Synthetic report: raw text, bounds, parser route, failed extraction and comparison passed");
    }
}
