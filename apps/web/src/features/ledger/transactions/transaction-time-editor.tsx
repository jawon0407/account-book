import styles from "../ledger.module.css";

export type ClockDraft = { date: string; clock: string; zone: string };
/** @param value 발생 지역 기준의 명시적 입력. @param onChange 초안만 갱신하며 저장은 상위 form이 담당한다. */
export function TransactionTimeEditor({ value, onChange }: { value: ClockDraft; onChange(value: ClockDraft): void }) {
  return <>
    <p className={styles.muted}>알림 수신 시각 대신 실제 거래 시각을 입력해 주세요. 장부 날짜는 당시 거주 기준으로 서버에서 계산해요.</p>
    <label htmlFor="clock-date">발생 지역 날짜</label><input id="clock-date" type="date" value={value.date} onChange={e => onChange({ ...value, date: e.target.value })} />
    <label htmlFor="clock-time">발생 시각 (24시간)</label><input id="clock-time" type="time" step="60" value={value.clock} onChange={e => onChange({ ...value, clock: e.target.value })} />
    <label htmlFor="clock-zone">발생 지역 시간대</label><input id="clock-zone" maxLength={128} autoComplete="off" placeholder="예: Asia/Seoul" value={value.zone} onChange={e => onChange({ ...value, zone: e.target.value })} />
  </>;
}
