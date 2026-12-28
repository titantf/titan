# The parts of launcher-network.ps1 damaged (pack files that are deleted, cut or
# held by another program) and uninstall (of the launcher itself). It runs inside
# that script, with its helpers and those of launcher-packs.ps1.

# Files a pack loses behind the launcher's back (#3287).
Step damaged 'files that are gone or cut' {
	$pack = 'mode-dodgeball'
	$root = "$game\tf\custom\titan-$pack"
	$record = "$root\.titan-pack.json"
	Add-Note "$pack installs: $(Show (Install-Pack $pack)), $(Get-Status $pack)"
	$files = @((Get-Content $record -Raw | ConvertFrom-Json).files.path | Where-Object { $_ -notmatch '\.(cache|db)$' } | ForEach-Object { "$root\$_" })
	$hurt = [ordered]@{
		'three files deleted' = { $files[0..2] | Remove-Item -Force }
		'half of the files deleted' = { $files[0..[int]($files.Count / 2)] | Remove-Item -Force }
		'a file cut' = { [IO.File]::WriteAllText($files[0], 'cut') }
		'the record broken' = { [IO.File]::WriteAllText($record, '{') }
		'the record gone' = { Remove-Item $record -Force }
		'all read-only, two files deleted' = { $files[0..1] | Remove-Item -Force; Get-ChildItem $root -Recurse -File -Force | ForEach-Object { $_.IsReadOnly = $true } }
	}
	foreach ($one in $hurt.Keys) {
		& $hurt[$one]
		Add-Note "${one} ($(Get-Status $pack)): $(Show (Install-Pack $pack)), then $(Show (Test-Pack $pack)), $(Get-Status $pack)"
	}
	$files[0..2] | Remove-Item -Force
	$null = Invoke-Launcher 'update_settings' '{patch:{autoUpdateContent:true}}'
	Stop-Launcher
	Start-Launcher
	Add-Note "three files deleted, auto-update has them back $(Wait-For 180 { Test-Path $files[0] }), $(Show (Test-Pack $pack))"
	Set-Tf2 $false
	$files[0..2] | Remove-Item -Force
	$null = Invoke-Launcher 'launch_tf2'
	Add-Note "three files deleted, then Play: they are there $(Wait-For 60 { Test-Path $files[0] }); $(Get-Log 'before TF2: ')"
	$null = Invoke-Launcher 'update_settings' '{patch:{autoUpdateContent:false}}'
}

# Packs with nothing wrong: TF2 writes sound.cache into them (#4517), or a newer
# version is out (#4518). Repair has nothing to do and Verify finds no fault.
Step damaged 'packs with nothing wrong' {
	$pack = 'mode-dodgeball'
	$root = "$game\tf\custom\titan-$pack"
	$null = Install-Pack $pack
	$cache = "$root\sound\sound.cache"
	New-Item -ItemType Directory -Force (Split-Path $cache) | Out-Null
	[IO.File]::WriteAllText($cache, 'written by TF2')
	$seen = Test-Pack $pack
	$fixed = Invoke-Launcher 'install_content_pack' "{key:'$pack',mode:'repair'}" '({upToDate:a.upToDate,files:a.downloadedFiles,removed:a.removedFiles})'
	$stays = (Test-Path $cache) -and (Get-Content $cache -Raw) -eq 'written by TF2'
	Add-Note "TF2 wrote sound.cache: $(Show $seen), Repair: $(Show $fixed), the file stays: $stays"

	Set-Older $game $pack
	$whole = Test-Pack $pack
	$first = (Get-Content "$root\.titan-pack.json" -Raw | ConvertFrom-Json).files[0].path
	[IO.File]::WriteAllText("$root\$first", 'bad')
	$hurt = Test-Pack $pack
	Add-Note "an older version, whole: $(Show $whole); one file changed: $(Show $hurt)"
	$null = Install-Pack $pack

	$wrong = @(
		if (-not ($seen.answer.ok -and $fixed.answer.upToDate -and $stays)) { 'a file of TF2 counts as damage' }
		if (-not $whole.answer.ok) { 'an older version counts as damaged' }
		if ($hurt.answer.changed -ne 1) { 'a changed file of an older version is not found' }
	)
	if ($wrong) { throw ($wrong -join '; ') }
}

