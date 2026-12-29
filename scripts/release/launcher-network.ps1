# What a published launcher does with a slow titan.tf, a lost connection and
# files it has already (#1459): the same steps for two releases show what a
# change is worth. Changes this machine: for a throwaway runner only.
#
# Parts that need nothing from each other, so each gets its own runner:
# home (pictures, size of answers, changing pages), pack (an install, Play
# without GitHub, a lost connection), outage (GitHub and titan.tf don't
# answer), slow (a stopped sound download, then titan.tf doesn't answer),
# lists (a long filter list, a long chat), behind (TF2 in front) and hidden (what
# it asks titan.tf while minimized or in the tray, and the slowest answers). Those of
# launcher-packs.ps1: mvm, slender, disk, playing, many, update and pictures. Those of
# launcher-repair.ps1: damaged and uninstall. That of launcher-idle.ps1: idle.
# That of launcher-blocked.ps1: blocked. That of launcher-account.ps1: account.
#
#   pwsh scripts/release/launcher-network.ps1 -Setup <setup.exe> -Version <x.y.z> -Part home -Out <folder>
param(
	[Parameter(Mandatory)] [string] $Setup,
	[Parameter(Mandatory)] [string] $Version,
	[Parameter(Mandatory)] [ValidateSet('home', 'pack', 'outage', 'slow', 'lists', 'behind', 'hidden', 'mvm', 'slender', 'disk', 'playing', 'damaged', 'uninstall', 'many', 'update', 'pictures', 'idle', 'blocked', 'account')] [string] $Part,
	[string] $Out = 'out'
)
$ErrorActionPreference = 'Stop'
$Port = 9222
$SitePort = 4600
$Site = "http://localhost:$SitePort"
$Exe = "$env:LOCALAPPDATA\Titan Launcher\titan-desktop.exe"
$Hosts = "$env:SystemRoot\System32\drivers\etc\hosts"
$Notes = [System.Collections.Generic.List[string]]::new()
New-Item -ItemType Directory -Force $Out | Out-Null

# The steps that broke: the run goes red for them once the notes are kept.
$Failed = [Collections.Generic.List[string]]::new()

function Add-Note([string] $Text) {
	$Notes.Add($Text)
	Write-Host $Text
}

function Invoke-Page([string] $Expression, [int] $Wait = 0) {
	$said = node "$PSScriptRoot/launcher-page.mjs" $Port $Expression $Wait
	if ($LASTEXITCODE) { throw "the page refused: $Expression" }
	$said | ConvertFrom-Json
}

# One of the launcher's own commands: its answer or error, and the seconds.
function Invoke-Launcher([string] $Command, [string] $Arguments = '{}', [string] $Answer = '0') {
	Invoke-Page "(()=>{const t=performance.now();const s=()=>Math.round((performance.now()-t)/100)/10;return window.__TAURI_INTERNALS__.invoke('$Command',$Arguments).then(a=>({ok:true,seconds:s(),answer:$Answer}),e=>({ok:false,seconds:s(),answer:e.message??String(e)}))})()"
}

function Start-Launcher([int] $Settle = 5) {
	Start-Process $Exe
	$null = Invoke-Page 'new Promise(done=>{const look=()=>document.documentElement?.dataset.appReady===undefined?setTimeout(look,50):done(1);look()})' 90
	Start-Sleep -Seconds $Settle
}

function Stop-Launcher {
	Get-Process titan-desktop -ErrorAction SilentlyContinue | Stop-Process -Force
	Start-Sleep -Seconds 5
}

function Open-Row([string] $Name) {
	$null = Invoke-Page "[...document.querySelectorAll('nav button')].find(row=>row.textContent.trim()==='$Name').click()"
	Start-Sleep -Seconds 3
}

# How often the page asked for these commands since the last Clear-Calls: each
# one is a request of the page to the launcher itself.
function Clear-Calls { $null = Invoke-Page '(performance.setResourceTimingBufferSize(20000),performance.clearResourceTimings(),1)' }
function Get-Calls([string] $Command) {
	$all, $these = Invoke-Page "(()=>{const names=performance.getEntriesByType('resource').map(r=>r.name).filter(n=>n.startsWith('http://ipc.localhost/'));return [names.length,names.filter(n=>n.endsWith('/$Command')).length]})()"
	if (-not $all) { throw 'the page shows none of its commands' }
	$these
}

