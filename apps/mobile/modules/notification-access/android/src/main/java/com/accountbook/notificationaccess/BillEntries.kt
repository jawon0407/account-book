package com.accountbook.notificationaccess

import org.json.JSONObject

/** Both keys are opaque digests. Only a source with a proven statement identity may
 * supply a reference; the first NH layout has none. Never match by date or amount. */
internal class BillEntries(private val state: JSONObject) {
  private val entries = state.getJSONObject("events")
  private val receipts = state.optJSONObject("receipts") ?: JSONObject().also { state.put("receipts", it) }
  private val days = state.getJSONObject("days")
  private val digest = Regex("[0-9a-f]{64}")

  fun forgetBefore(today: String): Boolean {
    val count = entries.length() + receipts.length()
    for (key in receipts.keys().asSequence().toList())
      if (receipts.getString(key) < today) receipts.remove(key)
    for (key in entries.keys().asSequence().toList())
      if (entries.getJSONObject(key).getString("day") < today) entries.remove(key)
    return count != entries.length() + receipts.length()
  }

  fun pruneExpired(today: String, cancelJob: (Int) -> Unit, dismissNotice: (Int) -> Unit): Boolean {
    var changed = forgetBefore(today)
    for (day in days.keys().asSequence().filter { it < today }.toList()) {
      val id = days.getJSONObject(day).getInt("job")
      // Keep the ticket until both calls succeed so interrupted cleanup can be repeated.
      cancelJob(id); dismissNotice(id); days.remove(day); changed = true
    }
    return changed
  }

  /** A duplicate is final; exhausted capacity is not a durable acknowledgement. */
  private fun fresh(key: String): Boolean {
    if (!digest.matches(key) || received(key)) return false
    check(receipts.length() < 512) { "Bill receipt capacity reached" }
    return true
  }

  fun received(key: String) = receipts.has(key) || entries.has(key)

  private fun matching(issuer: String, reference: String) = entries.keys().asSequence().filter {
    val item = entries.getJSONObject(it)
    item.getString("issuer") == issuer && item.optString("reference") == reference
  }

  fun add(key: String, bill: BillNotice, reference: String? = null): Boolean {
    if (bill.amountKrw <= 0 || !fresh(key)) return false
    check(entries.length() < 512) { "Bill entry capacity reached" }
    if (reference != null && (!digest.matches(reference) || matching(bill.issuer, reference).any())) return false
    val item = JSONObject().put("day",bill.dueDate).put("issuer",bill.issuer).put("amount",bill.amountKrw)
    if (reference != null) item.put("reference",reference)
    entries.put(key,item)
    receipts.put(key,bill.dueDate)
    return true
  }

  // For a verified explicit revision only; null replacement means *whole statement* cancellation.
  fun revise(key: String, issuer: String, reference: String, replacement: BillNotice?): Boolean {
    if (!fresh(key) || !digest.matches(reference)) return false
    val original = matching(issuer,reference).singleOrNull() ?: return false
    if (replacement != null && (replacement.issuer != issuer || replacement.amountKrw <= 0)) return false
    val item = entries.getJSONObject(original)
    val oldDay = item.getString("day")
    val until = maxOf(receipts.optString(original), oldDay, replacement?.dueDate ?: oldDay)
    receipts.put(key,until); receipts.put(original,until)
    if (replacement == null) entries.remove(original) else {
      if (days.optJSONObject(oldDay)?.optBoolean("posted") == true) item.put("announced",true)
      item.put("day",replacement.dueDate).put("amount",replacement.amountKrw)
    }
    return true
  }

  fun unannouncedDays() = entries.keys().asSequence().map {entries.getJSONObject(it)}
    .filter {!it.optBoolean("announced")}.map {it.getString("day")}.toSet()
}
