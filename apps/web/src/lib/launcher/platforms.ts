/**
 * Titan Desktop builds as the website shows them: the targets of the Tauri
 * updater feed, the installer kinds a visitor can run, the visitor's own
 * system and the build that fits it. Pure and browser-safe (the feed reader
 * and the promo's client view share it).
 */

/** Tauri's names, in the order the promo lists them. */
export const LAUNCHER_OSES = ["windows", "linux", "darwin"] as const;
export type LauncherOs = (typeof LAUNCHER_OSES)[number];

export const LAUNCHER_ARCHES = ["x86_64", "aarch64", "i686", "armv7"] as const;
export type LauncherArch = (typeof LAUNCHER_ARCHES)[number];

/** One check of a system name, for the feed's keys and the visitor's system. */
export const isLauncherOs = (value: string): value is LauncherOs =>
	(LAUNCHER_OSES as readonly string[]).includes(value);

/** One check of an architecture name, for the feed's keys. */
export const isLauncherArch = (value: string): value is LauncherArch =>
	(LAUNCHER_ARCHES as readonly string[]).includes(value);

/**
 * Downloads, most preferred first within one system. `portable` is the
 * Windows zip that runs from a folder or USB stick (#961).
 */
const INSTALLER_KINDS = [
	"exe",
	"msi",
	"portable",
	"appimage",
	"deb",
	"rpm",
	"dmg",
] as const;
export type InstallerKind = (typeof INSTALLER_KINDS)[number];

/** Kinds a file extension tells: a `.zip` is portable only by its feed key. */
const FILE_KINDS = INSTALLER_KINDS.filter((kind) => kind !== "portable");

/** The bundle of the portable zip's feed key: `windows-x86_64-portable`. */
export const PORTABLE_BUNDLE = "portable";

export interface LauncherBuild {
	arch: LauncherArch;
	kind: InstallerKind;
	os: LauncherOs;
	/** The file's SHA-256, 64 lowercase hex characters. */
	sha256: string;
	/** Bytes, when the feed states it. */
	size: number | null;
	url: string;
	/** Set when the file is an older release's: a Mac build that lags behind. */
	version?: string;
}

export interface LauncherRelease {
	/** Builds on the downloads origin, one per installer file. */
	builds: LauncherBuild[];
	/** ISO 8601, as published. */
	pubDate: string;
	/** Without a leading "v". */
	version: string;
}

export const OS_LABELS: Record<LauncherOs, string> = {
	darwin: "macOS",
	linux: "Linux",
	windows: "Windows",
};

const ARCH_LABELS: Record<LauncherArch, string> = {
	aarch64: "ARM64",
	armv7: "ARMv7",
	i686: "32-bit",
	x86_64: "",
};

const KIND_LABELS: Record<InstallerKind, string> = {
	appimage: "AppImage",
	deb: ".deb package",
	dmg: "disk image",
	exe: "installer",
	msi: "MSI installer",
	portable: "portable (.zip)",
	rpm: ".rpm package",
};

/**
 * The installer kind of a file path by its extension; null for anything a
 * visitor should not download (the updater's `.zip` / `.tar.gz` archives).
 */
export function installerKindOf(pathname: string): InstallerKind | null {
	const lower = pathname.toLowerCase();
	return FILE_KINDS.find((kind) => lower.endsWith(`.${kind}`)) ?? null;
}

/**
 * The kind of one feed entry's file, from the bundle of its key: the portable
 * zip under `windows-<arch>-portable`, any other key by its file extension.
 */
export function buildKindOf(
	os: string,
	bundle: string | undefined,
	pathname: string
): InstallerKind | null {
	if (bundle !== PORTABLE_BUNDLE) {
		return installerKindOf(pathname);
	}
	return os === "windows" && pathname.toLowerCase().endsWith(".zip")
		? "portable"
		: null;
}

/** "Windows installer", "Linux ARM64 AppImage", "macOS Apple Silicon disk image". */
export function buildLabel(build: LauncherBuild): string {
	const arch =
		build.os === "darwin" && build.arch === "aarch64"
			? "Apple Silicon"
			: ARCH_LABELS[build.arch];
	return [OS_LABELS[build.os], arch, KIND_LABELS[build.kind]]
		.filter(Boolean)
		.join(" ");
}