# Starts an expression in the page and goes on; its answer ends in the log.
function Start-Page([string] $Expression, [string] $Log) {
	$run = Start-Process node -ArgumentList "`"$PSScriptRoot/launcher-page.mjs`"", $Port, "`"$Expression`"" -PassThru -NoNewWindow -RedirectStandardOutput $Log -RedirectStandardError "$Log.err"
	$null = $run.Handle
	$run
}

# Steam's note on TF2, which the launcher reads.
function Set-Tf2([bool] $Running) {
	New-Item 'HKCU:\Software\Valve\Steam' -Force | Out-Null
	Set-ItemProperty 'HKCU:\Software\Valve\Steam' RunningAppID ($Running ? 440 : 0) -Type DWord
}

# JavaScript: `await busy(ms)` is how many of these ms the page had work.
$Busy = 'const busy=ms=>new Promise(done=>{const line=new MessageChannel();const end=performance.now()+ms;let last=performance.now(),sum=0;line.port1.onmessage=()=>{const now=performance.now();if(now-last>1)sum+=now-last;last=now;now<end?line.port2.postMessage(0):done(sum)};line.port2.postMessage(0)});'

# The made-up player of launcher-site.mjs.
function Enter-Account {
	$null = Invoke-Launcher 'start_sign_in'
	$end = (Get-Date).AddSeconds(60)
	while (-not ($state = (Get-Seen).signIn)) {
		if ((Get-Date) -gt $end) { throw 'no browser came' }
		Start-Sleep -Seconds 1
	}
	Start-Process $Exe "titan-desktop://auth?state=$state&code=$('c' * 32)"
	Start-Sleep -Seconds 10
	$who = Invoke-Launcher 'get_account' '{}' '(a?.user.name??null)'
	if ($who.answer -ne 'Check') { throw "not signed in: $($who | ConvertTo-Json -Compress)" }
}

function Get-Seen([string] $Step = 'look') { Invoke-RestMethod "$Site/check/$Step" }

function Save-Picture([string] $Name) {
	Add-Type -AssemblyName System.Windows.Forms, System.Drawing
	$area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
	$picture = [Drawing.Bitmap]::new($area.Width, $area.Height)
	$canvas = [Drawing.Graphics]::FromImage($picture)
	$canvas.CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
	$picture.Save((Join-Path (Resolve-Path $Out) "$Name.png"))
	$canvas.Dispose(); $picture.Dispose()
}

# A step that can't be measured says so and leaves the others alone.
function Step([string] $Of, [string] $Name, [scriptblock] $Do) {
	if ($Of -ne $Part) { return }
	try { & $Do } catch {
		Add-Note "${Name}: not measured, $($_.Exception.Message)"
		$Failed.Add($Name)
	}
}

