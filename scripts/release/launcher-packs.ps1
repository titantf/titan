# The parts of launcher-network.ps1 about content packs: mvm and slender (the
# packs of a mode install, update and come off), disk (a full, FAT-formatted,
# read-only or second drive), playing (a pack update while TF2 runs) and many
# (a lot of packs on a slow PC). It runs inside that script, with its helpers.

# A TF2 folder as far as the launcher looks at one.
function New-Game([string] $Folder) {
	New-Item -ItemType Directory -Force "$Folder\tf\custom" | Out-Null
	Set-Content "$Folder\tf\gameinfo.txt" "`"GameInfo`"`n{`n`tgame `"Team Fortress 2`"`n}"
	$Folder
}

function Use-Game([string] $Folder) {
	$to = $Folder ? "'$($Folder.Replace('\', '/'))'" : 'null'
	$null = Invoke-Launcher 'update_settings' "{patch:{tf2Path:$to}}"
}

function Invoke-Pack([string] $Command, [string] $Pack, [string] $Answer = '0') {
	Invoke-Launcher "${Command}_content_pack" "{key:'$Pack'}" $Answer
}
function Install-Pack([string] $Pack) { Invoke-Pack 'install' $Pack '({mb:Math.round(a.downloadedBytes/1e5)/10,files:a.downloadedFiles,reused:a.reusedFiles,removed:a.removedFiles})' }
function Test-Pack([string] $Pack) { Invoke-Pack 'verify' $Pack '({ok:a.ok,checked:a.checked,missing:a.missing.length,changed:a.corrupted.length,extra:a.extra.length})' }
function Get-Status([string] $Pack) { (Invoke-Launcher 'list_content_packs' '{}' "a.packs.find(one=>one.key==='$Pack')?.status").answer }
function Show($Ran) { "$($Ran.ok ? '' : 'refused: ')$($Ran.answer | ConvertTo-Json -Compress) after $($Ran.seconds) s" }

# What Titan left in the game's folder: files, MB and the first few names.
function Get-Left([string] $Folder) {
	$left = @(Get-ChildItem "$Folder\tf" -Recurse -File -Force | Where-Object { $_.FullName -match 'titan' })
	$size = ($left | Measure-Object Length -Sum).Sum / 1MB
	"$($left.Count) files, $([math]::Round($size)) MB $(($left | Select-Object -First 3).FullName -join ', ')".Trim()
}

# Turns an installed pack into an older version of itself: three files are
# different, one is not there yet and one is gone from the new version. With
# -All no file is known, so the update downloads the whole pack.
function Set-Older([string] $Folder, [string] $Pack, [switch] $All) {
	$root = "$Folder\tf\custom\titan-$Pack"
	$file = "$root\.titan-pack.json"
	$state = Get-Content $file -Raw | ConvertFrom-Json
	$state.version = '2020.1.1'
	$state.treeHash = '0' * 64
	if ($All) {
		foreach ($one in $state.files) { $one.sha256 = '1' * 64 }
	} else {
		foreach ($one in $state.files[0..2]) {
			Remove-Item -LiteralPath "$root\$($one.path)" -Force
			[IO.File]::WriteAllText("$root\$($one.path)", 'old')
			$one.size = 3
			$one.sha256 = (Get-FileHash -LiteralPath "$root\$($one.path)").Hash.ToLower()
		}
		Remove-Item -LiteralPath "$root\$($state.files[3].path)" -Force
		[IO.File]::WriteAllText("$root\old-check.txt", 'old')
		$state.files[3].path = 'old-check.txt'
		$state.files[3].size = 3
		$state.files[3].sha256 = $state.files[0].sha256
	}
	[IO.File]::WriteAllText($file, ($state | ConvertTo-Json -Depth 5 -Compress))
}

# A drive of its own, in a file.
function New-Drive([string] $Letter, [int] $Size, [string] $Format = 'ntfs') {
	$disk = "$env:RUNNER_TEMP\drive-$Letter.vhdx"
	"create vdisk file=`"$disk`" maximum=$Size type=expandable", "select vdisk file=`"$disk`"", 'attach vdisk', 'create partition primary', "format fs=$Format quick label=check", "assign letter=$Letter" | Set-Content "$env:RUNNER_TEMP\drive.txt"
	$said = diskpart /s "$env:RUNNER_TEMP\drive.txt"
	if ($LASTEXITCODE) { throw "no drive $Letter, $($said -join ' ')" }
	"${Letter}:"
}

function Get-Free([string] $Drive) { [IO.DriveInfo]::new($Drive).AvailableFreeSpace }

# Takes the free space of a drive, except $Leave bytes.
function Set-Full([string] $Drive, [long] $Leave = 0) {
	$size = (Get-Free $Drive) - $Leave
	if ($size -gt 0) { $null = fsutil file createnew "$Drive\full.bin" $size }
}

function Get-Log([string] $Like, [int] $Last = 1) {
	$lines = Get-ChildItem "$env:LOCALAPPDATA\tf.titan.desktop\logs" -Filter *.log | Get-Content | Select-String $Like | Select-Object -Last $Last
	$lines.Line -replace '^\S*\]\[?', ''
}

function Wait-For([int] $Seconds, [scriptblock] $Until) {
	$clock = [Diagnostics.Stopwatch]::StartNew()
	while (-not (& $Until)) {
		if ($clock.Elapsed.TotalSeconds -gt $Seconds) { return "not after $Seconds s" }
		Start-Sleep -Milliseconds 500
	}
	"after $([math]::Round($clock.Elapsed.TotalSeconds)) s"
}

# The packs of a mode, on the drive with the most room.
function Test-Mode([string[]] $Packs) {
	$drive = [IO.DriveInfo]::GetDrives() | Where-Object IsReady | Sort-Object AvailableFreeSpace | Select-Object -Last 1
	$folder = New-Game "$($drive.Name)tf2-packs"
	Use-Game $folder
	New-Item -ItemType Directory "$folder\tf\custom\my own things" | Out-Null
	Set-Content "$folder\tf\custom\my own things\readme.txt" 'mine'
	foreach ($one in $Packs) {
		Add-Note "$one installs: $(Show (Install-Pack $one))"
	}
	foreach ($one in $Packs) {
		Add-Note "$one checks: $(Show (Test-Pack $one)), $(Get-Status $one)"
	}
	foreach ($one in $Packs) {
		Set-Older $folder $one
		$was = Get-Status $one
		Add-Note "$one from an older version ($was): $(Show (Install-Pack $one)), then $(Show (Test-Pack $one)), $(Get-Status $one)"
	}
	$off = $Packs[0]
	$rest = @($Packs | Select-Object -Skip 1)
	Add-Note "$off comes off: $(Show (Invoke-Pack 'uninstall' $off)), $(Get-Status $off)"
	foreach ($one in $rest) { Add-Note "$one without it: $(Show (Test-Pack $one))" }
	$null = Invoke-Launcher 'set_custom_entry_enabled' "{name:'titan-$($rest[0])',enabled:false}"
	Add-Note "$($rest[0]) turned off: $(Get-Status $rest[0])"
	foreach ($one in $rest) { Add-Note "$one comes off: $(Show (Invoke-Pack 'uninstall' $one))" }
	Add-Note "left of Titan: $(Get-Left $folder); the player's own folder: $(Test-Path "$folder\tf\custom\my own things\readme.txt")"
}

Step mvm 'packs of MvM' { Test-Mode 'mode-mvm', 'maps-ma', 'maps-mvm' }
Step slender 'packs of Slender Fortress' { Test-Mode 'mode-sf2', 'maps-slender' }

Step disk 'too small a drive' {
	$drive = New-Drive 'R' 170
	$folder = New-Game "$drive\tf2"
	Use-Game $folder
	Add-Note "a drive with $([math]::Round((Get-Free $drive) / 1MB)) MB free: $(Show (Install-Pack 'mode-ff2')); left: $(Get-Left $folder)"
}

Step disk 'a drive that fills up' {
	$drive = New-Drive 'S' 900
	$folder = New-Game "$drive\tf2"
	Use-Game $folder
	$log = Join-Path (Resolve-Path $Out) 'full.log'
	$run = Start-Page "window.__TAURI_INTERNALS__.invoke('install_content_pack',{key:'mode-dodgeball'}).then(a=>'installed',e=>'refused: '+(e.message??e))" $log
	$staged = "$folder\tf\titan_staging\packs\mode-dodgeball"
	$size = { (Get-ChildItem $staged -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum }
	# The whole pack takes about 3 seconds, so the drive fills up at the first file.
	while (-not (& $size) -and -not $run.HasExited) { Start-Sleep -Milliseconds 10 }
	Set-Full $drive 20MB
	$clock = [Diagnostics.Stopwatch]::StartNew()
	if (-not $run.WaitForExit(300000)) { throw 'the install never ended' }
	Add-Note "the drive fills up during an install: $((Get-Content $log -Raw).Trim()) after $([math]::Round($clock.Elapsed.TotalSeconds)) s, $(Get-Status 'mode-dodgeball'); left: $(Get-Left $folder)"
	Stop-Launcher
	Start-Launcher 30
	Add-Note "after a new start: left $(Get-Left $folder)"
	Remove-Item "$drive\full.bin"
	Add-Note "with room again: $(Show (Install-Pack 'mode-dodgeball')), then $(Show (Test-Pack 'mode-dodgeball'))"
	Set-Older $folder 'mode-dodgeball'
	Set-Full $drive 5MB
	Add-Note "an update on a full drive: $(Show (Install-Pack 'mode-dodgeball')), the old version is there: $(Test-Path "$folder\tf\custom\titan-mode-dodgeball\old-check.txt")"
	Add-Note "it comes off a full drive: $(Show (Invoke-Pack 'uninstall' 'mode-dodgeball')); left: $(Get-Left $folder)"
}

Step disk 'a drive without hard links' {
	$drive = New-Drive 'V' 1200 'exfat'
	$folder = New-Game "$drive\tf2"
	Use-Game $folder
	Add-Note "exFAT, install: $(Show (Install-Pack 'mode-dodgeball'))"
	Set-Older $folder 'mode-dodgeball'
	Add-Note "exFAT, update: $(Show (Install-Pack 'mode-dodgeball')), then $(Show (Test-Pack 'mode-dodgeball'))"
	Add-Note "exFAT, off: $(Show (Invoke-Pack 'uninstall' 'mode-dodgeball')); left: $(Get-Left $folder)"
}

Step disk 'no rights' {
	$folder = New-Game "$env:RUNNER_TEMP\tf2-rights"
	Use-Game $folder
	$deny = { param($at) $null = icacls $at /deny '*S-1-1-0:(OI)(CI)(WD,AD,DC,DE)'; if ($LASTEXITCODE) { throw 'icacls failed' } }
	$allow = { param($at) $null = icacls $at /remove:d '*S-1-1-0' /T }
	& $deny "$folder\tf"
	Add-Note "no rights to the folder tf: $(Show (Install-Pack 'mode-ff2'))"
	& $allow "$folder\tf"
	& $deny "$folder\tf\custom"
	Add-Note "no rights to tf\custom: $(Show (Install-Pack 'mode-ff2')); left: $(Get-Left $folder)"
	& $allow "$folder\tf\custom"
	Add-Note "with rights again: $(Show (Install-Pack 'mode-ff2'))"
	& $deny "$folder\tf\custom"
	Add-Note "no rights, off: $(Show (Invoke-Pack 'uninstall' 'mode-ff2')), then $(Show (Test-Pack 'mode-ff2'))"
	& $allow "$folder\tf\custom"
	$null = Install-Pack 'mode-ff2'
	Set-Older $folder 'mode-ff2'
	Get-ChildItem "$folder\tf\custom" -Recurse -File | ForEach-Object { $_.IsReadOnly = $true }
	Add-Note "files marked read-only, update: $(Show (Install-Pack 'mode-ff2')), then $(Show (Test-Pack 'mode-ff2'))"
	Get-ChildItem "$folder\tf\custom" -Recurse -File | ForEach-Object { $_.IsReadOnly = $true }
	Add-Note "files marked read-only, off: $(Show (Invoke-Pack 'uninstall' 'mode-ff2')); left: $(Get-Left $folder)"
}

Step disk 'a second library' {
	$drive = New-Drive 'W' 600
	$steam = "$env:RUNNER_TEMP\steam"
	$folder = New-Game "$drive\SteamLibrary\steamapps\common\Team Fortress 2"
	# What stays of a TF2 that was moved away from Steam's own folder.
	$null = New-Game "$steam\steamapps\common\Team Fortress 2"
	$own, $second = $steam.Replace('\', '\\'), "$drive\\SteamLibrary"
	Set-Content "$steam\steamapps\libraryfolders.vdf" "`"libraryfolders`"`n{`n`"0`"`n{`n`"path`" `"$own`"`n`"apps`"`n{`n`"228980`" `"1`"`n}`n}`n`"1`"`n{`n`"path`" `"$second`"`n`"apps`"`n{`n`"440`" `"1`"`n}`n}`n}"
	Set-Content "$drive\SteamLibrary\steamapps\appmanifest_440.acf" "`"AppState`"`n{`n`"appid`" `"440`"`n`"installdir`" `"Team Fortress 2`"`n}"
	Set-Tf2 $false
	Set-ItemProperty 'HKCU:\Software\Valve\Steam' SteamPath $steam.Replace('\', '/')
	Use-Game ''
	$found = "{path:a.install?.gameDir??null,error:a.error,libraries:a.libraries.length}"
	Add-Note "TF2 in a second library: $(Show (Invoke-Launcher 'detect_game' '{}' "($found)"))"
	Add-Note "installs there: $(Show (Install-Pack 'mode-ff2')), $(Get-Left $folder)"
	Use-Game "$drive\SteamLibrary\steamapps\common\Team Fortress 2"
	"select vdisk file=`"$env:RUNNER_TEMP\drive-W.vhdx`"", 'detach vdisk' | Set-Content "$env:RUNNER_TEMP\drive.txt"
	$null = diskpart /s "$env:RUNNER_TEMP\drive.txt"
	Add-Note "chosen by hand and gone: $(Show (Install-Pack 'mode-ff2'))"
	Use-Game ''
	Add-Note "that drive is gone: $(Show (Invoke-Launcher 'detect_game' '{}' "($found)"))"
}

# Players with a small game drive make tf\custom a link to a bigger one.
Step disk 'tf\custom on another drive' {
	$drive = New-Drive 'T' 1200
	$folder = "$env:RUNNER_TEMP\tf2-linked"
	New-Item -ItemType Directory -Force "$folder\tf", "$drive\custom" | Out-Null
	Set-Content "$folder\tf\gameinfo.txt" "`"GameInfo`"`n{`n`tgame `"Team Fortress 2`"`n}"
	New-Item -ItemType Junction "$folder\tf\custom" -Target "$drive\custom" | Out-Null
	Use-Game $folder
	$there = { "there: $((Get-ChildItem "$drive\custom" -Force).Name -join ', ')" }
	Add-Note "linked, install: $(Show (Install-Pack 'mode-dodgeball')), then $(Show (Test-Pack 'mode-dodgeball')); $(& $there)"
	Set-Older $folder 'mode-dodgeball'
	Add-Note "linked, update: $(Show (Install-Pack 'mode-dodgeball')), then $(Show (Test-Pack 'mode-dodgeball')); $(& $there)"
	foreach ($on in 'false', 'true') {
		$ran = Invoke-Launcher 'set_custom_entry_enabled' "{name:'titan-mode-dodgeball',enabled:$on}"
		Add-Note "linked, turned on ${on}: $(Show $ran), $(Get-Status 'mode-dodgeball'); $(& $there)"
	}
	Set-Full $drive 60MB
	Set-Older $folder 'mode-dodgeball'
	Add-Note "linked, update without room there: $(Show (Install-Pack 'mode-dodgeball')), the old version is there: $(Test-Path "$folder\tf\custom\titan-mode-dodgeball\old-check.txt")"
	Add-Note "linked, off: $(Show (Invoke-Pack 'uninstall' 'mode-dodgeball')); $(& $there); left: $(Get-Left $folder)"
}

Step playing 'update while TF2 runs' {
	Set-Tf2 $false
	$custom = "$game\tf\custom"
	Add-Note "Freak Fortress installs: $(Show (Install-Pack 'mode-ff2'))"
	Set-Older $game 'mode-ff2'
	$null = Invoke-Launcher 'update_settings' '{patch:{autoUpdateContent:true}}'
	Set-Tf2 $true
	# TF2 takes the screen; the player opens the launcher again.
	Start-Sleep -Seconds 25
	Start-Launcher 15
	Open-Row 'Downloads'
	$null = Invoke-Page "[...document.querySelectorAll('main *')].find(one=>!one.children.length&&one.textContent.trim()==='Freak Fortress')?.scrollIntoView({block:'center'})"
	Start-Sleep -Seconds 3
	Save-Picture 'playing'
	Add-Note "TF2 runs, update by hand: $(Show (Install-Pack 'mode-ff2')), the old version is there: $(Test-Path "$custom\titan-mode-ff2\old-check.txt"), $(Get-Status 'mode-ff2')"
	Add-Note "TF2 runs, a new pack: $(Show (Install-Pack 'mode-dodgeball')), then $(Show (Test-Pack 'mode-dodgeball'))"
	Add-Note "TF2 runs, off: $(Show (Invoke-Pack 'uninstall' 'mode-dodgeball'))"
	$null = Install-Pack 'mode-dodgeball'
	Set-Tf2 $false
	$took = Wait-For 120 { -not (Test-Path "$custom\titan-mode-ff2\old-check.txt") }
	Start-Sleep -Seconds 5
	Add-Note "TF2 closed, the update is in $took, $(Get-Status 'mode-ff2'), $(Show (Test-Pack 'mode-ff2')); $(Get-Log 'content mode-ff2: .*reused')"
}

Step playing 'TF2 starts during an update' {
	$null = Invoke-Launcher 'update_settings' '{patch:{autoUpdateContent:false}}'
	Set-Older $game 'mode-dodgeball' -All
	$null = Invoke-Launcher 'update_settings' '{patch:{autoUpdateContent:true}}'
	$null = Invoke-Launcher 'enqueue_installs' "{keys:['mode-dodgeball']}"
	Start-Sleep -Milliseconds 700
	Set-Tf2 $true
	$file = "$game\tf\custom\titan-mode-dodgeball\.titan-pack.json"
	$isOld = { (Get-Content $file -Raw) -match '"version":\s*"2020' }
	Start-Sleep -Seconds 60
	Add-Note "TF2 starts during an update: the old version stays: $(& $isOld); $(Get-Log 'content mode-dodgeball: ')"
	Set-Tf2 $false
	$took = Wait-For 180 { -not (& $isOld) }
	Start-Sleep -Seconds 5
	Add-Note "TF2 closed, that update is in $took; $(Get-Log 'content mode-dodgeball: ')"
	Start-Launcher
	Add-Note "it checks: $(Show (Test-Pack 'mode-dodgeball'))"
	$null = Invoke-Launcher 'update_settings' '{patch:{autoUpdateContent:false}}'
}

Step playing 'a file in use' {
	$root = "$game\tf\custom\titan-mode-ff2"
	Set-Older $game 'mode-ff2'
	$held = [IO.File]::Open((Get-ChildItem $root -Recurse -File | Select-Object -Last 1).FullName, 'Open', 'Read', 'Read')
	Add-Note "another program holds a file, update: $(Show (Install-Pack 'mode-ff2')), the old version is there: $(Test-Path "$root\old-check.txt")"
	Add-Note "another program holds a file, off: $(Show (Invoke-Pack 'uninstall' 'mode-ff2')), $(Get-Status 'mode-ff2'), $(@(Get-ChildItem $root -Recurse -File -ErrorAction SilentlyContinue).Count) files are there"
	$held.Dispose()
	Add-Note "free again: $(Show (Install-Pack 'mode-ff2')), then $(Show (Test-Pack 'mode-ff2'))"
}

Step playing 'an update cut in half' {
	Stop-Launcher
	$aside = "$game\tf\titan_staging\packs"
	New-Item -ItemType Directory -Force $aside | Out-Null
	Move-Item "$game\tf\custom\titan-mode-ff2" "$aside\mode-ff2.old"
	Start-Launcher
	Add-Note "stopped between two renames, back in place $(Wait-For 60 { Test-Path "$game\tf\custom\titan-mode-ff2" }): $(Show (Test-Pack 'mode-ff2'))"
}

Step many 'many packs on a slow PC' {
	$packs = 'core', 'maps-titan', 'mode-ff2', 'mode-dodgeball', 'mode-mvm', 'maps-ma', 'maps-ctf', 'mode-sf2'
	$drive = [IO.DriveInfo]::GetDrives() | Where-Object IsReady | Sort-Object AvailableFreeSpace | Select-Object -Last 1
	$folder = New-Game "$($drive.Name)tf2-packs"
	# One core for the launcher and its WebView2: a started process gets the
	# cores of the one that starts it.
	$me = Get-Process -Id $PID
	$cores = $me.ProcessorAffinity
	function Start-Slow {
		Stop-Launcher
		$me.ProcessorAffinity = 1
		$clock = [Diagnostics.Stopwatch]::StartNew()
		Start-Process $Exe
		$me.ProcessorAffinity = $cores
		$null = Invoke-Page 'new Promise(done=>{const look=()=>document.documentElement?.dataset.appReady===undefined?setTimeout(look,50):done(1);look()})' 180
		[math]::Round($clock.Elapsed.TotalSeconds, 1)
	}
	function Get-Tree {
		$all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, KernelModeTime, UserModeTime
		$ids = [System.Collections.Generic.HashSet[uint32]]::new()
		foreach ($one in $all) { if ($one.Name -eq 'titan-desktop.exe') { $null = $ids.Add($one.ProcessId) } }
		do {
			$more = $false
			foreach ($one in $all) { if ($ids.Contains($one.ParentProcessId) -and $ids.Add($one.ProcessId)) { $more = $true } }
		} while ($more)
		$all | Where-Object { $ids.Contains($_.ProcessId) }
	}
	# What the launcher is doing while nothing comes in (#3472): copies of the
	# process, read once the install is done, as reading takes a while. Only
	# the text is kept.
	$debugger = Get-Item "${env:ProgramFiles(x86)}\Windows Kits\10\Debuggers\x64\cdb.exe" -ErrorAction SilentlyContinue
	$copies = [System.Collections.Generic.List[string]]::new()
	function Save-Stuck([uint32] $Id) {
		if (-not $debugger -or $copies.Count -ge 6) { return }
		$links = Get-NetTCPConnection -OwningProcess $Id -ErrorAction SilentlyContinue | Where-Object RemotePort -eq 443 | Group-Object State | ForEach-Object { "$($_.Count) $($_.Name)" }
		foreach ($turn in 1, 2) {
			$copy = "$env:RUNNER_TEMP\stuck-$($copies.Count + 1).dmp"
			$null = & $debugger -pv -p $Id -c ".dump /mFht $copy; qd" 2>&1
			$copies.Add($copy)
			Start-Sleep -Milliseconds 700
		}
		Add-Note "nothing came in at $((Get-Date).ToUniversalTime().ToString('HH:mm:ss')); connections: $($links -join ', ')"
	}
	function Read-Stuck {
		if (-not $debugger) { Add-Note 'no debugger on this machine'; return }
		foreach ($copy in $copies) {
			if (-not (Test-Path $copy)) { Add-Note "no copy: $copy"; continue }
			& $debugger -z $copy -y "srv*$env:RUNNER_TEMP\symbols*https://msdl.microsoft.com/download/symbols" -c '!runaway 3; ~*kc 40; lm m titan*; q' 2>&1 | Set-Content "$Out/$([IO.Path]::GetFileNameWithoutExtension($copy)).txt"
			Remove-Item $copy
		}
		$copies.Clear()
	}
	# The queue until it is empty: time, processor, memory, and how long the
	# page and a small command keep the player waiting meanwhile. Each look
	# also goes to a table: what the launcher and its page used since the last
	# one, its busiest thread, and what came in, to see what a slow stretch is
	# busy with (#3472).
	function Measure-Queue([string] $Name) {
		$clock = [Diagnostics.Stopwatch]::StartNew()
		$cpu = { (Get-Tree | ForEach-Object { $_.KernelModeTime + $_.UserModeTime } | Measure-Object -Sum).Sum / 1e7 }
		$from = & $cpu
		$own = [System.Collections.Generic.List[double]]::new(); $all = [System.Collections.Generic.List[double]]::new()
		$wait = [System.Collections.Generic.List[double]]::new(); $worked = [System.Collections.Generic.List[double]]::new()
		$before = @{}
		$came = { ([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | ForEach-Object { $_.GetIPStatistics().BytesReceived } | Measure-Object -Sum).Sum / 1MB }
		$had = & $came
		$looks = [System.Collections.Generic.List[object]]::new()
		$null = Invoke-Launcher 'enqueue_installs' "{keys:[$(($packs | ForEach-Object { "'$_'" }) -join ',')]}"
		do {
			Start-Sleep -Seconds 3
			$tree = @(Get-Tree)
			$use = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Property IDProcess, WorkingSetPrivate | Where-Object { $_.IDProcess -in $tree.ProcessId }
			$all.Add(($use | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB)
			$app = ($tree | Where-Object Name -eq 'titan-desktop.exe').ProcessId
			$row = [ordered]@{ at = (Get-Date).ToUniversalTime().ToString('HH:mm:ss'); launcher = 0.0; kernel = 0.0; page = 0.0; thread = 0.0; threads = 0; mb = 0.0; wait = 0 }
			$used = {
				param([string] $Id, [double] $Now)
				$since = $before.ContainsKey($Id) ? $Now - $before[$Id] : 0
				$before[$Id] = $Now
				$since
			}
			foreach ($one in $tree) {
				$kernel = & $used "$($one.ProcessId) kernel" ($one.KernelModeTime / 1e7)
				$both = $kernel + (& $used "$($one.ProcessId) user" ($one.UserModeTime / 1e7))
				if ($one.ProcessId -in $app) { $row.launcher += $both; $row.kernel += $kernel } else { $row.page += $both }
			}
			$threads = @($app | ForEach-Object { (Get-Process -Id $_ -ErrorAction SilentlyContinue).Threads })
			$row.threads = $threads.Count
			$row.thread = ($threads | ForEach-Object { & $used "thread $($_.Id)" $_.TotalProcessorTime.TotalSeconds } | Measure-Object -Maximum).Maximum
			$now = & $came
			$row.mb = $now - $had
			$had = $now
			if ($row.mb -lt 1 -and $row.launcher -gt 3) { Save-Stuck @($app)[0] }
			$own.Add(($use | Where-Object { $_.IDProcess -in $app } | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB)
			$look = Invoke-Page "(async()=>{$Busy const t=performance.now();await window.__TAURI_INTERNALS__.invoke('tf2_running');const wait=performance.now()-t;const work=await busy(1000);const q=await window.__TAURI_INTERNALS__.invoke('install_queue');return {wait,work,left:q.queued.length+(q.running?1:0)}})()"
			$wait.Add($look.wait); $worked.Add($look.work)
			$row.wait = $look.wait
			foreach ($key in @($row.Keys)) { if ($row[$key] -is [double]) { $row[$key] = [math]::Round($row[$key], 2) } }
			$looks.Add([pscustomobject] $row)
		} while ($look.left -and $clock.Elapsed.TotalSeconds -lt 3000)
		$took, $spent = $clock.Elapsed.TotalSeconds, ((& $cpu) - $from)
		Read-Stuck
		$looks | Export-Csv "$Out/looks-$($Name -replace '\W+', '-').csv"
		$mid = { param($list) $sorted = @($list | Sort-Object); [math]::Round($sorted[[int][math]::Floor($sorted.Count / 2)]) }
		$top = { param($list) [math]::Round(($list | Measure-Object -Maximum).Maximum) }
		Add-Note "${Name}: $([math]::Round($took)) s, $([math]::Round($spent)) s of processor time; memory at most $(& $top $own) MB for the launcher, $(& $top $all) MB with its page; the page was busy $(& $mid $worked) ms of each second (at most $(& $top $worked)), a small command took $(& $mid $wait) ms (at most $(& $top $wait)); left to install: $($look.left)"
	}
	Use-Game $folder
	Add-Note "one core, start without packs: $(Start-Slow) s"
	Measure-Queue "$($packs.Count) packs, first install"
	Save-Picture 'many'
	Add-Note "one core, start with these packs: $(Start-Slow) s"
	foreach ($command in 'list_content_packs', 'list_custom_entries') {
		Add-Note "${command}: $((Invoke-Launcher $command).seconds) s"
	}
	foreach ($one in $packs) { Set-Older $folder $one }
	Measure-Queue "$($packs.Count) packs, small update"
	Add-Note "status after it: $(($packs | ForEach-Object { Get-Status $_ }) -join ', ')"
	Add-Note "Titan Core checks: $(Show (Test-Pack 'core'))"
	$clock = [Diagnostics.Stopwatch]::StartNew()
	$went = $packs | ForEach-Object { (Invoke-Pack 'uninstall' $_).ok }
	Add-Note "all come off: $(@($went -eq $true).Count) of $($packs.Count) in $([math]::Round($clock.Elapsed.TotalSeconds)) s; left: $(Get-Left $folder)"
}

Step update 'a launcher update that waits' {
	# Needs a release with a newer one after it.
	$kept = "$env:LOCALAPPDATA\tf.titan.desktop\updates"
	$phase = { (Invoke-Launcher 'update_status' '{}' '({phase:a.phase,version:a.version??null})').answer }
	$ready = { $script:is = & $phase; $is.phase -in 'ready', 'upToDate', 'error' }
	$look = { (Get-ChildItem $kept -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name), $([math]::Round($_.Length / 1MB, 1)) MB, written $($_.LastWriteTimeUtc.ToString('HH:mm:ss'))" }) -join '; ' }
	foreach ($start in 'first start', 'closed and started again') {
		Stop-Launcher
		Start-Launcher
		$took = Wait-For 180 $ready
		Add-Note "${start}: $($is | ConvertTo-Json -Compress) $took; kept: $(& $look); log: $(Get-Log 'update .*download')"
	}
}

# A pack of thousands of pictures, which goes to Pictures and not into TF2: how
# long the first install takes (#4516).
Step pictures 'We Are Titan' {
	$pack = 'weare-titan'
	$ran = Install-Pack $pack
	Add-Note "We Are Titan, first install: $(Show $ran), $(Get-Status $pack)"
	if (-not $ran.ok) { throw 'it did not install' }
	Add-Note "We Are Titan checks: $(Show (Test-Pack $pack))"
}
