// The Titan plugin build each game server reports, against the published one
// (Admin → Servers → Builds). The plugin sends TITAN_VERSION with its status
// (live state `pluginVersion`) and with every v1 batch (GameInstall); the
// newer of the two wins. Comparison is the plugin's own (version.sp
// Version_Parse / Version_Compare), so this page and `!version` agree.
import { GameInstallModel, GameServerModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { byPlace, staffPlace } from "./format";
import { getGameVersion } from "./game";
import { serverLabel } from "./live";
import { isLive } from "./live-state/state";
import { loadLive } from "./live-state/store";

const INT_RE = /^\s*[-+]?\d+/;

/** version.sp Version_Parse: up to 4 dot parts; any non-numeric part makes a dev build. */
export function parseBuild(text: string): { dev: boolean; parts: number[] } {
	const pieces = text.split(".").slice(0, 4);
	let dev = false;
	const parts = [0, 1, 2, 3].map((i) => {
		const piece = pieces[i];
		if (piece === undefined) {
			return 0;
		}
		const match = INT_RE.exec(piece);
		if ((match?.[0].length ?? 0) !== piece.length) {
			dev = true;
		}
		return match ? Number.parseInt(match[0], 10) : 0;
	});
	return { dev, parts };
}

/** version.sp Version_Compare: >0 when `published` is newer than `running`. */
export function compareBuilds(published: string, running: string): number {
	const a = parseBuild(published).parts;
	const b = parseBuild(running).parts;
	for (let i = 0; i < 4; i += 1) {
		if ((a[i] ?? 0) !== (b[i] ?? 0)) {
			return (a[i] ?? 0) > (b[i] ?? 0) ? 1 : -1;
		}
	}
	return 0;
}

const COMMIT_BUILD_RE = /^[0-9a-f]{7,40}$/;

/**
 * A build named after the git commit it was compiled from (the game server
 * setup names its builds after the 12-character commit), not a numbered one.
 */
export function isCommitBuild(version: string): boolean {
	return COMMIT_BUILD_RE.test(version);
}

/**
 * `unpublished`: nothing to compare with (no build set under Versioning, or a
 * build named after a commit other than the published one).
 */
export type BuildStatus =
	"ahead" | "behind" | "current" | "unpublished" | "unreported";

export function buildStatus(
	published: string | null,
	running: string | null,
	publishedCommit: string | null = null
): BuildStatus {
	if (!running) {
		return "unreported";
	}
	if (!published) {
		return "unpublished";
	}
	if (isCommitBuild(running)) {
		// A build named after its commit has no number to order by: it is the
		// published build only when it is the published commit.
		const commit = publishedCommit?.toLowerCase() ?? "";
		const same =
			running === published ||
			(commit.length >= 7 &&
				(running.startsWith(commit) || commit.startsWith(running)));
		return same ? "current" : "unpublished";
	}
	const order = compareBuilds(published, running);
	if (order > 0) {
		return "behind";
	}
	return order < 0 ? "ahead" : "current";
}

/** The newer of two reports (the live status and the latest v1 batch). */
export function latestReport(
	...reports: {
		at: Date | null | undefined;
		version: string | null | undefined;
	}[]
): { at: Date | null; version: string } | null {
	let best: { at: Date | null; version: string } | null = null;
	for (const r of reports) {
		if (!r.version) {
			continue;
		}
		const at = r.at ?? null;
		if (!best || (at && (!best.at || at > best.at))) {
			best = { at, version: r.version };
		}
	}
	return best;
}

/** Every registered game server with the build it reports. */
export async function listServerBuilds(now = new Date()) {
	const [servers, published] = await Promise.all([
		GameServerModel.find({}).lean(),
		getGameVersion(),
	]);
	const ids = servers.map((s) => s._id);
	const [live, installs] = await Promise.all([
		loadLive(ids),
		GameInstallModel.find({
			pluginVersion: { $gt: "" },
			serverId: { $in: ids },
			supersededAt: null,
		})
			.sort({ lastBatchAt: -1 })
			.select({ lastBatchAt: 1, pluginVersion: 1, serverId: 1 })
			.lean(),
	]);
	const installOf = new Map<string, (typeof installs)[number]>();
	for (const i of installs) {
		const key = String(i.serverId);
		if (!installOf.has(key)) {
			installOf.set(key, i);
		}
	}
	// A database without a published build answers 0.0.0.0: nothing to compare.
	const publishedVersion =
		published.version === "0.0.0.0" ? null : published.version;
	return {
		published: publishedVersion
			? {
					commit: published.commit,
					required: published.required,
					updatedAt: isoOrNull(published.updatedAt),
					version: publishedVersion,
				}
			: null,
		servers: servers
			.map((s) => {
				const doc = live.get(String(s._id));
				const install = installOf.get(String(s._id));
				const report = latestReport(
					{ at: doc?.plugin.at, version: doc?.pluginVersion },
					{ at: install?.lastBatchAt, version: install?.pluginVersion }
				);
				return {
					...staffPlace(s, doc?.hostname),
					dev:
						report && !isCommitBuild(report.version)
							? parseBuild(report.version).dev
							: false,
					enabled: s.enabled,
					gameVersion: doc?.gameVersion || null,
					id: String(s._id),
					label: serverLabel(s),
					lastSeenAt: isoOrNull(doc?.lastSeenAt ?? s.lastHeartbeatAt),
					online: doc ? isLive(doc, now) : false,
					pluginVersion: report?.version ?? null,
					reportedAt: isoOrNull(report?.at ?? null),
					smVersion: doc?.smVersion || null,
					status: buildStatus(
						publishedVersion,
						report?.version ?? null,
						published.commit || null
					),
				};
			})
			.sort(byPlace),
	};
}
