# The part "idle" of launcher-network.ps1: the launcher updates itself while
# Idle mode has slowed TF2 down (#3530). A stand-in with TF2's file name and
# window takes the game's place. Needs a release with a newer one after it.
Step idle 'an update while Idle mode is on' {
	$folder = "$env:RUNNER_TEMP\idle"
	New-Item -ItemType Directory -Force $folder | Out-Null
	Set-Content "$folder\game.cs" @'
using System;
using System.Runtime.InteropServices;
static class Game {
	delegate IntPtr Proc(IntPtr window, uint message, IntPtr a, IntPtr b);
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	struct Class { public uint style; public Proc proc; public int extra, more; public IntPtr instance, icon, cursor, brush; public string menu, name; }
	[StructLayout(LayoutKind.Sequential)]
	struct Message { public IntPtr window; public uint message; public IntPtr a, b; public uint time; public int x, y; public uint more; }
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClassW(ref Class it);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowExW(uint ex, string name, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr DefWindowProcW(IntPtr window, uint message, IntPtr a, IntPtr b);
	[DllImport("user32.dll")] static extern int GetMessageW(out Message it, IntPtr window, uint from, uint to);
	[DllImport("user32.dll")] static extern IntPtr DispatchMessageW(ref Message it);
	static readonly Proc Answer = DefWindowProcW;
	static void Main() {
		var it = new Class { proc = Answer, name = "Valve001" };
		RegisterClassW(ref it);
		CreateWindowExW(0, "Valve001", "Team Fortress 2 - Direct3D 9 - 64 Bit", 0x10CF0000, 50, 50, 640, 480, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
		Message next;
		while (GetMessageW(out next, IntPtr.Zero, 0, 0) > 0) DispatchMessageW(ref next);
	}
}
'@
	& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$folder\tf_win64.exe" "$folder\game.cs"
	if ($LASTEXITCODE) { throw 'no stand-in for TF2' }
	Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Speed {
	[StructLayout(LayoutKind.Sequential)] public struct State { public uint Version, Control, On; }
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessInformation(IntPtr process, int what, ref State state, int size);
	public static bool Saves(IntPtr process) {
		var state = new State { Version = 1 };
		if (!GetProcessInformation(process, 4, ref state, 12)) throw new System.ComponentModel.Win32Exception();
		return (state.On & 1) == 1;
	}
}
'@
	# Joins end here: this machine has no Steam.
	New-Item -Force 'HKCU:\Software\Classes\steam\shell\open\command' | Out-Null
	Set-ItemProperty 'HKCU:\Software\Classes\steam' 'URL Protocol' ''
	Set-ItemProperty 'HKCU:\Software\Classes\steam\shell\open\command' '(default)' "`"$env:SystemRoot\System32\cmd.exe`" /c exit"

	$said = { (Invoke-Launcher 'update_status' '{}' '({phase:a.phase,version:a.version??null})').answer }
	$took = Wait-For 180 { $script:update = & $said; $update.phase -in 'ready', 'upToDate', 'error' }
	Add-Note "the update: $($update | ConvertTo-Json -Compress) $took"
	if ($update.phase -ne 'ready') { throw 'there is no update to install' }

	$server = (Invoke-RestMethod 'https://titan.tf/api/servers').servers |
		Where-Object { $_.live -and -not $_.state.locked -and $_.state.players -lt $_.state.slots } | Select-Object -First 1
	if (-not $server) { throw 'no server to idle on' }
	$tf2 = Start-Process "$folder\tf_win64.exe" -PassThru
	$null = $tf2.Handle
	# The runner's own low priority is passed on to what it starts.
	$tf2.PriorityClass = 'Normal'
	$speed = { $tf2.Refresh(); "priority $($tf2.PriorityClass), power saving $([Speed]::Saves($tf2.Handle))" }
	Add-Note "TF2 before Idle mode: $(& $speed)"
	Set-Tf2 $true
	# Refused as long as the launcher thinks that titan.tf is out of reach.
	$took = Wait-For 90 { $script:start = Invoke-Launcher 'start_idle' "{serverId:'$($server.serverId)'}"; $start.ok }
	Add-Note "Idle mode: $(Show $start), $took"
	if (-not $start.ok) { throw 'Idle mode did not start' }
	# Signed out nobody says that TF2 is on the server: it rests after 3 minutes.
	$took = Wait-For 260 { (& $speed) -like 'priority BelowNormal*' }
	Add-Note "TF2 in Idle mode: $(& $speed), $took; log: $(Get-Log 'idle mode' 6)"
	if ((& $speed) -notlike 'priority BelowNormal*') { throw 'Idle mode did not slow TF2 down' }

	# The launcher lets its window go while TF2 is open: open it, as a player does.
	Start-Launcher
	Add-Note "the window is open again: $(& $speed)"
	$old = (Get-Process titan-desktop).Id
	try { $null = Invoke-Launcher 'install_update' } catch { Write-Host "the page left: $($_.Exception.Message)" }
	$took = Wait-For 180 {
		(Get-Item $Exe -ErrorAction SilentlyContinue).VersionInfo.ProductVersion -eq $update.version -and
		(Get-Process titan-desktop -ErrorAction SilentlyContinue | Where-Object Id -notin $old)
	}
	$now = (Get-Item $Exe).VersionInfo.ProductVersion
	Add-Note "$now is installed and open $took; log: $(Get-Log 'idle mode: TF2' 3)"
	if ($now -ne $update.version) { throw 'the update was not installed' }
	$after = & $speed
	Add-Note "TF2 after the update: open $(-not $tf2.HasExited), $after"
	Stop-Process $tf2
	Set-Tf2 $false
	if ($after -ne 'priority Normal, power saving False') { throw 'TF2 is still slowed down' }
}
