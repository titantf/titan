/**
 * Test fixtures of the launcher feed tests (never imported by app code): a
 * Tauri v2 `latest.json` in the releases layout, its platform entries and a
 * fetch stand-in that records every request.
 */
import type { DownloadsFetch } from "./downloads-fetch";

export const ORIGIN = "https://downloads.titan.tf";
export const FILES = `${ORIGIN}/launcher/releases/0.1.0`;
export const SIG =
	"dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXk=";
/** 64 hex characters, as sha256sum prints them. */
export const SHA_EXE =
	"3f9a0c1e5b7d2468ace013579bdf2468ace013579bdf2468ace013579bdf2468";
export const SHA_APPIMAGE =
	"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
export const SHA_DEB =
	"fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

/** A feed in the Tauri v2 updater format, as the publish step writes it. */
export const feed = (platforms: Record<string, unknown>, extra = {}) => ({
	notes: "First release of Titan Desktop.",
	platforms,
	pub_date: "2026-12-07T02:00:00Z",
	version: "v0.1.0",
	...extra,
});

export const WINDOWS = {
	sha256: SHA_EXE,
	signature: SIG,
	size: 8_830_000,
	url: `${FILES}/Titan%20Desktop_0.1.0_x64-setup.exe`,
};
export const APPIMAGE = {
	sha256: SHA_APPIMAGE,
	signature: SIG,
	size: 92_400_000,
	url: `${FILES}/Titan%20Desktop_0.1.0_amd64.AppImage`,
};
export const DEB = {
	sha256: SHA_DEB,
	signature: SIG,
	url: `${FILES}/Titan%20Desktop_0.1.0_amd64.deb`,
};

/** A Tauri bundle suffix per index (`0` → `a`, `25` → `z`, `26` → `ba`). */
const letters = (index: number) =>
	[...index.toString(26)]
		.map((digit) => String.fromCharCode(97 + Number.parseInt(digit, 26)))
		.join("");

/**
 * `count` Windows installers, each its own file and key, none with a
 * `sha256` (so each would need a sidecar fetch).
 */
export const manyBuilds = (count: number) =>
	Object.fromEntries(
		Array.from({ length: count }, (_, index) => [
			`windows-x86_64-${letters(index)}`,
			{ signature: SIG, url: `${FILES}/Titan%20Desktop_${index}.exe` },
		])
	);

/** Every installer a real release could have: 6 kinds on each of 4 architectures. */
export const realPlatformSet = (arches: readonly string[]) =>
	Object.fromEntries(
		arches.flatMap((arch) =>
			(
				[
					["windows", "nsis", "exe"],
					["windows", "msi", "msi"],
					["linux", "appimage", "AppImage"],
					["linux", "deb", "deb"],
					["linux", "rpm", "rpm"],
					["darwin", "dmg", "dmg"],
				] as const
			).map(([os, bundle, extension]) => [
				`${os}-${arch}-${bundle}`,
				{
					sha256: SHA_EXE,
					signature: SIG,
					url: `${FILES}/Titan%20Desktop_${os}_${arch}.${extension}`,
				},
			])
		)
	);

/** A platform entry as Tauri writes it: no `sha256`. */
export const withoutSha256 = ({
	sha256: _dropped,
	...entry
}: Record<string, unknown>) => entry;

export interface FetchCall {
	init: Parameters<DownloadsFetch>[1];
	url: string;
}

type Respond = (url: string, init: FetchCall["init"]) => Promise<Response>;

/** An installer that is there: HEAD answers 200 with no body. */
export const installerThere: Respond = () =>
	Promise.resolve(new Response(null, { status: 200 }));

/**
 * A fetch that answers GETs with `respond(url, init)` and records them in
 * `calls`, and answers HEADs (the installer checks) with `head`, recorded
 * apart in `heads`, so a test of the feed or its sidecars counts only its
 * own reads. Every installer is there unless `head` says otherwise.
 */
export function fakeFetch(respond: Respond, head: Respond = installerThere) {
	const calls: FetchCall[] = [];
	const heads: FetchCall[] = [];
	const fetcher: DownloadsFetch = (url, init) => {
		if (init.method === "HEAD") {
			heads.push({ init, url });
			return head(url, init);
		}
		calls.push({ init, url });
		return respond(url, init);
	};
	return { calls, fetcher, heads };
}

export const json = (body: unknown, status = 200) =>
	Promise.resolve(Response.json(body, { status }));

export const text = (body: string, status = 200) =>
	Promise.resolve(new Response(body, { status }));
