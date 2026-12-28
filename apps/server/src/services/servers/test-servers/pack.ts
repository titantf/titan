// What goes on a test server (titantf/titan#667): SourceMod, REST in Pawn and
// the Titan plugins of the plugins-stable release, the one the live servers
// run. Every download is checked against its sha256. It gets no Game API
// token, so titan-api stays offline and nothing on it reaches real accounts;
// the plugins that need one are left out. Doing it twice is safe.
import { createHash, randomBytes } from "node:crypto";

import { hostCall } from "../hosts/client";
import type { HostTarget } from "../hosts/targets";
import { parseStableManifest, STABLE_MANIFEST_URL } from "../stable-build";

const RELEASES = "https://github.com/titantf/titan/releases/download";
const MANIFEST_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 2 * 60_000;
const STEP_TIMEOUT_MS = 5 * 60_000;
const DOWNLOAD_MAX_BYTES = 100 * 1024 * 1024;
const FILES_MAX = 5000;
/** Alchemy deletes this many paths in one call. */
const DELETE_MAX = 1000;

const HOSTNAME = "titan.tf | Test Server";
const START_MAP = "koth_viaduct";
const MAPS = [
	START_MAP,
	"koth_harvest_final",
	"cp_badlands",
	"pl_badwater",
	"pl_upward",
	"ctf_2fort",
];
const BOTS = 8;

/**
 * REST in Pawn: titan-api does not load without it. As in
 * game/vendor/lock.json (./pack.test.ts); another test puts its own file here.
 */
export const RIPEXT = {
	sha256: "c3afa6173b2d5210110e139b00cfb03f04c5615f44840d83be46aa60fc497624",
	urls: [
		"https://github.com/ErikMinekus/sm-ripext/releases/download/1.3.2/sm-ripext-1.3.2-linux.zip",
		"https://github.com/titantf/hype/releases/download/game-vendor/sm-ripext-1.3.2-linux.zip",
	],
};

const PLUGIN_DIR = "addons/sourcemod/plugins/";
/**
 * The Titan plugins that run without a Game API token, as game/server/setup.sh
 * picks them. titan-admin must stay out: without one it kicks everyone.
 */
const PLUGINS = new Set(
	[
		"brofist",
		"sm_dev_cmds",
		"titan-api",
		"titan-chat",
		"titan-chattag",
		"titan-law",
		"titan-lock",
		"titan-maps",
		"titan-modes",
		"titan-mvm",
		"titan-seasonal",
		"titan-server",
	].map((name) => `${PLUGIN_DIR}${name}.smx`)
);

const SERVER_CFG = `// Titan test server. A reset or a new setup writes this file again.
// The join and RCON passwords are Alchemy settings, never in this file.
hostname "${HOSTNAME}"
sv_lan 0
sv_allowupload 0
sv_allowdownload 0
sv_downloadurl "https://fastdl.titan.tf/tf/"
sv_allow_point_servercommand "disallow"
sv_cheats 0
sv_pausable 0
tv_enable 0
mp_timelimit 30
mp_autoteambalance 1
// Bots only: they play without a human, and Alchemy does not count them, so auto-stop still works.
tf_allow_server_hibernation 0
tf_bot_quota_mode normal
tf_bot_join_after_player 0
tf_bot_quota ${BOTS}
log on
sv_logecho 1
sv_logfile 1
`;

const SHA_RE = /^[0-9a-f]{64}$/;
const ASSET_RE = /^[A-Za-z0-9._-]{1,120}$/;
const PATH_RE = /^addons\/sourcemod\/[A-Za-z0-9 ._()+/-]{1,300}$/;
const UP_RE = /(?:^|\/)\.{0,2}(?:\/|$)/;
const API_CONFIG = "configs/titan/api.cfg";

export interface Release {
	/** Plugins of the release that must not run on a test server. */
	leftOut: string[];
	sha256: string;
	url: string;
	version: string;
}

/** The start settings Alchemy puts on the command line. */
export const startSettings = () => ({
	SRCDS_HOSTNAME: HOSTNAME,
	SRCDS_PW: randomBytes(8).toString("hex"),
	SRCDS_STARTMAP: START_MAP,
});

