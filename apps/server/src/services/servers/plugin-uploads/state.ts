// POST /plugins/uploads/state (titantf/titan#1749): the host says what it
// installed; with the server's own plugin report that tells which version
// loaded. A version that did not goes back on its own, with a staff log row.
import {
	type mongoose,
	PluginUploadModel,
	type PluginUploadRow,
	PluginUploadServerModel,
	type PluginUploadServerRow,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { PluginUploadStateBody } from "@hype/game-contract";

import { logStaffAction } from "../../admin/logs";
import { connectTarget } from "../format";
import { configsForServer } from "../templates/game-read";
import { judge, NEW_STANDING, type Standing, wantedVersion } from "./judge";
import { versionOf } from "./read";
import {
	changedSinceReport,
	type Ground,
	loadGround,
	modeOn,
	offOn,
	onModeMap,
} from "./targets";

type Id = mongoose.Types.ObjectId;
type Entry = PluginUploadStateBody["uploads"][number];

const DISABLED_RE = /^disabled\//;

const TITAN = { id: null, name: "Titan", steamId: null };

interface Visited {
	body: PluginUploadStateBody;
	ground: Ground;
	mapStart: Date | null;
	now: Date;
	/** Lowercase plugin files that are off on this map, on any level. */
	off: ReadonlySet<string>;
	serverId: Id;
}

/** Lowercase plugin files that the map or its game mode has off. */
async function offOnMap(serverId: Id, map: string): Promise<string[]> {
	const { plugins } = await configsForServer(serverId, map);
	return plugins
		.filter(({ on }) => !on)
		.map(({ name }) => `${name.toLowerCase().replace(DISABLED_RE, "")}.smx`);
}

/** Judges one upload on the server; the new standing and the failure to log. */
function visit(
	{ body, ground, mapStart, now, off, serverId }: Visited,
	upload: PluginUploadRow,
	entry: Entry,
	row: PluginUploadServerRow | null
) {
	const id = String(serverId);
	const mode = upload.live ? modeOn(upload, id, ground) : null;
	const version = versionOf(upload, entry.version);
	// None for an upload of files only: on the server at a map start is all it needs.
	const files = version?.plugins.map(({ file }) => file) ?? [];
	const judged =
		mode !== null &&
		version !== undefined &&
		!files.some((file) => off.has(file.toLowerCase())) &&
		(mode === "always" || onModeMap(upload, id, body.map, ground));
	return judge(row ?? NEW_STANDING, {
		entry,
		files,
		judged,
		mapStart,
		mode: mode ?? "always",
		now,
		outdated: changedSinceReport(upload, id, body.map, ground),
		report: ground.reports.get(id) ?? null,
	});
}

const wentBackText = (upload: PluginUploadRow, next: Standing) => {
	const back = wantedVersion(upload, next);
	return back === null
		? "took it off: there is no version that worked there"
		: `went back to version ${back}`;
};

/** Writes a standing unless staff changed the row since it was read. */
async function saveStanding(
	visited: Visited,
	upload: PluginUploadRow,
	row: PluginUploadServerRow | null,
	{ failed, next }: ReturnType<typeof judge>
): Promise<void> {
	const { ground, now, serverId } = visited;
	const key = { serverId, uploadId: upload._id };
	await withTransaction(async (session) => {
		const { matchedCount, upsertedCount } =
			await PluginUploadServerModel.updateOne(
				row ? { ...key, updatedAt: row.updatedAt } : key,
				{
					$set: {
						error: next.error,
						failed: next.failed,
						good: next.good,
						installed: next.installed,
						liveSince: next.liveSince,
						runs: next.runs,
						seenAt: now,
					},
				},
				{ session, upsert: row === null }
			);
		if (!failed || matchedCount + upsertedCount === 0) {
			return;
		}
		const [server] = ground.servers;
		await logStaffAction(
			TITAN,
			`version ${failed.number} of the uploaded plugin ${upload.name} failed on ${server ? connectTarget(server) : "a server"} (${failed.message}) and ${wentBackText(upload, next)}`,
			{ session }
		);
	});
}

export async function recordUploadState(
	serverId: Id,
	body: PluginUploadStateBody,
	now = new Date()
): Promise<void> {
	const [ground, mapOff, uploads, rows] = await Promise.all([
		loadGround(serverId),
		offOnMap(serverId, body.map),
		PluginUploadModel.find().lean<PluginUploadRow[]>(),
		PluginUploadServerModel.find({ serverId }).lean<PluginUploadServerRow[]>(),
	]);
	const visited: Visited = {
		body,
		ground,
		mapStart:
			body.mapAge === null
				? null
				: new Date(now.getTime() - body.mapAge * 1000),
		now,
		off: new Set([...offOn(ground, String(serverId)), ...mapOff]),
		serverId,
	};
	const rowOf = new Map(rows.map((row) => [String(row.uploadId), row]));
	const entryOf = new Map(body.uploads.map((entry) => [entry.id, entry]));
	for (const upload of uploads) {
		const id = String(upload._id);
		const row = rowOf.get(id) ?? null;
		const entry = entryOf.get(id);
		if (!(entry || row)) {
			continue;
		}
		const wanted =
			upload.live && modeOn(upload, String(serverId), ground) !== null;
		if (!wanted && (entry?.version ?? null) === null && !entry?.error) {
			// The files are gone, as asked: nothing left to say about it.
			// biome-ignore lint/performance/noAwaitInLoops: a handful of uploads per server
			await PluginUploadServerModel.deleteOne({
				serverId,
				uploadId: upload._id,
			});
			continue;
		}
		const said = entry ?? { error: "", id, live: false, version: null };
		await saveStanding(visited, upload, row, visit(visited, upload, said, row));
	}
}
