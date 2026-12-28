# Updates over Titan Desktop on Windows (#723), with the real installers.
#
# The launcher was called Titan Desktop until 0.2.5. Every case installs a
# release of then, or nothing, puts the new setup or MSI over it the way the updater or a
# player does, and then expects one app: one uninstall entry, one Start menu and
# one desktop shortcut, all called Titan Launcher, in the folder the app was in.
# Then it uninstalls and expects nothing left. Changes this machine: for a
# throwaway runner only.
#
#   pwsh scripts/release/update-test.ps1 -Bundles <folder> -Version <x.y.z>
param(
	[Parameter(Mandatory)] [string] $Bundles,
	[Parameter(Mandatory)] [string] $Version
)
$ErrorActionPreference = 'Stop'

# A release with the old name. These files never change.
$OldFiles = 'https://downloads.titan.tf/launcher/releases/0.2.4'
$OldSetupHash = '8e5716912ca6033faa6245e0ed108a83a6771c456a12cfde451f9d6001811a8a'
$OldMsiHash = '1a8b27a4e282f6b6b6c01fe4289b0fb4f560ce362f9322b5b0d030230cc8fc93'

$UninstallKeys = @(
	'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
	'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
	'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$StartMenus = 'Programs', 'CommonPrograms' | ForEach-Object { [Environment]::GetFolderPath($_) }
$Desktops = 'DesktopDirectory', 'CommonDesktopDirectory' | ForEach-Object { [Environment]::GetFolderPath($_) }
$AppFolders = "$env:LOCALAPPDATA\Titan Desktop", "$env:LOCALAPPDATA\Titan Launcher", "$env:ProgramFiles\Titan Desktop", "$env:ProgramFiles\Titan Launcher", 'C:\Games\Titan'
$Failures = [System.Collections.Generic.List[string]]::new()

# Which processes have a file open, asked the way Tauri's uninstaller and
# installer ask before they go on: the Restart Manager. When it names a process
# they may not close, a silent run stops (exit code 2) and removes nothing.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class TitanFileUsers {
	[StructLayout(LayoutKind.Sequential)]
	struct RM_UNIQUE_PROCESS { public int ProcessId; public uint StartLow; public uint StartHigh; }
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	struct RM_PROCESS_INFO {
		public RM_UNIQUE_PROCESS Process;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string AppName;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string ServiceShortName;
		public int ApplicationType;
		public int AppStatus;
		public int SessionId;
		[MarshalAs(UnmanagedType.Bool)] public bool Restartable;
	}
	[DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
	static extern int RmStartSession(out uint session, int flags, StringBuilder key);
	[DllImport("rstrtmgr.dll")]
	static extern int RmEndSession(uint session);
	[DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
	static extern int RmRegisterResources(uint session, uint files, string[] names, uint apps, IntPtr appList, uint services, string[] serviceNames);
	[DllImport("rstrtmgr.dll")]
	static extern int RmGetList(uint session, out uint needed, ref uint count, [In, Out] RM_PROCESS_INFO[] list, out uint rebootReasons);

	public static string[] Of(string[] files) {
		uint session;
		int error = RmStartSession(out session, 0, new StringBuilder(64));
		if (error != 0) return new[] { "Restart Manager session failed: " + error };
		try {
			error = RmRegisterResources(session, (uint)files.Length, files, 0, IntPtr.Zero, 0, null);
			if (error != 0) return new[] { "Restart Manager register failed: " + error };
			uint needed, reasons, count = 0;
			RM_PROCESS_INFO[] list = null;
			// 234: more data, the list grew between the two calls.
			do {
				list = new RM_PROCESS_INFO[count];
				error = RmGetList(session, out needed, ref count, list, out reasons);
				count = needed;
			} while (error == 234);
			if (error != 0) return new[] { "Restart Manager list failed: " + error };
			var users = new List<string>();
			for (int i = 0; i < count && i < list.Length; i++) {
				users.Add(string.Format("{0} (pid {1}, type {2}{3})", list[i].AppName, list[i].Process.ProcessId,
					list[i].ApplicationType, list[i].ServiceShortName == "" ? "" : ", service " + list[i].ServiceShortName));
			}
			if (reasons != 0) users.Add("reboot reasons 0x" + reasons.ToString("x") + (((reasons & 1) != 0) ? " (permission denied: may not be closed)" : ""));
			return users.ToArray();
		} finally {
			RmEndSession(session);
		}
	}
}
'@

function Show-InUse([string] $When) {
	$files = @($AppFolders | ForEach-Object { "$_\titan-desktop.exe", "$_\uninstall.exe" } | Where-Object { Test-Path $_ })
	if (-not $files) { return }
	$users = [TitanFileUsers]::Of($files)
	if ($users) {
		Write-Host "  in use $When by: $($users -join '; ')"
	}
}

function Show-Processes([string] $When) {
	$found = @(Get-Process | Where-Object { $_.Name -match '^(titan-desktop|uninstall|Un_[A-Z]|Au_|msiexec)$|setup' })
	$list = ($found | ForEach-Object {
		$since = try { $_.StartTime.ToString('HH:mm:ss.fff') } catch { '?' }
		"$($_.Name) (pid $($_.Id), since $since, $($_.Path))"
	}) -join '; '
	Write-Host "  processes $When`: $(if ($list) { $list } else { 'none of titan-desktop, setup, uninstall, msiexec' })"
}

function Get-OldFile([string] $Name, [string] $Hash) {
	$file = Join-Path ([IO.Path]::GetTempPath()) $Name
	if (-not (Test-Path $file)) {
		Invoke-WebRequest "$OldFiles/$Name" -OutFile $file
	}
	if ((Get-FileHash $file).Hash -ne $Hash) {
		throw "$Name is not the released file"
	}
	$file
}

function Invoke-Installer([string] $File, [string[]] $Options) {
	$run = if ($File.EndsWith('.msi')) {
		Start-Process msiexec.exe -ArgumentList (@('/i', "`"$File`"", '/norestart') + $Options) -PassThru
	} else {
		Start-Process $File -ArgumentList $Options -PassThru
	}
	if (-not $run.WaitForExit(240000)) {
		$run.Kill($true)
		throw "$(Split-Path $File -Leaf) $Options did not finish"
	}
	if ($run.ExitCode -notin 0, 3010) {
		throw "$(Split-Path $File -Leaf) $Options exited with $($run.ExitCode)"
	}
}

function Get-Entry {
	@(Get-ItemProperty $UninstallKeys -ErrorAction SilentlyContinue |
		Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Titan*' })
}

function Get-Shortcut([string[]] $Folders) {
	@(Get-ChildItem $Folders -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue |
		Where-Object { $_.Name -like '*Titan*' })
}

function Assert-That([bool] $Holds, [string] $What) {
	if ($Holds) {
		Write-Host "  ok    $What"
	} else {
		Write-Host "::error::$script:Case - $What"
		$Failures.Add("$script:Case - $What")
	}
}

function Assert-OneApp([string] $Folder) {
	$entries = Get-Entry
	$names = ($entries | ForEach-Object { "$($_.DisplayName) $($_.DisplayVersion)" }) -join ', '
	Assert-That ($names -eq "Titan Launcher $Version") "one uninstall entry: $names"

	$exe = Join-Path $Folder 'titan-desktop.exe'
	Assert-That (Test-Path $exe) "the app is in $Folder"
	if (Test-Path $exe) {
		$got = (Get-Item $exe).VersionInfo
		Assert-That ($got.ProductVersion -eq $Version) "the app is $($got.ProductName) $($got.ProductVersion)"
	}
	$shell = New-Object -ComObject WScript.Shell
	foreach ($place in @{ Name = 'Start menu'; Folders = $StartMenus }, @{ Name = 'desktop'; Folders = $Desktops }) {
		$links = Get-Shortcut $place.Folders
		Assert-That (($links.Name -join ', ') -eq 'Titan Launcher.lnk') "one $($place.Name) shortcut: $($links.Name -join ', ')"
		foreach ($link in $links) {
			$target = $shell.CreateShortcut($link.FullName).TargetPath
			# An MSI shortcut is resolved by Windows Installer, to a copy of the icon.
			Assert-That ($target -eq $exe -or $target -like '*\Installer\{*') "$($place.Name) shortcut opens $target"
		}
	}
	$oldKeys = 'HKCU:\Software\titan.tf\Titan Desktop', 'HKCU:\Software\titan\Titan Desktop' | Where-Object { Test-Path $_ }
	Assert-That (-not $oldKeys) 'no registry keys of the old name'
}

function Uninstall-App([switch] $KeepRemembered) {
	foreach ($entry in Get-Entry) {
		$what = "the uninstaller of $($entry.DisplayName) $($entry.DisplayVersion)"
		if ($entry.UninstallString -like 'msiexec*') {
			$done = 0, 3010
			$run = Start-Process msiexec.exe -ArgumentList '/x', $entry.PSChildName, '/quiet', '/norestart' -PassThru
		} else {
			$done = @(0)
			$folder = $entry.InstallLocation.Trim('"')
			Show-InUse "before $what"
			# _?= keeps the uninstaller in place, so waiting for it works.
			$run = Start-Process "$folder\uninstall.exe" -ArgumentList '/S', "_?=$folder" -PassThru
		}
		# Held from the start, so the exit code is there however fast it ends.
		$null = $run.Handle
		if (-not $run.WaitForExit(240000)) { throw "$what did not finish" }
		Assert-That ($run.ExitCode -in $done) "$what exited with $($run.ExitCode)"
		if ($run.ExitCode -notin $done) {
			# A stop at the running-app check takes some 0.1 s, one after the
			# hooks' wait for a reader of the app (#737) over 5 s.
			Write-Host "  $what ran $([int]($run.ExitTime - $run.StartTime).TotalMilliseconds) ms"
			Show-InUse "after $what"
			Show-Processes "after $what"
		}
	}
	Assert-That ((Get-Entry).Count -eq 0) 'uninstalled'
	Assert-That ((Get-Shortcut ($StartMenus + $Desktops)).Count -eq 0) 'no shortcut left'
	$AppFolders | Where-Object { Test-Path $_ } | ForEach-Object {
		$app = Get-ChildItem $_ -Recurse -Filter 'titan-desktop.exe'
		Assert-That (-not $app) "no app left in $_"
		Assert-That (-not (Get-ChildItem $_ -Recurse -Filter '*.lnk')) "no shortcut left in $_"
		$files = @(Get-ChildItem $_ -Recurse -Force -File)
		if ($files) {
			Write-Host "  left: $($files.FullName -join ', ')"
		}
		if ($app) {
			Show-InUse "with the app left in $_"
			Show-Processes "with the app left in $_"
		}
		Remove-Item $_ -Recurse -Force
	}
	# A player's uninstall leaves the folder Tauri remembers in the registry;
	# -KeepRemembered leaves it as the player has it (#734).
	if (-not $KeepRemembered) {
		Remove-Item 'HKCU:\Software\titan.tf', 'HKCU:\Software\titan' -Recurse -Force -ErrorAction SilentlyContinue
	}
}

function Test-Update([string] $Name, [scriptblock] $Steps, [string] $Folder) {
	$script:Case = $Name
	Write-Host "::group::$Name"
	try {
		& $Steps
		Assert-OneApp $Folder
		Uninstall-App
	} catch {
		Write-Host "::error::$Name - $_"
		$Failures.Add("$Name - $_")
		try { Uninstall-App } catch { Write-Host "clean-up: $_" }
	}
	Write-Host '::endgroup::'
}

$setup = (Get-ChildItem $Bundles -Filter '*-setup.exe').FullName
$msi = (Get-ChildItem $Bundles -Filter '*.msi').FullName
$oldSetup = Get-OldFile 'Titan.Desktop_0.2.4_x64-setup.exe' $OldSetupHash
$oldMsi = Get-OldFile 'Titan.Desktop_0.2.4_x64_en-US.msi' $OldMsiHash
$local = $env:LOCALAPPDATA
$programs = $env:ProgramFiles

if (Get-Entry) { throw 'Titan is installed on this machine: run this on a throwaway runner' }
try {
	$defender = Get-MpComputerStatus
	Write-Host "Defender: real-time protection $($defender.RealTimeProtectionEnabled), on-access $($defender.OnAccessProtectionEnabled), mode $($defender.AMRunningMode)"
} catch {
	Write-Host "Defender: no status ($_)"
}
Write-Host "Explorer: $(if (Get-Process explorer -ErrorAction SilentlyContinue) { 'running' } else { 'not running' })"

Test-Update 'New install, setup' { Invoke-Installer $setup '/S' } "$local\Titan Launcher"
Test-Update 'New install, MSI' { Invoke-Installer $msi '/quiet' } "$programs\Titan Launcher"

Test-Update 'Auto-update of the setup' {
	Invoke-Installer $oldSetup '/S'
	Invoke-Installer $setup '/S', '/UPDATE'
} "$local\Titan Desktop"

Test-Update 'Auto-update, twice' {
	Invoke-Installer $oldSetup '/S'
	Invoke-Installer $setup '/S', '/UPDATE'
	Invoke-Installer $setup '/S', '/UPDATE'
} "$local\Titan Desktop"

Test-Update 'Auto-update in a folder the player picked' {
	Invoke-Installer $oldSetup '/S', '/D=C:\Games\Titan'
	Invoke-Installer $setup '/S', '/UPDATE'
} 'C:\Games\Titan'

# Titan Launcher in a folder of its own, uninstalled, then a Titan Desktop
# release again: the uninstaller kept the folder of Titan Launcher, which now
# holds no app. The update stays where the app is, with its shortcuts (#734).
Test-Update 'Auto-update after an uninstall and an old release again' {
	Invoke-Installer $setup '/S', '/D=C:\Games\Titan'
	Uninstall-App -KeepRemembered
	$remembered = (Get-ItemProperty 'HKCU:\Software\titan.tf\Titan Launcher' -ErrorAction SilentlyContinue).'(default)'
	Assert-That ($remembered -eq 'C:\Games\Titan') "the uninstaller kept the folder it installed to: $remembered"
	Invoke-Installer $oldSetup '/S'
	Invoke-Installer $setup '/S', '/UPDATE'
} "$local\Titan Desktop"

Test-Update 'New setup run by hand' {
	Invoke-Installer $oldSetup '/S'
	Invoke-Installer $setup '/P'
} "$local\Titan Desktop"

Test-Update 'New setup run by hand, into another folder' {
	Invoke-Installer $oldSetup '/S'
	Invoke-Installer $setup '/P', '/D=C:\Games\Titan'
} 'C:\Games\Titan'

Test-Update 'Auto-update of the MSI' {
	Invoke-Installer $oldMsi '/quiet'
	Invoke-Installer $msi '/quiet'
} "$programs\Titan Desktop"

Test-Update 'New setup over the old MSI' {
	Invoke-Installer $oldMsi '/quiet'
	Invoke-Installer $setup '/P'
} "$local\Titan Launcher"

# The drive fills up while the new app is written, after the old one moved aside.
# The old app has to be there again and open by itself, and the next update,
# with space, has to work.
$disk = Join-Path ([IO.Path]::GetTempPath()) 'titan-full.vhdx'
function Invoke-DiskPart([string[]] $Lines) {
	$file = New-TemporaryFile
	Set-Content $file $Lines
	$said = diskpart /s $file.FullName
	if ($LASTEXITCODE) { throw "diskpart: $($said -join ' ')" }
}
function Get-AppHash { (Get-FileHash 'T:\Titan\titan-desktop.exe' -ErrorAction SilentlyContinue).Hash }
try {
	Invoke-DiskPart "create vdisk file=`"$disk`" maximum=300 type=expandable", "select vdisk file=`"$disk`"", 'attach vdisk', 'create partition primary', 'format fs=ntfs quick label=TITAN', 'assign letter=T'
	Test-Update 'Auto-update with a full drive, then with space' {
		Invoke-Installer $oldSetup '/S', '/D=T:\Titan'
		$before = Get-AppHash
		Assert-That ([bool] $before) 'the old app is on the small drive'
		$filler = [IO.File]::Create('T:\filler')
		try { $filler.SetLength(([IO.DriveInfo] 'T').AvailableFreeSpace - 1MB) } finally { $filler.Dispose() }

		$run = Start-Process $setup -ArgumentList '/S', '/UPDATE' -PassThru
		$null = $run.Handle
		if (-not $run.WaitForExit(240000)) { $run.Kill($true); throw 'the update on a full drive did not finish' }
		Assert-That ($run.ExitCode -eq 2) "the update on a full drive exited with $($run.ExitCode)"
		Assert-That ((Get-AppHash) -eq $before) 'the old app is back, whole'
		Assert-That (-not (Test-Path 'T:\Titan\titan-desktop.old')) 'nothing is left aside'

		# As the launcher starts it: the installer waits on its message.
		$run = Start-Process $setup -ArgumentList '/S', '/UPDATE', '/R' -PassThru
		$app = $null
		foreach ($try in 1..120) {
			$app = Get-Process titan-desktop -ErrorAction SilentlyContinue
			if ($app -or $run.HasExited) { break }
			Start-Sleep -Milliseconds 500
		}
		Assert-That ([bool] $app) 'the old app opened again'
		Start-Sleep -Seconds 2
		Assert-That (-not $run.HasExited) 'the installer says that it failed'
		$run.Kill($true)
		Get-Process titan-desktop -ErrorAction SilentlyContinue | Stop-Process -Force
		Assert-That ((Get-AppHash) -eq $before) 'the old app is back, whole, a second time'

		Remove-Item 'T:\filler'
		Invoke-Installer $setup '/S', '/UPDATE'
	} 'T:\Titan'
} catch {
	Write-Host "::error::Full drive - $_"
	$Failures.Add("Full drive - $_")
} finally {
	if (Test-Path $disk) {
		try { Invoke-DiskPart "select vdisk file=`"$disk`"", 'detach vdisk' } catch { Write-Host "clean-up: $_" }
		Remove-Item $disk -Force -ErrorAction SilentlyContinue
	}
}

# Windows refuses to make the new app's file, as for an antivirus or Controlled
# folder access: here a folder takes the name as soon as the old app has moved
# aside. The update has to stop and put the old app back, and the next one works.
Test-Update 'Auto-update with the new file refused, then allowed' {
	$folder = "$local\Titan Desktop"
	$exe = "$folder\titan-desktop.exe"
	$aside = "$folder\titan-desktop.old"
	$refused = $false
	foreach ($try in 1..5) {
		Invoke-Installer $oldSetup '/S'
		$before = (Get-FileHash $exe).Hash
		$run = Start-Process $setup -ArgumentList '/S', '/UPDATE' -PassThru
		$null = $run.Handle
		# No sleep: the installer writes the new file moments later.
		while (-not [IO.File]::Exists($aside) -and -not $run.HasExited) { }
		try {
			$null = [IO.Directory]::CreateDirectory($exe)
			$refused = $true
		} catch {
			Write-Host "  try $try`: the new file was there first"
		}
		if ($refused) {
			# The installer tries for 5 seconds to give the old app its name back.
			Start-Sleep -Seconds 2
			[IO.Directory]::Delete($exe)
		}
		if (-not $run.WaitForExit(240000)) { $run.Kill($true); throw 'the refused update did not finish' }
		if ($refused) { break }
		Uninstall-App
	}
	Assert-That $refused 'the new file was refused'
	Assert-That ($run.ExitCode -eq 2) "the refused update exited with $($run.ExitCode)"
	Assert-That ((Test-Path $exe -PathType Leaf) -and (Get-FileHash $exe).Hash -eq $before) 'the old app is back, whole'
	Assert-That (-not (Test-Path $aside)) 'nothing is left aside'
	Invoke-Installer $setup '/S', '/UPDATE'
} "$local\Titan Desktop"

if ($Failures.Count) {
	Write-Host "$($Failures.Count) failed:"
	$Failures | ForEach-Object { Write-Host "  $_" }
	exit 1
}
Write-Host 'Every update ends with one Titan Launcher.'