$install = Start-Process $Setup -ArgumentList '/S' -PassThru
$null = $install.Handle
if (-not $install.WaitForExit(240000) -or $install.ExitCode) { throw 'the setup failed' }
$open = "--remote-debugging-port=$Port --remote-allow-origins=*"
$key = 'HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
New-Item -Force $key | Out-Null
Set-ItemProperty $key '*' $open
Set-ItemProperty $key 'titan-desktop.exe' $open
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $open
$game = Join-Path $env:RUNNER_TEMP 'tf2'
New-Item -ItemType Directory -Force "$game\tf\custom" | Out-Null
Set-Content "$game\tf\gameinfo.txt" "`"GameInfo`"`n{`n`tgame `"Team Fortress 2`"`n}"

Start-Launcher ($Part -eq 'home' ? 15 : 5)
$null = Invoke-Launcher 'update_settings' "{patch:{tf2Path:'$($game.Replace('\', '/'))',autoUpdateContent:false}}"
Step home 'pictures on Home' {
	$all = @(Invoke-Page "[...new Set(performance.getEntriesByType('resource').filter(r=>r.initiatorType==='img'||r.initiatorType==='css').map(r=>r.name).filter(n=>n.startsWith('https://')))]")
	$sizes = $all | ForEach-Object -ThrottleLimit 8 -Parallel { (Invoke-WebRequest $_ -UseBasicParsing).RawContentLength }
	$bytes = ($sizes | Measure-Object -Sum).Sum
	$all | Set-Content "$Out/pictures.txt"
	Add-Note "pictures on Home: $($all.Count) from the web, $([math]::Round($bytes / 1KB)) KB"
}

Step home 'picture of Downloads' {
	Save-Picture 'home'
	Open-Row 'Downloads'
	$null = Invoke-Page "[...document.querySelectorAll('main *')].find(one=>!one.children.length&&one.textContent.trim()==='Freak Fortress')?.scrollIntoView({block:'center'})"
	Start-Sleep -Seconds 3
	Save-Picture 'downloads'
}

# From here on the launcher talks to launcher-site.mjs.
Stop-Launcher
$file = "$env:APPDATA\tf.titan.desktop\settings.json"
$settings = Get-Content $file -Raw | ConvertFrom-Json
$settings | Add-Member -Force siteUrl $Site
$settings | ConvertTo-Json -Depth 20 | Set-Content $file
$proxy = Start-Process node -ArgumentList "`"$PSScriptRoot/launcher-site.mjs`"", $SitePort -PassThru -NoNewWindow
Start-Sleep -Seconds 2
Start-Launcher

Step home 'answers of titan.tf' {
	$seen = (Get-Seen).seen
	foreach ($path in '/api/servers', '/api/content/packs') {
		$one = $seen.$path
		Add-Note "${path}: $([math]::Round($one.bytes / $one.requests / 1KB, 1)) KB an answer, compression: $($one.encoding)"
	}
}

Step home 'changing pages' {
	Open-Row 'Home'
	# Once each, then a wait longer than the 15 s that a list used to stay fresh.
	Open-Row 'Downloads'; Open-Row 'Installations'; Open-Row 'Home'
	Start-Sleep -Seconds 16
	$null = Get-Seen 'clear'
	Clear-Calls
	foreach ($round in 1..4) { Open-Row 'Downloads'; Open-Row 'Installations'; Open-Row 'Home' }
	Add-Note "12 changes of page: the pack list was asked for $([int](Get-Seen).seen.'/api/content/packs'.requests) times, tf/custom was read $(Get-Calls 'list_custom_entries') times"
}

Step pack 'pack' {
	$ran = Invoke-Launcher 'install_content_pack' "{key:'core'}" '({mb:Math.round(a.downloadedBytes/1e5)/10,files:a.downloadedFiles,reused:a.reusedFiles})'
	Add-Note "Titan Core: $($ran.seconds) s, $($ran.answer | ConvertTo-Json -Compress)"
	$files = Get-ChildItem "$game\tf\custom" -Recurse -File
	$same = $files | Get-FileHash | Group-Object Hash
	Add-Note "Titan Core on disk: $($files.Count) files, $(@($same).Count) different ones"
}

Step pack 'Play without GitHub' {
	Stop-Launcher
	Set-Tf2 $false
	$before = Get-Content $Hosts -Raw
	Add-Content $Hosts "`n10.255.255.1 api.github.com"
	Clear-DnsClientCache
	Start-Process $Exe
	$null = Invoke-Page '1' 90
	$null = Invoke-Launcher 'update_settings' '{patch:{autoUpdateContent:true}}'
	$null = Invoke-Launcher 'launch_tf2'
	$said = Get-ChildItem "$env:LOCALAPPDATA\tf.titan.desktop\logs" -Filter *.log | Get-Content | Select-String 'before TF2: .*' | Select-Object -Last 1
	if (-not $said) { throw 'the launcher wrote nothing about packs before TF2' }
	Add-Note "GitHub doesn't answer: $($said.Matches[0].Value)"
	$null = Invoke-Launcher 'update_settings' '{patch:{autoUpdateContent:false}}'
	Set-Content $Hosts $before
	Clear-DnsClientCache
	Stop-Launcher
	Start-Launcher
}

