# The part "account" of launcher-network.ps1: the player's account changes
# somewhere else while the launcher is open. A theme picked on titan.tf shows in
# the launcher and one picked in the launcher is saved to the account (#668); a
# connection that comes back as the same player reads nothing again, and one
# that comes back signed out shows that at once (#4118). launcher-site.mjs plays
# titan.tf with the account and its live stream.
$IsLight = "document.documentElement.classList.contains('light')"
$SaysSignIn = "[...document.querySelectorAll('button')].some(one=>one.textContent.trim()==='Sign in')"

# Another window takes the screen, then the player goes back to the launcher:
# that is when it asks the account, at most every 15 s.
function Switch-Back {
	$other = Start-Process notepad -PassThru
	Start-Sleep -Seconds 17
	Stop-Process $other -Force
	Start-Process $Exe
}

Step account 'signing in' {
	$null = Get-Seen 'account'
	Enter-Account
	$now = Invoke-Page "({light:$IsLight,signIn:$SaysSignIn})"
	if ($now.light -or $now.signIn) { throw "a new account has the dark theme and no Sign in: $($now | ConvertTo-Json -Compress)" }
}

Step account 'a theme picked on titan.tf' {
	$null = Get-Seen 'theme?is=light'
	Switch-Back
	$took = Wait-For 20 { Invoke-Page $IsLight }
	Save-Picture 'theme-from-titan'
	if (-not (Invoke-Page $IsLight)) { throw 'the launcher is still dark' }
	Add-Note "light picked on titan.tf: the launcher is light $took"
}

Step account 'a theme picked in the launcher' {
	$null = Invoke-Page "(location.hash='settings',1)"
	Start-Sleep -Seconds 4
	$null = Invoke-Page "document.querySelector('main button[aria-label=Dark]').click()"
	$took = Wait-For 20 { (Get-Seen).account.values.appearance -eq 'dark' }
	$is = (Get-Seen).account.values.appearance
	if ($is -ne 'dark') { throw "the account has $is" }
	Switch-Back
	Start-Sleep -Seconds 5
	Save-Picture 'theme-from-launcher'
	if (Invoke-Page $IsLight) { throw 'the launcher went back to light' }
	Add-Note "dark picked in the launcher: on the account $took, and the launcher stays dark"
}

Step account 'the same player again' {
	Open-Row 'Home'
	Start-Sleep -Seconds 10
	Clear-Calls
	$null = Get-Seen 'clear'
	$null = Get-Seen 'drop'
	$took = Wait-For 30 { (Get-Seen).seen.'/api/live' }
	Start-Sleep -Seconds 8
	$seen = (Get-Seen).seen
	$again = "live $([int]$seen.'/api/live'.requests), account $(Get-Calls 'get_account'), servers $(Get-Calls 'list_servers')"
	if ($again -ne 'live 1, account 0, servers 0') { throw "read again: $again" }
	Add-Note "the connection comes back as the same player ${took}: nothing is read again"
}

Step account 'signed out from another device' {
	if (Invoke-Page $SaysSignIn) { throw 'signed out before the check' }
	Save-Picture 'signed-in'
	$null = Get-Seen 'sign-out'
	$took = Wait-For 45 { Invoke-Page $SaysSignIn }
	Save-Picture 'signed-out'
	if (-not (Invoke-Page $SaysSignIn)) { throw 'the open window still shows the player' }
	Add-Note "signed out from another device: the open window shows Sign in $took"
}