# An antivirus looks at a file while it is downloaded (#3288).
Step damaged 'a held download' {
	$pack = 'mode-ff2'
	$null = Install-Pack $pack
	$root = "$game\tf\custom\titan-$pack"
	$one = (Get-Content "$root\.titan-pack.json" -Raw | ConvertFrom-Json).files | Sort-Object size | Select-Object -Last 1
	$begin = [byte[]]::new([math]::Floor($one.size / 2))
	$from = [IO.File]::OpenRead("$root\$($one.path)")
	$from.ReadExactly($begin, 0, $begin.Length)
	$from.Dispose()
	$null = Invoke-Pack 'uninstall' $pack
	$part = "$game\tf\titan_staging\packs\$pack\$($one.path).part"
	New-Item -ItemType Directory -Force (Split-Path $part) | Out-Null
	[IO.File]::WriteAllBytes($part, $begin)
	$hold = { [IO.File]::Open($part, 'Open', 'Read', 'None') }
	$held = & $hold
	Add-Note "another program holds a half download: $(Show (Install-Pack $pack)), $(Get-Status $pack), kept: $($held.Length) bytes"
	$held.Dispose()
	$held = & $hold
	$log = Join-Path (Resolve-Path $Out) 'held.log'
	$run = Start-Page "window.__TAURI_INTERNALS__.invoke('install_content_pack',{key:'$pack'}).then(a=>'installed',e=>'refused: '+(e.message??e))" $log
	Start-Sleep -Seconds 3
	$held.Dispose()
	if (-not $run.WaitForExit(300000)) { throw 'the install never ended' }
	Add-Note "held for 3 seconds: $((Get-Content $log -Raw).Trim()), $(Show (Test-Pack $pack))"
}