Step pack 'lost connection' {
	$null = Invoke-Launcher 'uninstall_content_pack' "{key:'core'}"
	Set-NetFirewallProfile -All -Enabled True
	$log = Join-Path (Resolve-Path $Out) 'lost.log'
	$run = Start-Page "window.__TAURI_INTERNALS__.invoke('install_content_pack',{key:'core'}).then(a=>'installed, '+a.downloadedFiles+' files',e=>'failed: '+(e.message??e))" $log
	$clock = [Diagnostics.Stopwatch]::StartNew()
	Start-Sleep -Seconds 4
	if ($run.HasExited) { throw "the install ended before the cut: $(Get-Content $log -Raw)" }
	New-NetFirewallRule -DisplayName 'launcher offline' -Program $Exe -Direction Outbound -Action Block | Out-Null
	$early = $run.WaitForExit(100000)
	Remove-NetFirewallRule -DisplayName 'launcher offline'
	if (-not $run.WaitForExit(300000)) { throw 'the install never ended' }
	Add-Note "no connection for $($early ? 'up to ' : '')100 s during an install: $((Get-Content $log -Raw).Trim()) after $([math]::Round($clock.Elapsed.TotalSeconds)) s"
}

Step outage 'GitHub' {
	Stop-Launcher
	# An address nobody answers on, for api.github.com only.
	Add-Content $Hosts "`n10.255.255.1 api.github.com"
	Clear-DnsClientCache
	Start-Process $Exe
	$null = Invoke-Page '1' 90
	$ran = Invoke-Launcher 'list_content_packs'
	Add-Note "GitHub doesn't answer: the list of Downloads after $($ran.seconds) s"
}

Step outage 'sign out' {
	Enter-Account
	$null = Get-Seen 'slow?on=1'
	$ran = Invoke-Launcher 'sign_out'
	$who = Invoke-Launcher 'get_account' '{}' '(a?.user.name??null)'
	Add-Note "titan.tf doesn't answer: signed out after $($ran.seconds) s, still an account here: $($null -ne $who.answer)"
}

Step slow 'a stopped sound download' {
	# A pack of kill sounds of 98 MB, the largest on GameBanana.
	$get = "window.__TAURI_INTERNALS__.invoke('gamebanana_sound_use',{kind:'kill',id:82141}).then(a=>a.kind,e=>'failed: '+(e.message??e))"
	$file = "$game\tf\titan_staging\packs\0-titan-killsound\1522375.part"
	# A folder shows the size of an open file late, the file itself doesn't.
	$size = {
		try { $open = [IO.File]::Open($file, 'Open', 'Read', 'ReadWrite, Delete') } catch { return -1 }
		$open.Length
		$open.Dispose()
	}
	$end = (Get-Date).AddSeconds(60)
	$run = Start-Page $get (Join-Path (Resolve-Path $Out) 'sound-1.log')
	while (($now = & $size) -lt 5MB) {
		if ($run.HasExited -or (Get-Date) -gt $end) { throw "the download could not be stopped half way: $now bytes, $(Get-Content (Join-Path $Out 'sound-1.log'), (Join-Path $Out 'sound-1.log.err') -Raw)" }
		Start-Sleep -Milliseconds 20
	}
	Stop-Launcher
	$kept = & $size
	$id = fsutil file queryFileID $file
	Start-Launcher
	$log = Join-Path (Resolve-Path $Out) 'sound-2.log'
	$run = Start-Page $get $log
	$same = $true; $least = $most = $kept
	$clock = [Diagnostics.Stopwatch]::StartNew()
	while (-not $run.HasExited -and $clock.Elapsed.TotalSeconds -lt 150) {
		$now = & $size
		if ($now -ge 0) {
			$least = [math]::Min($least, $now); $most = [math]::Max($most, $now)
			$is = fsutil file queryFileID $file
			if ($LASTEXITCODE -eq 0 -and $is -ne $id) { $same = $false }
		}
		Start-Sleep -Milliseconds 20
	}
	# GameBanana's servers are slow at times: how far it got says enough.
	$ended = $run.HasExited ? "ended with $((Get-Content $log, "$log.err" -Raw) -join '')".Trim() : "at $([math]::Round($most / 1MB, 1)) MB and going"
	Add-Note "a sound download stopped at $([math]::Round($kept / 1MB, 1)) MB: the next try used the same file: $same, smallest size seen $([math]::Round($least / 1MB, 1)) MB, after $([math]::Round($clock.Elapsed.TotalSeconds)) s $ended"
}

