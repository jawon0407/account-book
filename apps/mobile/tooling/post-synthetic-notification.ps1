param(
  [Parameter(Mandatory=$true)][string]$AdbPath,
  [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z0-9._:-]+$')][string]$Serial,
  [Parameter(Mandatory=$true)][ValidateSet('expense','income','approval','amount-mismatch','current-expense','duplicate-expense','nh-income','nh-fee','mg-expense','mg-fee','card-bill','card-payment','L02','L04','L06','L10','L12','L14','C01')][string]$Case
)
$ErrorActionPreference = 'Stop'
# Fixed, fictional examples only. No real notifications, permissions or account data are read.
$title = '출금 19,800원'
$body = "가*나 10/29 15:53 123456-**-***789 가상상점`n체크카드출금 19,800 잔액230,121"
switch ($Case) {
  'current-expense' {
    # '/' is a culture-dependent date separator in .NET. Keep the synthetic
    # bank fixture deterministic even on Korean Windows (whose separator is '-').
    $clock = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, 'Korea Standard Time').ToString('yyyy/MM/dd HH:mm', [Globalization.CultureInfo]::InvariantCulture)
    $body = "가*나 $clock 123456-**-***789 가상검증상점`n체크카드출금 19,800 잔액230,121"
  }
  'income' {
    $title = '입금 20,000원'
    $body = "가*나 10/29 15:54 123456-**-***789 가상입금자`n전자금융입금 20,000 잔액250,121"
  }
  'duplicate-expense' {
    $clock = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, 'Korea Standard Time').ToString('yyyy/MM/dd HH:mm', [Globalization.CultureInfo]::InvariantCulture)
    $body = "가*나 $clock 123456-**-***789 가상중복검증`n체크카드출금 19,800 잔액230,121"
  }
  'approval' { $title = '승인 19,800원' }
  'amount-mismatch' { $title = '출금 19,801원' }
  'nh-income' { $title = 'NH농협'; $body = "농협 입금3,210원`n02/03 09:14 111-****-2222-33`n가상인 잔액28,765원" }
  'nh-fee' { $title = 'NH농협'; $body = "농협02/04 05:23 111-****-2222-33`n자동출금710원(UMS수수료)`n잔액28,055원" }
  'mg-expense' { $title = 'MG새마을금고'; $body = "[Web발신]`n<새마을금고>111122**3`n(주)가상상점 출금4,321`n잔액12,345원 02/05 16:45" }
  'mg-fee' { $title = 'MG새마을금고'; $body = "[Web발신]`n[새마을금고] 1111-2222-****-3`n입출금알림수수료 230원 출금`n111122**3 02/06 04:12`n잔액0원" }
  'card-payment' { $title = '19,800원 결제'; $body = 'KB국민체크 | 가상검증상점(일시불)' }
  'card-bill' {
    $date = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, 'Korea Standard Time')
    $title = 'NH농협카드'
    $body = "[NH농협카드] $($date.Month)월 $($date.Day)일 결제예정금액 안내`n■ 결제금액 : 24,000원 (포인트 600)`n■ 기준일 : $($date.Month)월 $($date.Day)일"
  }
}
$tag = 'account-book-test-' + $Case + '-' + [Guid]::NewGuid().ToString('N')
if ($Case -match '^(L02|L04|L06|L10|L12|L14|C01)$') {
  $id = $Case.ToUpperInvariant()
  $clock = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'Korea Standard Time').ToString('MM/dd HH:mm',[Globalization.CultureInfo]::InvariantCulture)
  $income = $id -in @('L02','L04','L06')
  $dir = if ($income) { '입금' } else { '출금' }
  $party = if ($income) { '모의 송금인' } else { '모의상점' }
  # Distinct amounts identify each row independently of display order or missing dates.
  $amount = @{ L02='6,702'; L04='6,704'; L06='6,706'; L10='4,910'; L12='4,912'; L14='4,914'; C01='4,900' }[$id]
  $title = "$dir ${amount}원"
  $body = "모*씨님 $clock 000000-**-***321`n$party"
  if ($id -eq 'L04') { $body += "`n전자금융입금 ${amount}원" }
  if ($id -eq 'L12') { $body += "`n오픈뱅킹출금 ${amount}원" }
  if ($id -in @('L06','L14')) { $body += "`n잔액 91,000원" }
  if ($id -eq 'C01') { $body = "$party 오픈뱅킹출금 ${amount}원" }
  $tag = "account-book-test-kb-layout-$id"
}
# Shell text is exclusively from the closed cases above; no user-supplied body is interpolated.
$command = "cmd notification post -S bigtext -t '$title' '$tag' '$body'"
$result = & $AdbPath -s $Serial shell $command 2>&1
if ($LASTEXITCODE -ne 0 -or ($result -join "`n") -match '(?im)exception|error|^usage:|unknown command') {
  throw 'Synthetic notification request failed. No permission was changed.'
}
# Posting success alone does not prove that NotificationListenerService received the event.
Write-Output "Submitted synthetic case: $Case (delivery unverified; confirm the app preview separately)."
