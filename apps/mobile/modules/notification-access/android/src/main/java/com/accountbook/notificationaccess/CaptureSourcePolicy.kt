package com.accountbook.notificationaccess

/**
 * 일반 빌드는 전경 판독 출처가 없다. 실알림 단건 시험은 별도 백그라운드 세션만 허용한다.
 * @param syntheticOnly 명시적으로 선택한 debug 빌드에서만 true. 실행 중 변경할 수 없다.
 */
class CaptureSourcePolicy(private val syntheticOnly: Boolean, private val qwenFixture: Boolean = false) {
  val packageName = if (syntheticOnly) "com.android.shell" else null

  /** OS가 준 출처와 태그만 검사하며, 알림 본문은 이 검사가 끝난 뒤 읽는다. */
  fun accepts(packageName: String, tag: String?): Boolean {
    if (packageName != this.packageName) return false
    if (tag == SyntheticQwenEvidence.TAG) return qwenFixture
    return tag != null && tag.startsWith(TEST_PREFIX) && tag.length > TEST_PREFIX.length
  }

  private companion object { const val TEST_PREFIX = "account-book-test-" }
}
