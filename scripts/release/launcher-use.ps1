# What a published launcher costs the PC it runs on (#1101). Installs it,
# starts it and adds up its process and every WebView2 process under it.
#
# TF2 itself is not here: the launcher only reads Steam's note in the registry
# (steam/running.rs), so the script writes that note and puts another window in
# front, as the game does. The runner has no graphics card, so WebView2 draws on
# the CPU: drawing costs more here than on a player's PC and shows up as CPU.
# Changes this machine: for a throwaway runner only.
#
#   pwsh scripts/release/launcher-use.ps1 -Setup <setup.exe> -Version <x.y.z> -OpenMinutes 60 -Out <folder>
param(
	[Parameter(Mandatory)] [string] $Setup,
	[Parameter(Mandatory)] [string] $Version,
	[int] $OpenMinutes = 60,
	[int] $TrayMinutes = 0,
	[string] $Out = 'out'
)
$ErrorActionPreference = 'Stop'
$Port = 9222
$Pack = 'core'
$Exe = "$env:LOCALAPPDATA\Titan Launcher\titan-desktop.exe"
$SteamKey = 'HKCU:\Software\Valve\Steam'
$Cores = [Environment]::ProcessorCount
$Rows = [System.Collections.Generic.List[object]]::new()
$Notes = [System.Collections.Generic.List[string]]::new()
New-Item -ItemType Directory -Force $Out | Out-Null

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class TitanWindows {
	delegate bool Each(IntPtr window, IntPtr extra);
	[DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr extra);
	[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
	[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
	[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
	[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
	[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
	[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
	[DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

	public static IntPtr Find(uint process, string title) {
		IntPtr found = IntPtr.Zero;
		EnumWindows((window, extra) => {
			uint owner;
			GetWindowThreadProcessId(window, out owner);
			var text = new StringBuilder(256);
			GetWindowText(window, text, 256);
			if (owner == process && text.ToString() == title) { found = window; return false; }
			return true;
		}, IntPtr.Zero);
		return found;
	}
	public static uint InFront() {
		uint owner;
		GetWindowThreadProcessId(GetForegroundWindow(), out owner);
		return owner;
	}
}
'@

function Get-App { Get-Process titan-desktop -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1 }

function Get-Window {
	$app = Get-App
	if ($app) { [TitanWindows]::Find([uint32]$app.Id, 'Titan Launcher') } else { [IntPtr]::Zero }
}

function Get-State {
	$window = Get-Window
	if ($window -eq [IntPtr]::Zero) { return 'no window' }
	if (-not [TitanWindows]::IsWindowVisible($window)) { return 'hidden' }
	if ([TitanWindows]::IsIconic($window)) { return 'minimized' }
	'on screen'
}

function Wait-State([string] $Wanted, [int] $Seconds = 60) {
	$end = (Get-Date).AddSeconds($Seconds)
	while ((Get-State) -ne $Wanted) {
		if ((Get-Date) -gt $end) { throw "the window is '$(Get-State)', not '$Wanted', after $Seconds s" }
		Start-Sleep -Milliseconds 100
	}
}

# The launcher and everything it started.
function Get-Tree {
	$all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, KernelModeTime, UserModeTime, ReadTransferCount, WriteTransferCount
	$ids = [System.Collections.Generic.HashSet[uint32]]::new()
	$app = Get-App
	if (-not $app) { throw 'the launcher is gone' }
	$null = $ids.Add([uint32]$app.Id)
	do {
		$more = $false
		foreach ($process in $all) {
			if ($ids.Contains($process.ParentProcessId) -and $ids.Add($process.ProcessId)) { $more = $true }
		}
	} while ($more)
	$all | Where-Object { $ids.Contains($_.ProcessId) }
}

function Get-Memory($Tree) {
	$ids = @($Tree.ProcessId)
	$list = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Property IDProcess, WorkingSetPrivate | Where-Object { $_.IDProcess -in $ids }
	($list | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB
}

# CPU, disk and memory from now until $Seconds passed or $Until says so.
function Measure-Use([string] $Name, [int] $Seconds = 60, [scriptblock] $Until) {
	$clock = [Diagnostics.Stopwatch]::StartNew()
	$last = @{}
	foreach ($process in Get-Tree) { $last[$process.ProcessId] = $process }
	$cpu = 0.0; $disk = 0.0
	$memory = [System.Collections.Generic.List[double]]::new()
	do {
		Start-Sleep -Seconds 5
		$tree = @(Get-Tree)
		$took = $clock.Elapsed.TotalSeconds
		foreach ($process in $tree) {
			$was = $last[$process.ProcessId]
			$cpu += ($process.KernelModeTime + $process.UserModeTime - $was.KernelModeTime - $was.UserModeTime) / 1e7
			$disk += ($process.ReadTransferCount + $process.WriteTransferCount - $was.ReadTransferCount - $was.WriteTransferCount) / 1MB
			$last[$process.ProcessId] = $process
		}
		$memory.Add((Get-Memory $tree))
		$done = if ($Until) { & $Until } else { $took -ge $Seconds }
	} until ($done -or $took -gt 1800)
	$row = [pscustomobject]@{
		Version = $Version
		State = $Name
		Window = Get-State
		Processes = $tree.Count
		# Of the whole PC, as Task Manager shows it.
		CpuPercent = [math]::Round(100 * $cpu / $took / $Cores, 2)
		CpuSeconds = [math]::Round($cpu, 1)
		MemoryMB = [math]::Round(($memory | Measure-Object -Average).Average, 1)
		MemoryPeakMB = [math]::Round(($memory | Measure-Object -Maximum).Maximum, 1)
		IoMBs = [math]::Round($disk / $took, 2)
		Seconds = [math]::Round($took)
	}
	$Rows.Add($row)
	Write-Host ($row | ConvertTo-Json -Compress)
}

function Save-Picture([string] $Name) {
	$area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
	$picture = [Drawing.Bitmap]::new($area.Width, $area.Height)
	$canvas = [Drawing.Graphics]::FromImage($picture)
	$canvas.CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
	$picture.Save((Join-Path (Resolve-Path $Out) "$Name.png"))
	$canvas.Dispose(); $picture.Dispose()
}

# One line of the report, next to the table: a start, a scroll.
function Add-Note([string] $Text) {
	$Notes.Add($Text)
	Write-Host $Text
}

function Save-Report {
	$Rows | ConvertTo-Json | Set-Content "$Out/use.json"
	$Notes | Set-Content "$Out/notes.txt"
	$table = @('| State | Window | Processes | CPU of the PC | Memory | Peak | Read and write |', '|---|---|---|---|---|---|---|')
	$table += $Rows | ForEach-Object { "| $($_.State) | $($_.Window) | $($_.Processes) | $($_.CpuPercent)% | $($_.MemoryMB) MB | $($_.MemoryPeakMB) MB | $($_.IoMBs) MB/s |" }
	$table | ForEach-Object { Write-Host $_ }
	if ($env:GITHUB_STEP_SUMMARY) {
		$list = $Notes | ForEach-Object { "- $_" }
		@("### Titan Launcher $Version", '') + $table + @('') + $list + @('') | Add-Content $env:GITHUB_STEP_SUMMARY
	}
}

# What was measured before a step failed still counts.
trap { Save-Report; break }

# Opening it a second time shows the one that runs, as a player's click does.
function Open-Launcher {
	$clock = [Diagnostics.Stopwatch]::StartNew()
	Start-Process $Exe
	Wait-State 'on screen'
	[math]::Round($clock.Elapsed.TotalSeconds, 1)
}

# From the click to the window, and to the page being there to use (splash.ts).
function Measure-Start([string] $Name) {
	$log = Join-Path (Resolve-Path $Out) 'start.log'
	$ready = 'new Promise(done=>{const look=()=>document.documentElement?.dataset.appReady===undefined?setTimeout(look,10):done(Math.round(performance.timeOrigin+performance.now()));look()})'
	$watch = Start-Process node -ArgumentList "`"$PSScriptRoot/launcher-page.mjs`"", $Port, "`"$ready`"", 90 -PassThru -NoNewWindow -RedirectStandardOutput $log -RedirectStandardError "$log.err"
	$null = $watch.Handle
	Start-Sleep -Seconds 1
	$began = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
	$window = Open-Launcher
	if (-not $watch.WaitForExit(120000) -or $watch.ExitCode) { throw "$Name, the page: $(Get-Content $log, "$log.err" -Raw)" }
	$page = ([long](Get-Content $log -Raw) - $began) / 1000
	Add-Note "${Name}: window after $window s, page ready after $([math]::Round($page, 1)) s"
}

# Ends the launcher and its WebView2, so the next start is a real one.
function Stop-Launcher {
	$ids = @((Get-Tree).ProcessId)
	Stop-Process -Id (Get-App).Id -Force
	$end = (Get-Date).AddSeconds(30)
	while (Get-Process -Id $ids -ErrorAction SilentlyContinue) {
		if ((Get-Date) -gt $end) { throw 'the launcher did not end' }
		Start-Sleep -Milliseconds 200
	}
	Start-Sleep -Seconds 5
}

function Set-Tf2([bool] $Running) {
	New-Item $SteamKey -Force | Out-Null
	Set-ItemProperty $SteamKey RunningAppID ($Running ? 440 : 0) -Type DWord
}

function Invoke-Page([string] $Expression) {
	$said = node "$PSScriptRoot/launcher-page.mjs" $Port $Expression
	if ($LASTEXITCODE) { throw "the page refused: $Expression" }
	$said
}

# Runs a command of the launcher and measures it until it ends.
function Measure-Command([string] $Name, [string] $Command) {
	$log = Join-Path (Resolve-Path $Out) "$Name.log"
	$run = Start-Process node -ArgumentList "`"$PSScriptRoot/launcher-page.mjs`"", $Port, "`"window.__TAURI_INTERNALS__.invoke('$Command',{key:'$Pack'}).then(()=>'done')`"" -PassThru -NoNewWindow -RedirectStandardOutput $log -RedirectStandardError "$log.err"
	$null = $run.Handle
	Measure-Use $Name -Until { $run.HasExited }
	if (-not $run.HasExited -or $run.ExitCode) { throw "$Name failed: $(Get-Content $log, "$log.err" -Raw)" }
}

Write-Host "Windows $([Environment]::OSVersion.Version), $Cores cores"
$install = Start-Process $Setup -ArgumentList '/S' -PassThru
$null = $install.Handle
if (-not $install.WaitForExit(240000) -or $install.ExitCode) { throw 'the setup failed' }
Set-Tf2 $false
# The runner is an administrator: WebView2 reads the machine's policy key.
$open = "--remote-debugging-port=$Port --remote-allow-origins=*"
$key = 'HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
New-Item -Force $key | Out-Null
Set-ItemProperty $key '*' $open
Set-ItemProperty $key 'titan-desktop.exe' $open
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $open
Measure-Start 'first start'
Start-Sleep -Seconds 60
foreach ($again in 1, 2, 3) {
	Stop-Launcher
	Measure-Start "start $again after that"
	Start-Sleep -Seconds 20
}
Start-Sleep -Seconds 40

foreach ($pass in 1, 2) {
	Measure-Use 'open, in front'
	if ($pass -eq 1) { Save-Picture 'open' }

	# TF2 starts and takes the screen.
	Set-Tf2 $true
	$game = Start-Process notepad -WindowStyle Maximized -PassThru
	Start-Sleep -Seconds 3
	Write-Host "in front: $((Get-Process -Id ([TitanWindows]::InFront())).Name)"
	Start-Sleep -Seconds 27
	if ($pass -eq 1) { Save-Picture 'tf2' }
	Measure-Use 'TF2 running, launcher left open'
	Set-Tf2 $false
	Stop-Process $game -Force
	Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force
	Add-Note "back after TF2: $(Open-Launcher) s"
	Start-Sleep -Seconds 20

	$null = [TitanWindows]::ShowWindow((Get-Window), 6)
	Wait-State 'minimized'
	Start-Sleep -Seconds 20
	Measure-Use 'minimized'
	Add-Note "back from minimized: $(Open-Launcher) s"
	Start-Sleep -Seconds 20

	# The close button: to the tray.
	$null = [TitanWindows]::PostMessage((Get-Window), 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
	Start-Sleep -Seconds 20
	Measure-Use 'in the tray'
	Add-Note "back from the tray: $(Open-Launcher) s"
	Start-Sleep -Seconds 20
	if ($pass -eq 1) { Save-Picture 'back' }
}

$game = Join-Path $env:RUNNER_TEMP 'tf2'
New-Item -ItemType Directory -Force "$game\tf\custom" | Out-Null
Set-Content "$game\tf\gameinfo.txt" "`"GameInfo`"`n{`n`tgame `"Team Fortress 2`"`n}"
$path = $game.Replace('\', '/')
$null = Invoke-Page "window.__TAURI_INTERNALS__.invoke('update_settings',{patch:{tf2Path:'$path',autoUpdateContent:false}}).then(()=>'done')"
Add-Note "list: $(Invoke-Page (Get-Content "$PSScriptRoot/launcher-scroll.js" -Raw))"
Measure-Command 'pack download' 'install_content_pack'
Measure-Command 'pack compare' 'verify_content_pack'
$files = Get-ChildItem "$game\tf" -Recurse -File | Measure-Object Length -Sum
Add-Note "pack on disk: $($files.Count) files, $([math]::Round($files.Sum / 1MB)) MB"

if ($OpenMinutes) {
	Start-Sleep -Seconds 60
	Measure-Use 'long open, start'
	Start-Sleep -Seconds ($OpenMinutes * 60)
	Measure-Use "long open, after $OpenMinutes min"
	$null = [TitanWindows]::PostMessage((Get-Window), 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
	Start-Sleep -Seconds 20
	Measure-Use 'long open, then in the tray'
}

# Hours in the tray, as for a player who never quits the launcher: what grows
# there and how fast the window is back.
if ($TrayMinutes) {
	$held = {
		$all = Get-Process -Id (Get-Tree).ProcessId -ErrorAction SilentlyContinue
		"$(($all | Measure-Object HandleCount -Sum).Sum) handles, $(($all | ForEach-Object { $_.Threads.Count } | Measure-Object -Sum).Sum) threads"
	}
	if ((Get-State) -eq 'on screen') {
		$null = [TitanWindows]::PostMessage((Get-Window), 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
		Start-Sleep -Seconds 60
	}
	Measure-Use 'long in the tray, start'
	Add-Note "in the tray, start: $(& $held)"
	foreach ($part in 1..3) {
		Start-Sleep -Seconds ($TrayMinutes * 20)
		$after = [math]::Round($TrayMinutes * $part / 3)
		Measure-Use "in the tray, after $after min"
		Add-Note "in the tray, after $after min: $(& $held)"
	}
	Add-Note "back after $TrayMinutes min in the tray: $(Open-Launcher) s"
	Start-Sleep -Seconds 20
	Measure-Use 'open again after the tray'
}

# The old release must not have updated itself on the way.
$got = (Get-Item $Exe).VersionInfo.ProductVersion
if ($got -ne $Version) { throw "measured $got, not $Version" }
Save-Report