# The uninstaller and the question at its end (#3289), pressed like a player does.
Step uninstall 'the launcher comes off' {
	Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
	$kinds = [Windows.Automation.ControlType]
	$find = {
		param($In, $Kind)
		$In.FindAll('Descendants', [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, $Kind))
	}
	# The windows of the uninstaller: its own and the question.
	$windows = {
		[Windows.Automation.AutomationElement]::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition) |
			Where-Object { $_.Current.ClassName -eq '#32770' -and $_.Current.Name -like 'Titan Launcher*' }
	}
	$press = {
		param([string] $Name, [string] $Picture)
		$end = (Get-Date).AddSeconds(90)
		do {
			Start-Sleep -Milliseconds 500
			foreach ($window in & $windows) {
				$button = & $find $window $kinds::Button | Where-Object { $_.Current.Name.Replace('&', '') -eq $Name -and $_.Current.IsEnabled } | Select-Object -First 1
				if (-not $button) { continue }
				$text = (& $find $window $kinds::Text | ForEach-Object { $_.Current.Name }) -join ' '
				if ($Picture) { Save-Picture $Picture }
				$button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
				return ($text -replace '\s+', ' ')
			}
		} while ((Get-Date) -lt $end)
		Save-Picture 'no-button'
		throw "no button $Name"
	}
	$gone = { -not (Test-Path $Exe) -and -not (Get-Process titan-clean -ErrorAction SilentlyContinue) -and -not (& $windows) }
	$remove = {
		param([string[]] $Arguments)
		Stop-Launcher
		$remover = "$env:LOCALAPPDATA\Titan Launcher\uninstall.exe"
		if ($Arguments) { Start-Process $remover -ArgumentList $Arguments } else { Start-Process $remover }
	}
	$again = {
		$run = Start-Process $Setup -ArgumentList '/S' -PassThru
		$null = $run.Handle
		if (-not $run.WaitForExit(240000) -or $run.ExitCode) { throw 'the setup failed' }
		Start-Launcher
	}
	$own = "$game\tf\custom\my hud\info.vdf"
	New-Item -ItemType Directory -Force (Split-Path $own) | Out-Null
	Set-Content $own 'mine'
	$packs = 'mode-ff2', 'mode-dodgeball'
	$state = { ($packs | ForEach-Object { "$_ $(Get-Status $_)" }) -join ', ' }
	foreach ($one in $packs) { $null = Install-Pack $one }
	$null = Invoke-Launcher 'set_custom_entry_enabled' "{name:'titan-mode-dodgeball',enabled:false}"
	Add-Note "before: $(& $state)"

	& $remove
	$null = & $press 'Uninstall'
	$asked = & $press 'No' 'uninstall-question'
	$null = & $press 'Close'
	Add-Note "it asks: $asked"
	Add-Note "No: the launcher is gone $(Wait-For 60 $gone); in TF2: $(Get-Left $game)"
	& $again
	$settings = Invoke-Launcher 'get_settings' '{}' '({tf2Path:a.tf2Path,autoUpdateContent:a.autoUpdateContent})'
	Add-Note "installed again: $(Show $settings), $(& $state)"

	& $remove '/S'
	$took = Wait-For 90 $gone
	Start-Sleep -Seconds 8
	Add-Note "silent: the launcher is gone $took; in TF2: $(Get-Left $game)"
	& $again

	$held = [IO.File]::Open("$game\tf\custom\titan-mode-ff2\.titan-pack.json", 'Open', 'Read', 'Read')
	& $remove
	$null = & $press 'Uninstall'
	$null = & $press 'Yes'
	$asked = & $press 'Retry' 'uninstall-in-use'
	Add-Note "Yes, while a file is in use: $asked"
	# It tries for 7 seconds, then asks again.
	Start-Sleep -Seconds 15
	$held.Dispose()
	$null = & $press 'Retry'
	$null = & $press 'Close'
	Add-Note "free again, Retry: the launcher is gone $(Wait-For 60 $gone); in TF2: $(Get-Left $game); the player's own HUD: $(Test-Path $own)"
	& $again
	Add-Note "installed again: $(& $state)"

	foreach ($one in $packs) { $null = Install-Pack $one }
	& $remove '/S', '/CLEANTF2'
	$took = Wait-For 90 $gone
	Start-Sleep -Seconds 8
	$stayed = Test-Path "$game\tf\custom\titan-mode-*"
	Add-Note "silent with /CLEANTF2: the launcher is gone $took; in TF2: $(Get-Left $game); the player's own HUD: $(Test-Path $own)"
	& $again

	# Links to folders elsewhere (#3446): the link goes with the pack, what it
	# points at is the player's.
	$far = "$env:RUNNER_TEMP\far folder\mine.txt"
	New-Item -ItemType Directory -Force (Split-Path $far) | Out-Null
	Set-Content $far 'mine'
	$null = Install-Pack 'mode-ff2'
	$pack = "$game\tf\custom\titan-mode-ff2"
	New-Item -ItemType Junction "$pack\linked" -Target (Split-Path $far) | Out-Null
	$wasThere = (Test-Path "$pack\linked\mine.txt") -and (Test-Path "$pack\.titan-pack.json")
	& $remove '/S', '/CLEANTF2'
	$took = Wait-For 90 $gone
	$null = Wait-For 30 { -not (Test-Path $pack) }
	$packGone = -not (Test-Path $pack)
	$kept = Test-Path $far
	Add-Note "a link inside a pack (made: $wasThere): the launcher is gone $took; the pack is gone: $packGone; the files it points at stay: $kept"
	& $again

	$drive = New-Drive 'T' 1200
	$folder = "$env:RUNNER_TEMP\tf2-far"
	$hud = "$drive\custom\my hud\info.vdf"
	New-Item -ItemType Directory -Force "$folder\tf", (Split-Path $hud) | Out-Null
	Set-Content "$folder\tf\gameinfo.txt" "`"GameInfo`"`n{`n`tgame `"Team Fortress 2`"`n}"
	Set-Content $hud 'mine'
	New-Item -ItemType Junction "$folder\tf\custom" -Target "$drive\custom" | Out-Null
	Use-Game $folder
	$null = Install-Pack 'mode-dodgeball'
	$linkedWasThere = Test-Path "$drive\custom\titan-mode-dodgeball\.titan-pack.json"
	& $remove '/S', '/CLEANTF2'
	$took = Wait-For 90 $gone
	$linked = "$drive\custom\titan-mode-dodgeball"
	$null = Wait-For 30 { -not (Test-Path $linked) }
	$linkedGone = -not (Test-Path $linked)
	$linkKept = (Get-Item "$folder\tf\custom" -Force -ErrorAction SilentlyContinue).LinkType -eq 'Junction'
	$hudKept = Test-Path $hud
	Add-Note "tf\custom is a link to another drive (pack there: $linkedWasThere): the launcher is gone $took; the pack is gone: $linkedGone; the link stays: $linkKept; the player's own HUD stays: $hudKept; there: $((Get-ChildItem "$drive\custom" -Force).Name -join ', '); left: $(Get-Left $folder)"
	# The rest of the check reads the version of an installed launcher.
	& $again
	Use-Game $game

	$wrong = @(
		if ($stayed) { 'the packs are still in TF2 after /CLEANTF2' }
		if (-not ($wasThere -and $linkedWasThere)) { 'a pack with a link was not there to begin with' }
		if (-not ($packGone -and $linkedGone)) { 'a pack with a link is still there' }
		if (-not ($kept -and $linkKept -and $hudKept)) { "something of the player's behind a link is gone" }
	)
	if ($wrong) { throw ($wrong -join '; ') }
}
