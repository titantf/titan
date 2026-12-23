/**
 * latest.json of a release without a Mac build (GitHub had no Mac machine for
 * it, scripts/release/mac-gate.ts).
 *
 * Its Mac disk image stays the last good one, taken from the live feed, so
 * titan.tf/downloads keeps offering it.
 *
 * Mac builds from `OWN_FEED_SINCE` on read latest-mac.json, which only a release
 * with a Mac build writes, so a Mac on the last Mac version is up to date.
 * Older Macs still read latest.json, and its check fails for them when the
 * updater's own Mac keys are missing (#1564). They stay too, with the last Mac
 * file: an older Mac installs it once and reads latest-mac.json from then on.
 * A Mac file from before `OWN_FEED_SINCE` is left out, as latest.json has one
 * version for every system: that Mac would take the old file for the new
 * version and install it again and again.
 */
import { semver } from "bun";
import { downloadsOrigin, RELEASES_PATH } from "./launcher-feed";

/** The feed key of the Mac disk image; no updater reads it. */
export const MAC_DOWNLOAD = "darwin-aarch64-dmg";
/** What a Mac's updater looks up, first match first. */
export const MAC_UPDATES = ["darwin-aarch64-app", "darwin-aarch64"] as const;
/** The first version whose Mac build reads latest-mac.json. */
const OWN_FEED_SINCE = "0.2.25";

const DMG_FILE = /^\d+\.\d+\.\d+\/[A-Za-z0-9._+-]+\.dmg$/u;
const APP_FILE = /^(\d+\.\d+\.\d+)\/[A-Za-z0-9._+-]+\.app\.tar\.gz$/u;
const SHA256 = /^[0-9a-f]{64}$/u;

export interface KeptEntry {
	sha256: string;
	signature: string;
	size: number;
	url: string;
}

const entriesOf = (live: unknown) =>
	((live ?? {}) as { platforms?: Record<string, Partial<KeptEntry>> })
		.platforms ?? {};

/** One entry of the live latest.json; anything unexpected fails. */
function keptEntry(
	live: unknown,
	baseUrl: string,
	key: string,
	file: RegExp
): KeptEntry {
	const folder = `${downloadsOrigin(baseUrl)}${RELEASES_PATH}`;
	const { sha256, signature, size, url } = entriesOf(live)[key] ?? {};
	if (
		!(
			sha256 &&
			SHA256.test(sha256) &&
			signature &&
			size &&
			Number.isInteger(size) &&
			url?.startsWith(folder) &&
			file.test(url.slice(folder.length))
		)
	) {
		throw new Error(`the live feed has no usable ${key}`);
	}
	return { signature, url, sha256, size };
}

/** The disk image entry of the live latest.json. */
export const keptMacDownload = (live: unknown, baseUrl: string) =>
	keptEntry(live, baseUrl, MAC_DOWNLOAD, DMG_FILE);

/**
 * The updater entries of the live latest.json that Macs on an older version
 * may still install: none when their file would read latest.json itself.
 */
export function keptMacUpdates(
	live: unknown,
	baseUrl: string
): Record<string, KeptEntry> {
	const kept: Record<string, KeptEntry> = {};
	for (const key of MAC_UPDATES) {
		if (!entriesOf(live)[key]) {
			continue;
		}
		const entry = keptEntry(live, baseUrl, key, APP_FILE);
		const path = new URL(entry.url).pathname.slice(RELEASES_PATH.length);
		const version = APP_FILE.exec(path)?.[1] ?? "";
		if (semver.order(version, OWN_FEED_SINCE) >= 0) {
			kept[key] = entry;
		}
	}
	return kept;
}

/** Adds the live feed's Mac files to a release that has none. */
export function keepMacFiles(
	platforms: Record<string, KeptEntry>,
	live: unknown,
	baseUrl: string | undefined
): void {
	if (baseUrl === undefined) {
		throw new Error("--keep-mac needs --base-url");
	}
	if (Object.keys(platforms).some((key) => key.startsWith("darwin-"))) {
		throw new Error("--keep-mac is for a release without a Mac build");
	}
	Object.assign(platforms, keptMacUpdates(live, baseUrl), {
		[MAC_DOWNLOAD]: keptMacDownload(live, baseUrl),
	});
}
