package com.accountbook.syntheticprobe;

public class ProbeFeedbackTest {
    static String feedback(String kind, String dir, long amount, String name) {
        return ProbeFeedback.reason(kind, dir, amount, name, "OUT", 1200, "합성상점", 93000);
    }
    static void eq(String expected, String actual) {
        if (!expected.equals(actual)) throw new AssertionError(expected+" != "+actual);
    }
    public static void main(String[] args) {
        eq("입출금 방향 불일치", feedback("TYPED","IN",1200,"합성상점"));
        eq("거래금액 자리에 잔액", feedback("TYPED","OUT",93000,"합성상점"));
        eq("거래금액 불일치", feedback("TYPED","OUT",100,"합성상점"));
        eq("상대명 누락", feedback("TYPED","OUT",1200,null));
        eq("상대명 불일치", feedback("TYPED","OUT",1200,"다른 이름"));
        eq("입출금 방향 불일치 · 거래금액 자리에 잔액 · 상대명 누락",feedback("TYPED","IN",93000,null));
        eq("세 필드는 일치 · 그래프 검증 보류", feedback("TYPED","OUT",1200,"합성상점"));
        eq("응답에 JSON 코드 블록 포함",feedback("FENCE",null,0,null));
        eq("필드 이름 또는 자료형 불일치",feedback("SCHEMA",null,0,null));
        eq("응답 본문 없음",feedback("EMPTY",null,0,null));
        eq("JSON 구문 오류",feedback("JSON",null,0,null));
        eq("응답 길이 제한 초과",feedback("OVERSIZE",null,0,null));
        eq("그래프 검증 보류",feedback("unknown diagnostic, must not be displayed",null,0,null));
        System.out.println("13 diagnostic cases passed");
    }
}
