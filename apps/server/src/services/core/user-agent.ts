/**
 * Device info from a User-Agent, using the legacy lists from steamauth.php
 * (last match wins). The legacy order made Chrome report as "Safari"/"Edge" as
 * "Chrome"; this port checks the specific engines first so modern UAs resolve
 * correctly. Steam's own browser and Samsung's also say "Chrome", so they come
 * before it.
 */
const BROWSERS: [RegExp, string][] = [
	[/valve steam|steam gameoverlay/i, "Steam"],
	[/samsungbrowser/i, "Samsung Internet"],
	[/edg(e|a|ios)?\//i, "Edge"],
	[/opr\/|opera/i, "Opera"],
	[/firefox|fxios/i, "Firefox"],
	[/chrome|crios/i, "Chrome"],
	[/safari/i, "Safari"],
	[/msie|trident/i, "Internet Explorer"],
	[/netscape/i, "Netscape"],
	[/maxthon/i, "Maxthon"],
	[/konqueror/i, "Konqueror"],
	[/mobile/i, "Handheld Browser"],
];

const SYSTEMS: [RegExp, string][] = [
	[/iphone/i, "iPhone"],
	[/ipod/i, "iPod"],
	[/ipad/i, "iPad"],
	[/android/i, "Android"],
	[/blackberry/i, "BlackBerry"],
	[/webos/i, "Mobile"],
	// Windows 11 sends the same number.
	[/windows nt 10/i, "Windows 10/11"],
	[/windows nt 6\.3/i, "Windows 8.1"],
	[/windows nt 6\.2/i, "Windows 8"],
	[/windows nt 6\.1/i, "Windows 7"],
	[/windows nt 6\.0/i, "Windows Vista"],
	[/windows nt 5\.2/i, "Windows Server 2003/XP x64"],
	[/windows nt 5\.1|windows xp/i, "Windows XP"],
	[/windows nt 5\.0/i, "Windows 2000"],
	[/windows me/i, "Windows ME"],
	[/win98/i, "Windows 98"],
	[/win95/i, "Windows 95"],
	[/win16/i, "Windows 3.11"],
	[/macintosh|mac os x/i, "Mac OS X"],
	[/mac_powerpc/i, "Mac OS 9"],
	[/ubuntu/i, "Ubuntu"],
	[/cros/i, "ChromeOS"],
	[/linux/i, "Linux"],
];

const MOBILE_RE =
	/android|iphone|ipod|ipad|blackberry|iemobile|opera mini|mobile|webos/i;

export interface DeviceInfo {
	browser: string;
	mobile: boolean;
	os: string;
}

/**
 * Titan's own apps, which sign in without a browser. The launcher names itself
 * (apps/desktop state.rs) but not its system; the phone app sends what its system's network
 * library does.
 */
const APPS: [RegExp, DeviceInfo][] = [
	[
		/^TitanDesktop\//,
		{ browser: "Titan Launcher", mobile: false, os: "desktop" },
	],
	[/^okhttp\//i, { browser: "Titan app", mobile: true, os: "Android" }],
	[
		/\bCFNetwork\/.*\bDarwin\//,
		{ browser: "Titan app", mobile: true, os: "iOS" },
	],
];

const first = (list: [RegExp, string][], ua: string, fallback: string) =>
	list.find(([re]) => re.test(ua))?.[1] ?? fallback;

export function parseUserAgent(ua: string | null | undefined): DeviceInfo {
	const value = (ua ?? "").slice(0, 512);
	if (!value) {
		return { browser: "Unknown Browser", mobile: false, os: "Unknown OS" };
	}
	const app = APPS.find(([re]) => re.test(value))?.[1];
	if (app) {
		return app;
	}
	return {
		browser: first(BROWSERS, value, "Unknown Browser"),
		mobile: MOBILE_RE.test(value),
		os: first(SYSTEMS, value, "Unknown OS"),
	};
}