/** "1a2b3c4d…9f0e": a SHA-256 short enough for a line, its ends kept. */
export const shortSha256 = (sha256: string) =>
	`${sha256.slice(0, 8)}…${sha256.slice(-4)}`;

export interface Visitor {
	/** An ARM machine, as far as the user agent says. */
	arm: boolean;
	/** Null: a phone, a tablet, ChromeOS or a system we cannot tell. */
	os: LauncherOs | null;
}

const MOBILE_OR_CHROMEOS = /Android|iPhone|iPad|iPod|CrOS/i;
const ARM_UA = /aarch64|arm64|armv\d/i;

const CLIENT_HINT_OS: Record<string, LauncherOs> = {
	linux: "linux",
	macos: "darwin",
	windows: "windows",
};

/** Systems the client hint names that have no desktop build. */
const CLIENT_HINT_OTHER = new Set([
	"android",
	"chrome os",
	"chromium os",
	"ios",
]);

function osFromUserAgent(userAgent: string): LauncherOs | null {
	if (MOBILE_OR_CHROMEOS.test(userAgent)) {
		return null;
	}
	if (userAgent.includes("Windows")) {
		return "windows";
	}
	if (userAgent.includes("Macintosh") || userAgent.includes("Mac OS X")) {
		return "darwin";
	}
	return userAgent.includes("Linux") ? "linux" : null;
}

/**
 * The visitor's system: `navigator.userAgentData.platform` when the browser
 * has it (Chromium), else the user agent string.
 */
export function detectVisitor({
	platform,
	userAgent,
}: {
	platform?: string | null;
	userAgent: string;
}): Visitor {
	const hint = platform?.trim().toLowerCase() ?? "";
	let os: LauncherOs | null;
	if (Object.hasOwn(CLIENT_HINT_OS, hint)) {
		os = CLIENT_HINT_OS[hint] ?? null;
	} else if (CLIENT_HINT_OTHER.has(hint)) {
		os = null;
	} else {
		os = osFromUserAgent(userAgent);
	}
	return { arm: ARM_UA.test(userAgent), os };
}

/**
 * How well a build's architecture fits the visitor; null when it cannot run.
 * Windows and macOS run x86_64 builds on ARM machines (emulation), Linux
 * does not. Every Mac browser reports "Intel Mac OS X", so a Mac is taken to
 * be Apple Silicon (macOS 27 runs on nothing else): its own build first,
 * then x86_64 under Rosetta. The label says "Apple Silicon" either way.
 */
function archRank(build: LauncherBuild, visitor: Visitor): number | null {
	if (build.os === "darwin") {
		if (build.arch === "aarch64") {
			return 0;
		}
		return build.arch === "x86_64" ? 1 : null;
	}
	if (visitor.arm) {
		if (build.arch === "aarch64") {
			return 0;
		}
		if (build.arch === "armv7" && build.os === "linux") {
			return 1;
		}
		return build.arch === "x86_64" && build.os !== "linux" ? 2 : null;
	}
	if (build.arch === "x86_64") {
		return 0;
	}
	return build.arch === "i686" ? 1 : null;
}

const kindRank = (kind: InstallerKind) => INSTALLER_KINDS.indexOf(kind);

/** The one build the main button offers this visitor, or null. */
export function pickBuild(
	builds: readonly LauncherBuild[],
	visitor: Visitor
): LauncherBuild | null {
	let best: { build: LauncherBuild; rank: number } | null = null;
	for (const build of builds) {
		const arch = build.os === visitor.os ? archRank(build, visitor) : null;
		if (arch === null) {
			continue;
		}
		const rank = arch * INSTALLER_KINDS.length + kindRank(build.kind);
		if (!best || rank < best.rank) {
			best = { build, rank };
		}
	}
	return best?.build ?? null;
}

/** Every build but the main one, by system, architecture, then kind. */
export function otherBuilds(
	builds: readonly LauncherBuild[],
	picked: LauncherBuild | null
): LauncherBuild[] {
	return builds
		.filter((build) => build.url !== picked?.url)
		.toSorted(
			(a, b) =>
				LAUNCHER_OSES.indexOf(a.os) - LAUNCHER_OSES.indexOf(b.os) ||
				LAUNCHER_ARCHES.indexOf(a.arch) - LAUNCHER_ARCHES.indexOf(b.arch) ||
				kindRank(a.kind) - kindRank(b.kind)
		);
}