Step slow 'slow titan.tf' {
	# A fresh start: nothing has told the launcher yet that titan.tf is away.
	Stop-Launcher
	Start-Launcher
	$null = Get-Seen 'slow?on=1'
	$ran = Invoke-Launcher 'list_servers' '{}' 'a.length'
	Add-Note "titan.tf doesn't answer: the server list after $($ran.seconds) s, $($ran.ok ? "$($ran.answer) saved servers" : $ran.answer)"
}

Step lists 'filter' {
	foreach ($number in 1..300) {
		$folder = New-Item -ItemType Directory -Force "$game\tf\custom\filter check $number"
		Set-Content "$folder\readme.txt" "$number"
	}
	Stop-Launcher
	Start-Launcher
	Open-Row 'Installations'
	# Every row matches each of these letters, so no row has to change.
	$keys = Invoke-Page "(async()=>{$Busy const box=document.querySelector('main input[placeholder^=Filter]');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;const own=[],all=[];for(const key of 'filter check'){const t=performance.now();set.call(box,box.value+key);box.dispatchEvent(new Event('input',{bubbles:true}));await null;const first=performance.now()-t;own.push(first);all.push(first+await busy(400))}const mid=l=>Math.round(l.sort((a,b)=>a-b)[l.length>>1]*10)/10;return {rows:document.querySelectorAll('main tbody tr').length,box:mid(own),all:mid(all),text:box.value}})()"
	if ($keys.text -ne 'filter check' -or $keys.rows -lt 300) { throw "the filter shows $($keys | ConvertTo-Json -Compress)" }
	Add-Note "a letter in the filter with $($keys.rows) rows: the box after $($keys.box) ms, $($keys.all) ms of work in all"
}

Step lists 'chat' {
	Enter-Account
	Open-Row 'Chat'
	$null = Invoke-Page "[...document.querySelectorAll('main button')].find(one=>one.textContent.trim()==='Start chatting').click()"
	Start-Sleep -Seconds 5
	$count = "document.querySelector('.site-chat').textContent.split('Check line').length-1"
	$old = Invoke-Page $count
	$idle = Invoke-Page "(async()=>{$Busy return Math.round(await busy(11000))})()"
	$null = Get-Seen 'say?lines=20'
	$work = Invoke-Page "(async()=>{$Busy return Math.round(await busy(11000))})()"
	$new = Invoke-Page $count
	if ($new - $old -ne 20) { throw "$old lines, then $new" }
	Save-Picture 'chat'
	Add-Note "20 new lines in a chat with $old lines: $([math]::Round(($work - $idle) / 20, 1)) ms of work for each ($idle ms in 11 s without a new line)"
}

