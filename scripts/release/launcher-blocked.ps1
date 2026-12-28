# The part "blocked" of launcher-network.ps1: Windows or an antivirus refuses to
# start the installer of an update (#3894). The launcher has to say so and open
# again. No newer release is needed: a stand-in for downloads.titan.tf offers
# this release's own signed setup as version 99.
Step blocked 'an update that is refused' {
	Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Boxes {
	delegate bool Each(IntPtr window, IntPtr extra);
	[DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr extra);
	[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
	[DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr window, int id);
	[DllImport("user32.dll")] static extern bool PostMessageW(IntPtr window, uint message, IntPtr a, IntPtr b);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr window, StringBuilder text, int size);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageW(IntPtr window, uint message, IntPtr size, StringBuilder text);
	static string Text(IntPtr window) { var text = new StringBuilder(1024); SendMessageW(window, 0x000D, (IntPtr)1024, text); return text.ToString(); }
	public static IntPtr[] Open() {
		var found = new List<IntPtr>();
		EnumWindows((window, _) => {
			var name = new StringBuilder(64);
			GetClassNameW(window, name, 64);
			if (IsWindowVisible(window) && name.ToString() == "#32770") found.Add(window);
			return true;
		}, IntPtr.Zero);
		return found.ToArray();
	}
	public static string Says(IntPtr window) { return Text(window) + ": " + Text(GetDlgItem(window, 0xFFFF)); }
	public static void Close(IntPtr window) { PostMessageW(window, 0x0010, IntPtr.Zero, IntPtr.Zero); }
}
'@
	Stop-Launcher
	$folder = "$env:RUNNER_TEMP\blocked"
	New-Item -ItemType Directory -Force $folder | Out-Null
	$name = 'downloads.titan.tf'
	$feed = Invoke-RestMethod "https://$name/launcher/latest.json"
	if ($feed.version -ne $Version) { throw "the feed has $($feed.version): only the newest release can be checked" }
	$feed.version = '99.0.0'
	$own = $feed.platforms.'windows-x86_64'
	$own.url = "https://$name/setup.exe"
	$feed.platforms = @{ 'windows-x86_64' = $own }
	$feed | ConvertTo-Json -Depth 9 | Set-Content "$folder\latest.json"

	# This machine trusts the stand-in's certificate, and finds it by its name.
	$made = New-SelfSignedCertificate -DnsName $name -CertStoreLocation Cert:\LocalMachine\My
	$word = [guid]::NewGuid().ToString('N')
	$null = Export-PfxCertificate -Cert $made -FilePath "$folder\site.pfx" -CryptoAlgorithmOption AES256_SHA256 -Password (ConvertTo-SecureString $word -AsPlainText -Force)
	$null = Export-Certificate -Cert $made -FilePath "$folder\site.cer"
	$null = Import-Certificate "$folder\site.cer" -CertStoreLocation Cert:\LocalMachine\Root
	$site = Start-Process node -ArgumentList "`"$PSScriptRoot/launcher-downloads.mjs`"", "`"$folder\site.pfx`"", $word, "`"$folder\latest.json`"", "`"$Setup`"" -PassThru -NoNewWindow
	Add-Content $Hosts "`n127.0.0.1 $name"
	Clear-DnsClientCache

	Start-Launcher
	$said = { (Invoke-Launcher 'update_status' '{}' '({phase:a.phase,version:a.version??null,message:a.message??null})').answer }
	$took = Wait-For 180 { $script:update = & $said; $update.phase -in 'ready', 'upToDate', 'error' }
	Add-Note "the update: $($update | ConvertTo-Json -Compress) $took"
	if ($update.phase -ne 'ready') { throw "there is no update to refuse; log: $(Get-Log 'update' 3)" }

	# From here on nothing new in the folder for temporary files may be started,
	# which is what the launcher meets when an antivirus holds the installer.
	$acl = Get-Acl $env:TEMP
	$everyone = [Security.Principal.SecurityIdentifier]::new('S-1-1-0')
	$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($everyone, 'ExecuteFile', 'ObjectInherit', 'InheritOnly', 'Deny'))
	Set-Acl $env:TEMP $acl

	$old = (Get-Process titan-desktop).Id
	$before = [Boxes]::Open()
	$null = Start-Page "window.__TAURI_INTERNALS__.invoke('install_update')" (Join-Path (Resolve-Path $Out) 'install.log')
	$took = Wait-For 60 { $script:box = [Boxes]::Open() | Where-Object { $_ -notin $before } | Select-Object -First 1; $box }
	if (-not $box) {
		Save-Picture 'no-message'
		throw "no message came; open: $((Get-Process titan-desktop -ErrorAction SilentlyContinue).Id -join ', '); log: $(Get-Log 'update' 3)"
	}
	$text = [Boxes]::Says($box)
	Save-Picture 'message'
	Add-Note "the message ${took}: $text; log: $(Get-Log 'update install failed')"
	[Boxes]::Close($box)

	$took = Wait-For 60 { Get-Process titan-desktop -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $old -and $_.MainWindowHandle -ne 0 } }
	$now = @(Get-Process titan-desktop -ErrorAction SilentlyContinue | Where-Object Id -notin $old)
	if (-not $now) { throw 'the launcher did not open again' }
	$null = Invoke-Page 'new Promise(done=>{const look=()=>document.documentElement?.dataset.appReady===undefined?setTimeout(look,50):done(1);look()})' 90
	Start-Sleep -Seconds 5
	Save-Picture 'open-again'
	Add-Note "open again ${took}: $($now.Count) launcher, version $((Get-Item $Exe).VersionInfo.ProductVersion)"
	Stop-Process $site -Force
	if ($text -notlike 'Titan Launcher: *antivirus*') { throw "the message says something else: $text" }
}