/** The release a plugins-stable manifest names; throws when it is not one. */
export function releaseOf(manifest: unknown): Release {
	const build = parseStableManifest(manifest);
	const { files, zip } = (manifest ?? {}) as {
		files?: { path?: unknown }[];
		zip?: { asset?: unknown; sha256?: unknown };
	};
	const asset = String(zip?.asset ?? "");
	const sha256 = String(zip?.sha256 ?? "");
	if (
		!(
			build &&
			ASSET_RE.test(asset) &&
			SHA_RE.test(sha256) &&
			Array.isArray(files)
		) ||
		files.length === 0 ||
		files.length > FILES_MAX
	) {
		throw new Error("The newest Titan plugin release cannot be read");
	}
	const paths = files.map((file) => String(file.path ?? ""));
	if (paths.some((path) => !PATH_RE.test(path) || UP_RE.test(path))) {
		throw new Error("The Titan plugin release has a file in a strange place");
	}
	if (paths.some((path) => path.endsWith(API_CONFIG))) {
		throw new Error("The Titan plugin release has a Game API config in it");
	}
	const there = new Set(paths);
	const missing = [...PLUGINS].filter((path) => !there.has(path));
	if (missing.length > 0) {
		throw new Error(
			`The Titan plugin release has no ${missing.map((path) => path.slice(PLUGIN_DIR.length)).join(", ")}`
		);
	}
	return {
		leftOut: paths.filter(
			(path) =>
				path.startsWith(PLUGIN_DIR) &&
				path.endsWith(".smx") &&
				!PLUGINS.has(path)
		),
		sha256,
		url: `${RELEASES}/${build.tag}/${asset}`,
		version: build.version,
	};
}

async function get(
	url: string,
	timeoutMs: number,
	signal: AbortSignal
): Promise<Response> {
	const res = await fetch(url, {
		redirect: "follow",
		signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
	});
	if (!res.ok) {
		throw new Error(`GitHub answered ${res.status}`);
	}
	return res;
}

async function download(
	urls: readonly string[],
	sha256: string,
	what: string,
	signal: AbortSignal
): Promise<Blob> {
	let problem = "";
	for (const url of urls) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: the next address is only for when this one fails
			const res = await get(url, DOWNLOAD_TIMEOUT_MS, signal);
			if (Number(res.headers.get("content-length")) > DOWNLOAD_MAX_BYTES) {
				problem = "it is too big";
				continue;
			}
			const data = await res.arrayBuffer();
			const got = createHash("sha256").update(new Uint8Array(data));
			if (got.digest("hex") === sha256) {
				return new Blob([data]);
			}
			problem = "the file is not the one it should be (sha256)";
		} catch (error) {
			signal.throwIfAborted();
			problem = error instanceof Error ? error.message : String(error);
		}
	}
	throw new Error(`${what} could not be downloaded: ${problem}`);
}

const newestRelease = async (signal: AbortSignal): Promise<Release> =>
	releaseOf(
		await (await get(STABLE_MANIFEST_URL, MANIFEST_TIMEOUT_MS, signal)).json()
	);

const upload = (
	target: HostTarget,
	dir: string,
	files: readonly { data: Blob; name: string }[],
	signal: AbortSignal
): Promise<unknown> => {
	const body = new FormData();
	for (const { data, name } of files) {
		body.append("files", data, name);
	}
	return hostCall(target, "POST", "/files/upload", {
		body,
		query: { path: dir },
		signal,
		timeoutMs: STEP_TIMEOUT_MS,
	});
};

/**
 * Put everything on the server and start its game again with a new join
 * password. The game must have run once. Answers the version that is on it.
 */
export async function installPack(
	target: HostTarget,
	signal: AbortSignal
): Promise<string> {
	const release = await newestRelease(signal);
	const [plugins, ripext] = await Promise.all([
		download([release.url], release.sha256, "The Titan plugins", signal),
		download(RIPEXT.urls, RIPEXT.sha256, "REST in Pawn", signal),
	]);
	const post = (path: string, json: unknown) =>
		hostCall(target, "POST", path, {
			json,
			signal,
			timeoutMs: STEP_TIMEOUT_MS,
		});
	await post("/source-mods/framework/install", {});
	const mark = randomBytes(4).toString("hex");
	const zips = [
		{ data: ripext, name: `titan-ripext-${mark}.zip` },
		{ data: plugins, name: `titan-plugins-${mark}.zip` },
	];
	const trash = zips.map((zip) => `tf/${zip.name}`);
	await upload(target, "tf", zips, signal);
	for (const path of [...trash]) {
		// biome-ignore lint/performance/noAwaitInLoops: one archive at a time on a small machine
		await post("/files/extract", { destination: "tf", path });
	}
	trash.push(...release.leftOut.map((path) => `tf/${path}`));
	for (let at = 0; at < trash.length; at += DELETE_MAX) {
		// biome-ignore lint/performance/noAwaitInLoops: one call is nearly always enough
		await post("/files/delete", { paths: trash.slice(at, at + DELETE_MAX) });
	}
	await upload(
		target,
		"tf/cfg",
		[
			{ data: new Blob([SERVER_CFG]), name: "server.cfg" },
			{ data: new Blob([`${MAPS.join("\n")}\n`]), name: "mapcycle.txt" },
		],
		signal
	);
	// The new password makes Alchemy start the game again by itself.
	await hostCall(target, "PATCH", "", {
		json: { variables: startSettings() },
		signal,
		timeoutMs: STEP_TIMEOUT_MS,
	});
	return release.version;
}