Step behind 'behind TF2' {
	Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Front {
	[DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
	[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
	[DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
	[DllImport("user32.dll")] static extern void mouse_event(uint what, uint x, uint y, uint data, UIntPtr extra);
	public static uint InFront() { uint owner; GetWindowThreadProcessId(GetForegroundWindow(), out owner); return owner; }
	public static void Click(int x, int y) {
		SetCursorPos(x, y);
		mouse_event(2, 0, 0, 0, UIntPtr.Zero);
		mouse_event(4, 0, 0, 0, UIntPtr.Zero);
	}
}
'@
	$sees = "[document.hasFocus(),document.visibilityState,document.documentElement.hasAttribute('data-quiet')].join()"
	$focus = { param($when) Add-Note "${when}: in front is $((Get-Process -Id ([Front]::InFront())).Name), the page says $(Invoke-Page $sees)" }
	# Another window over the launcher while TF2 doesn't run.
	Set-Tf2 $false
	& $focus 'launcher open'
	$other = Start-Process notepad -PassThru
	Start-Sleep -Seconds 5
	& $focus 'notepad over it'
	Stop-Process $other -Force
	Start-Process $Exe
	Start-Sleep -Seconds 5
	& $focus 'launcher again'
	Open-Row 'Home'
	$look = {
		$from = [int](Get-Seen).seen.'/api/live'.hints
		Clear-Calls
		Start-Sleep -Seconds 60
		"$(Get-Calls 'list_servers') reads of the server list for $((Get-Seen).seen.'/api/live'.hints - $from) hints"
	}
	Add-Note "in front, 60 s: $(& $look)"
	# TF2 takes the screen, which sends the launcher to the tray. The player
	# opens it again during the match and goes back to the game.
	Set-Tf2 $true
	$tf2 = Start-Process notepad -PassThru
	Start-Sleep -Seconds 25
	Start-Launcher 15
	& $focus 'opened during the match'
	$again = Start-Process notepad -PassThru
	Start-Sleep -Seconds 10
	& $focus 'TF2 over it'
	if ((Invoke-Page $sees) -ne 'false,visible,true') {
		# A click, as a player does, into the launcher and then into the other window.
		$area = (Get-CimInstance Win32_VideoController | Select-Object -First 1)
		$right, $middle = ($area.CurrentHorizontalResolution - 60), [int]($area.CurrentVerticalResolution * 0.42)
		[Front]::Click($right, $middle)
		Start-Sleep -Seconds 3
		& $focus 'after a click into the launcher'
		$again = Start-Process notepad -PassThru
		Start-Sleep -Seconds 5
		& $focus 'TF2 over it again'
	}
	$is = Invoke-Page $sees
	Save-Picture 'behind'
	if ($is -ne 'false,visible,true') { throw "the launcher is not behind TF2: $is" }
	Add-Note "behind TF2, 60 s: $(& $look)"
	Clear-Calls
	Start-Process $Exe
	Start-Sleep -Seconds 4
	Add-Note "back in front, 4 s: $(Get-Calls 'list_servers') reads of the server list, in focus: $(Invoke-Page 'document.hasFocus()')"
	$tf2, $again | Stop-Process -Force -ErrorAction SilentlyContinue
}

Step hidden 'slowest answers' {
	Enter-Account
	$null = Get-Seen 'clear'
	$rows = Invoke-Page "document.querySelectorAll('nav button').length"
	foreach ($row in 0..($rows - 1)) {
		$null = Invoke-Page "document.querySelectorAll('nav button')[$row]?.click()"
		Start-Sleep -Seconds 4
	}
	$seen = (Get-Seen).seen.PSObject.Properties
	$slow = $seen | Sort-Object { $_.Value.ms / $_.Value.requests } -Descending | Select-Object -First 10
	foreach ($one in $slow) {
		$is = $one.Value
		Add-Note "$($one.Name): $([math]::Round($is.ms / $is.requests)) ms, $([math]::Round($is.bytes / $is.requests / 1KB, 1)) KB, asked $($is.requests) times on $rows pages"
	}
}

Step hidden 'requests while hidden' {
	Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Hide {
	[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int how);
	[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
}
'@
	$window = { (Get-Process titan-desktop | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1).MainWindowHandle }
	$ask = {
		param($When)
		Start-Sleep -Seconds 20
		$null = Get-Seen 'clear'
		Start-Sleep -Seconds 120
		$all = @((Get-Seen).seen.PSObject.Properties | ForEach-Object { "$($_.Name) $($_.Value.requests)" })
		Add-Note "$When, 120 s: $($all.Count ? ($all -join ', ') : 'nothing asked')"
	}
	Open-Row 'Home'
	& $ask 'in front on Home'
	if (-not [Hide]::ShowWindowAsync((& $window), 6)) { throw 'no window to minimize' }
	& $ask 'minimized'
	Start-Launcher
	# The close button: to the tray.
	if (-not [Hide]::PostMessage((& $window), 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)) { throw 'no window to close' }
	& $ask 'in the tray'
}

. "$PSScriptRoot/launcher-packs.ps1"
. "$PSScriptRoot/launcher-repair.ps1"
. "$PSScriptRoot/launcher-idle.ps1"
. "$PSScriptRoot/launcher-blocked.ps1"
. "$PSScriptRoot/launcher-account.ps1"

Stop-Launcher
Stop-Process $proxy -Force
Copy-Item "$env:LOCALAPPDATA\tf.titan.desktop\logs" "$Out/logs" -Recurse -ErrorAction SilentlyContinue
$Notes | Set-Content "$Out/notes.txt"
if ($env:GITHUB_STEP_SUMMARY) {
	@("### Titan Launcher $Version, network: $Part", '') + ($Notes | ForEach-Object { "- $_" }) + @('') | Add-Content $env:GITHUB_STEP_SUMMARY
}
$got = (Get-Item $Exe).VersionInfo.ProductVersion
if ($got -ne $Version -and $Part -ne 'idle') { throw "measured $got, not $Version" }
if ($Failed.Count) { throw "not right: $($Failed -join ', ')" }
