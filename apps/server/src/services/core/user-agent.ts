/**
 * Device info from a User-Agent, using the legacy lists from steamauth.php
 * (last match wins). The legacy order made Chrome report as "Safari"/"Edge" as
 * "Chrome"; this port checks the specific engines first so modern UAs resolve
 * correctly, while keeping the same labels.
 */
const BROWSERS: [RegExp, string][] = [
	[/edg(?:e|a|ios)?\//iu, "Edge"],
	[/opr\/|opera/iu, "Opera"],
	[/firefox|fxios/iu, "Firefox"],
	[/chrome|crios/iu, "Chrome"],
	[/safari/iu, "Safari"],
	[/msie|trident/iu, "Internet Explorer"],
	[/netscape/iu, "Netscape"],
	[/maxthon/iu, "Maxthon"],
	[/konqueror/iu, "Konqueror"],
	[/valve steam|steam gameoverlay/iu, "Steam MOTD"],
	[/mobile/iu, "Handheld Browser"],
];

const SYSTEMS: [RegExp, string][] = [
	[/iphone/iu, "iPhone"],
	[/ipod/iu, "iPod"],
	[/ipad/iu, "iPad"],
	[/android/iu, "Android"],
	[/blackberry/iu, "BlackBerry"],
	[/webos/iu, "Mobile"],
	[/windows nt 10/iu, "Windows 10"],
	[/windows nt 6\.3/iu, "Windows 8.1"],
	[/windows nt 6\.2/iu, "Windows 8"],
	[/windows nt 6\.1/iu, "Windows 7"],
	[/windows nt 6\.0/iu, "Windows Vista"],
	[/windows nt 5\.2/iu, "Windows Server 2003/XP x64"],
	[/windows nt 5\.1|windows xp/iu, "Windows XP"],
	[/windows nt 5\.0/iu, "Windows 2000"],
	[/windows me/iu, "Windows ME"],
	[/win98/iu, "Windows 98"],
	[/win95/iu, "Windows 95"],
	[/win16/iu, "Windows 3.11"],
	[/macintosh|mac os x/iu, "Mac OS X"],
	[/mac_powerpc/iu, "Mac OS 9"],
	[/ubuntu/iu, "Ubuntu"],
	[/cros/iu, "ChromeOS"],
	[/linux/iu, "Linux"],
];

const MOBILE_RE =
	/android|iphone|ipod|ipad|blackberry|iemobile|opera mini|mobile|webos/iu;

export interface DeviceInfo {
	browser: string;
	mobile: boolean;
	os: string;
}

const first = (list: [RegExp, string][], ua: string, fallback: string) =>
	list.find(([re]) => re.test(ua))?.[1] ?? fallback;

export function parseUserAgent(ua: string | null | undefined): DeviceInfo {
	const value = (ua ?? "").slice(0, 512);
	if (!value) {
		return { browser: "Unknown Browser", mobile: false, os: "Unknown OS" };
	}
	return {
		browser: first(BROWSERS, value, "Unknown Browser"),
		mobile: MOBILE_RE.test(value),
		os: first(SYSTEMS, value, "Unknown OS"),
	};
}
