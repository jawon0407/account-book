/** 동의 팝업과 설명 화면이 같은 실제 빌드 범위를 안내하도록 공유한다. */
export type CaptureMode = { readonly background?: boolean; readonly syntheticOnly?: boolean };
export const bankPilotChoices = [
  { source: "com.kakaobank.channel", label: "카카오뱅크" },
  { source: "viva.republica.toss", label: "토스" },
  { source: "com.kbstar.kbbank", label: "KB스타뱅킹" },
] as const;
export function captureDisclosure(mode?: CaptureMode) {
  const background = mode?.background === true;
  const live = background && mode?.syntheticOnly === false;
  if (!live && mode?.syntheticOnly !== true) {
    const scope = "이 버전은 알림 판독을 지원하지 않아요. 거래는 장부에 직접 기록해 주세요.";
    const accessIntro = "다른 앱의 알림 내용을 읽거나 거래로 저장하지 않아요.";
    const stop = "기존 동의는 철회할 수 있어요. Android 알림 접근은 휴대폰 설정에서 직접 꺼 주세요. 이미 저장한 거래는 유지돼요.";
    return { available: false, scope, accessIntro, accessAppName: "Account Book Dev",
      lifecycle: "", fields: "", memory: "", stop, choice: "", consent: scope, start: scope };
  }
  const accessIntro = live
    ? "선택한 은행 앱 한 곳의 새 입출금만 시험해요. 문자·카카오톡은 처리하지 않아요."
    : "가짜 시험 알림만 판독해요. 실제 금융 알림은 서버에 저장하지 않아요.";
  const accessAppName = live ? "Account Book Bank Pilot" : "Account Book Dev";
  const scope = live
    ? `실제 알림 제한 시험 버전이에요. ${bankPilotChoices.map(({ label }) => label).join("·")} 중 직접 고른 한 앱에서, 시작 후 최대 10분 동안 새 입출금 1건만 전용 로컬 시험 장부에 기록해요. 문자·카카오톡은 아직 처리하지 않아요. 대조 후 시험 데이터를 삭제해요.`
    : "합성 전용 시험 단계예요. 가짜 시험 알림만 지정된 시험 계정에 저장하고 실제 금융 알림은 서버에 저장하지 않아요.";
  const lifecycle = background
    ? "명시적으로 시작하면 다른 화면·앱으로 이동해도 처리를 계속해요. 로그인 인증 만료·갱신, 앱 강제 종료·프로세스 종료·OS 재부팅·서비스 연결 해제 후에는 자동 재시작하지 않아요. 앱에서 인증 상태를 확인하고 판독 시작을 다시 눌러 주세요. Android 절전 정책으로 빠진 알림은 수기로 보완해 주세요."
    : "이 설정 화면에서 명시적으로 시작한 동안만 판독해요. 다른 화면·앱으로 이동하면 중지하며 자동 재시작하지 않아요.";
  const fields = "거래 고유 ID·입출금 구분·금액·거래 상대명·수신 시각·출처·판독 버전·권한 버전·계좌 끝 3~4자리와 중복 비교용 실행 ID/도착 간격을 서버에 보내요. 연도·날짜·시각이 명확하면 Asia/Seoul 기준 거래 시각도 보내고, 불명확하면 수신 시각 기준의 확인 필요 거래로 기록해요. 원문·전체 계좌번호·일반 대화·인증번호·광고·과거 내역은 보내지 않아요.";
  const memory = background
    ? "원문은 디스크에 저장하지 않아요. 지원 출처의 새 알림은 최대 8건을 메모리에서 최대 5초만 대기시키며, 서버 권한 확인 후 읽고 참조를 버려요. 판독한 최소 거래 정보와 실행 자격도 메모리에만 두며 중지·철회·로그아웃 때 폐기해요."
    : "원문은 판독 후 버려요. 최신 미리보기와 최대 32건의 시험 전달 자료는 메모리에만 두며 중지할 때 지워요.";
  const stop = "새 알림마다 로그인·동의·대표 기기 권한을 서버에서 확인해요. 중지·철회·권한 해제·로그아웃은 새 처리를 막지만 이미 접수된 거래는 지우지 않아요. 저장 응답이 불확실하면 결과를 한 번 조회하고 중지해요. 자동 재전송하지 않으므로 장부를 먼저 확인하고 빠진 내역만 직접 작성해 주세요.";
  const choice = "동의 버전·시각·계정·설치 식별자를 서버에 보관해요. 동의는 선택 사항이며 거절해도 수기 장부를 사용할 수 있어요. 알림 허용만으로 대표 기기가 지정되거나 판독이 시작되지 않아요. 이전 동의는 새 동의로 자동 전환하지 않아요.";
  return { available: true, scope, accessIntro, accessAppName, lifecycle, fields, memory, stop, choice,
    consent: [scope, lifecycle, fields, memory, stop, choice].join("\n\n"),
    start: [scope,lifecycle,stop].join("\n\n") };
}
