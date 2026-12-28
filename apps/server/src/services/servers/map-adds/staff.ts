// What staff do with map adds (titantf/titan#1489): the list, a new add from
// files or from the Steam Workshop, the parts of its files, start, retry, remove.
// The work itself is the job in ./run. Staff limited to some servers can only
// add a map where every server it reaches is one of theirs.
import { setTimeout as sleep } from "node:timers/promises";
import {
	MAP_ADD_STEPS,
	MAP_PARTS_KEPT_DAYS,
	type MapAdd,
	type MapAddFile,
	type MapAddList,
	type MapAddPlaces,
	mapNameProblem,
	type NewMapFile,
	partSize,
	planMapFiles,
	type WorkshopMap,
	workshopIdOf,
} from "@hype/contracts/staff-map-adds";
import { MapAddModel, type MapAddRow, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	badRequest,
	forbidden,
	HttpError,
	notFound,
} from "../../../lib/errors";
import { logStaffAction, type StaffActor } from "../../admin/logs";
import { assertServersWithinScope } from "../../admin/server-scope";
import { fastdlKey } from "../../workshop/publish/targets";
import { MapAddRefused } from "./errors";
import { nameInUse, reservedName } from "./names";
import { isWhole, putPart, removeParts } from "./parts";
import { assertPlacesExist, type MapReach, placesOf, reachOf } from "./places";
import { isSettled } from "./run";
import { countOf } from "./step";
import {
	fastdlBucket,
	mapAddTargets,
	storageReady,
	uploadsReady,
} from "./targets";
import { isStuck, toView } from "./view";
import { mapNameOfFile, type WorkshopItem } from "./workshop";

/** Adds that are through, in the list. */
const DONE_SHOWN = 50;
/** Adds that are not: all of them, unless something is very wrong. */
const OPEN_SHOWN = 200;
const DAY_MS = 86_400_000;
/** How long staff wait for the file's name; the title has to do after that. */
const FILE_NAME_WAIT_MS = 8000;

export const MAP_NAME_TAKEN = {
	code: "MAP_NAME_TAKEN",
	description: "Servers have another map with this name",
	status: 409,
};
export const MAP_ADD_RUNNING = {
	code: "MAP_ADD_RUNNING",
	description: "A map with this name is being added right now",
	status: 409,
};
export const MAP_ADD_DONE = {
	code: "MAP_ADD_DONE",
	description: "The map is added, so there is nothing left to stop",
	status: 409,
};
export const MAP_ADD_STARTED = {
	code: "MAP_ADD_STARTED",
	description: "The add has started, so it takes no more parts",
	status: 409,
};
export const MAP_PARTS_MISSING = {
	code: "MAP_PARTS_MISSING",
	description: "Not every part of every file is there yet",
	status: 409,
};
export const NOTHING_TO_RETRY = {
	code: "NOTHING_TO_RETRY",
	description: "No step or server of this add failed or waits",
	status: 409,
};
export const UPLOADS_CLOSED = {
	code: "UPLOADS_CLOSED",
	description: "The API server has no private bucket for uploaded files",
	status: 503,
};
export const STEAM_UNAVAILABLE = {
	code: "STEAM_UNAVAILABLE",
	description: "Steam did not answer, or not in a way we can read",
	status: 502,
};

export type NewMapAdd = MapAddPlaces &
	(
		| { files: NewMapFile[]; source: "upload" }
		| { map: string; source: "workshop"; workshopId: string }
	);

const refuse = (
	{ code, status }: { code: string; status: number },
	text: string
) => new HttpError(status as 409 | 502 | 503, code, text);

async function rowOf(id: string): Promise<MapAddRow> {
	const row = await MapAddModel.findById(id).lean<MapAddRow>();
	if (!row) {
		throw notFound("This map add no longer exists");
	}
	return row;
}

/** The job works on it, or a step or a server still needs somebody. */
const NOT_THROUGH: Record<string, unknown>[] = [
	{ open: true },
	{ "servers.state": { $in: ["failed", "waiting"] } },
	...MAP_ADD_STEPS.map((step) => ({
		[`steps.${step}.state`]: { $nin: ["done", "skipped"] },
	})),
];

/**
 * GET /map-adds. An upload nobody finished goes with its parts. One that is not
 * through stays in the list however many newer ones there are: Retry is there.
 */
export async function listMapAdds(viewer: StaffActor): Promise<MapAddList> {
	const kept = new Date(Date.now() - MAP_PARTS_KEPT_DAYS * DAY_MS);
	const listed = {
		$or: [{ requestedAt: { $ne: null } }, { createdAt: { $gt: kept } }],
	};
	const newest = (part: Record<string, unknown>, max: number) =>
		MapAddModel.find({ $and: [listed, part] })
			.sort({ createdAt: -1 })
			.limit(max)
			.lean<MapAddRow[]>();
	const [open, done, total] = await Promise.all([
		newest({ $or: NOT_THROUGH }, OPEN_SHOWN),
		newest({ $nor: NOT_THROUGH }, DONE_SHOWN),
		MapAddModel.countDocuments(listed),
	]);
	const rows = [...open, ...done].sort(
		(a, b) => b.createdAt.getTime() - a.createdAt.getTime()
	);
	return {
		items: rows.map((row) => toView(row, viewer)),
		storageReady: storageReady(),
		total,
		uploadsReady: uploadsReady(),
	};
}

async function itemOf(id: string): Promise<WorkshopItem> {
	try {
		return await mapAddTargets().workshopItem(id);
	} catch (error) {
		if (error instanceof MapAddRefused) {
			throw badRequest(error.message);
		}
		throw refuse(
			STEAM_UNAVAILABLE,
			"Steam does not answer right now. Try again in a moment."
		);
	}
}

/**
 * The map name of the item's file: "" when Steam has cut too much off it, and
 * the one in the title only when Steam does not answer in time.
 */
async function fileMapName({ manifestId, map }: WorkshopItem): Promise<string> {
	const name = mapAddTargets()
		.workshopFileName(manifestId)
		.then((file) => mapNameOfFile(file, map))
		.catch(() => map);
	return await Promise.race([name, sleep(FILE_NAME_WAIT_MS, map)]);
}

/** GET /map-adds/workshop: what a link or an id is, before it is added. */
export async function workshopMapOf(text: string): Promise<WorkshopMap> {
	const id = workshopIdOf(text);
	if (!id) {
		throw badRequest(
			"This is not a Steam Workshop link or id. Copy the address of the map's page"
		);
	}
	const item = await itemOf(id);
	const { pictureUrl, size, title } = item;
	return { id, map: await fileMapName(item), pictureUrl, size, title };
}

/** Said before anything is sent; the job looks again before it stores. */
async function assertNameFree(map: string): Promise<void> {
	const reserved = reservedName(map);
	if (reserved) {
		throw refuse(MAP_NAME_TAKEN, reserved);
	}
	if (await MapAddModel.exists({ map, open: true })) {
		throw refuse(
			MAP_ADD_RUNNING,
			`${map} is being added right now. Wait until that is done.`
		);
	}
	// On FastDL already, or nobody can tell now: the job compares the files.
	const free =
		storageReady() &&
		(await fastdlBucket()
			.find(fastdlKey(`maps/${map}.bsp`))
			.then(
				(found) => found === null,
				() => false
			));
	const taken = free ? await nameInUse(map) : null;
	if (taken) {
		throw refuse(MAP_NAME_TAKEN, taken);
	}
}

interface Content {
	files: MapAddFile[];
	map: string;
	title: string;
	workshopId: string | null;
}

async function contentOf(input: NewMapAdd): Promise<Content> {
	if (input.source === "upload") {
		const plan = planMapFiles(input.files);
		if (plan.problem !== null) {
			throw badRequest(plan.problem);
		}
		if (!uploadsReady()) {
			throw refuse(
				UPLOADS_CLOSED,
				"There is no place to keep uploaded files yet. Ask an owner to set up the storage."
			);
		}
		return { files: plan.files, map: plan.map, title: "", workshopId: null };
	}
	const map = input.map.trim().toLowerCase();
	const problem = mapNameProblem(map);
	if (problem) {
		throw badRequest(problem);
	}
	const id = workshopIdOf(input.workshopId);
	if (!id) {
		throw badRequest("This is not a Steam Workshop id");
	}
	const { size, title } = await itemOf(id);
	return {
		files: [{ kind: "bsp", name: `${map}.bsp`, size }],
		map,
		title,
		workshopId: id,
	};
}

const placesText = (places: MapAddPlaces, reach: MapReach): string =>
	`${countOf(places.poolIds.length, "pool")} and ${countOf(reach.serverIds.length, "server")}`;

/**
 * POST /map-adds. A Workshop map starts at once; an upload starts when its
 * files are here (`startMapAdd`).
 */
export async function createMapAdd(
	input: NewMapAdd,
	actor: StaffActor
): Promise<MapAdd> {
	const content = await contentOf(input);
	const places: MapAddPlaces = {
		poolIds: [...new Set(input.poolIds)],
		serverIds: [...new Set(input.serverIds)],
		templateIds: [...new Set(input.templateIds)],
	};
	await assertPlacesExist(places);
	const reach = await reachOf(places);
	await assertServersWithinScope(actor, reach.serverIds);
	const missions = content.files.filter(({ kind }) => kind === "pop").length;
	if (missions > 0 && reach.missionTargets.length === 0) {
		throw badRequest(
			"Pick where the missions play: a server, a template, or a pool that a server plays"
		);
	}
	await assertNameFree(content.map);

	const from = content.workshopId
		? `Steam Workshop item ${content.workshopId}`
		: content.files.map(({ name }) => name).join(", ");
	const row = await withTransaction(async (session) => {
		const [created] = await MapAddModel.create(
			[
				{
					...content,
					...places,
					actor: {
						id: String(actor.id),
						name: actor.name,
						steamId: actor.steamId ?? null,
					},
					open: input.source === "workshop",
					requestedAt: input.source === "workshop" ? new Date() : null,
					servers: reach.askIds.map((serverId) => ({
						serverId: new mongoose.Types.ObjectId(serverId),
					})),
					source: input.source,
				},
			],
			{ session }
		);
		await logStaffAction(
			actor,
			`adds map ${content.map} (${from}) to ${placesText(places, reach)}`,
			{ session }
		);
		return created;
	});
	return toView(await rowOf(String(row?._id)), actor);
}

/** POST /map-uploads/part: one part; sent again it replaces itself. */
export async function addMapPart(
	{ addId, file: name, part }: { addId: string; file: string; part: number },
	bytes: Uint8Array,
	actor: StaffActor
): Promise<{ got: number[] }> {
	const row = await rowOf(addId);
	const file = row.files.find((entry) => entry.name === name);
	if (!file || row.source !== "upload") {
		throw notFound("This add has no such file");
	}
	if (row.actor.id !== String(actor.id)) {
		throw forbidden(`${row.actor.name} is uploading this map`);
	}
	const started = () =>
		refuse(MAP_ADD_STARTED, "This add has started. Add the map again.");
	if (row.requestedAt) {
		throw started();
	}
	const size = partSize(file.size, part);
	if (size === 0) {
		throw badRequest(`${name} has no part ${part}`);
	}
	if (bytes.length !== size) {
		throw badRequest(
			`Part ${part} of ${name} has ${bytes.length} bytes instead of ${size}`
		);
	}
	if (!uploadsReady()) {
		throw refuse(UPLOADS_CLOSED, "There is no place to keep uploaded files");
	}
	await putPart(addId, name, part, bytes);
	const next = await MapAddModel.findOneAndUpdate(
		{ _id: row._id, "files.name": name, requestedAt: null },
		{ $addToSet: { "files.$.got": part } },
		{ returnDocument: "after" }
	).lean<MapAddRow>();
	if (!next) {
		// Started in the meantime, or removed: that one says so itself.
		await rowOf(addId);
		throw started();
	}
	const got = next.files.find((entry) => entry.name === name)?.got ?? [];
	return { got: got.toSorted((a, b) => a - b) };
}

/** The servers of the add, and what its places reach by now. */
async function assertMayTouch(row: MapAddRow, actor: StaffActor) {
	const { serverIds } = await reachOf(placesOf(row));
	await assertServersWithinScope(actor, [
		...new Set([
			...serverIds,
			...row.servers.map((server) => String(server.serverId)),
		]),
	]);
}

/** POST /map-adds/:id/start: every part is here. Asked twice, it starts once. */
export async function startMapAdd(
	id: string,
	actor: StaffActor
): Promise<MapAdd> {
	const row = await rowOf(id);
	await assertMayTouch(row, actor);
	if (row.requestedAt) {
		return toView(row, actor);
	}
	const missing = row.files.find((file) => !isWhole(file));
	if (missing) {
		throw refuse(
			MAP_PARTS_MISSING,
			`${missing.name} is not completely uploaded yet`
		);
	}
	await assertNameFree(row.map);
	await MapAddModel.updateOne(
		{ _id: row._id, requestedAt: null },
		{ $set: { attempts: 0, open: true, requestedAt: new Date() } }
	);
	return toView(await rowOf(id), actor);
}

/**
 * POST /map-adds/:id/retry: what failed or waits is due again now; steps and
 * servers that are done stay done. A server that was offline is asked again.
 */
export async function retryMapAdd(
	id: string,
	actor: StaffActor
): Promise<MapAdd> {
	const row = await rowOf(id);
	await assertMayTouch(row, actor);
	if (!isStuck(row)) {
		throw refuse(NOTHING_TO_RETRY, "No step or server of this map failed.");
	}
	const steps = Object.fromEntries(
		MAP_ADD_STEPS.filter((step) => !isSettled(row.steps[step].state)).map(
			(step) => [`steps.${step}`, { at: null, message: "", state: "pending" }]
		)
	);
	const servers = row.servers.map((server) =>
		server.state === "done"
			? server
			: {
					commandId: null,
					message: "",
					serverId: new mongoose.Types.ObjectId(String(server.serverId)),
					state: "pending",
					tries: 0,
				}
	);
	await withTransaction(async (session) => {
		const { matchedCount } = await MapAddModel.updateOne(
			{ _id: row._id, requestedAt: row.requestedAt },
			{
				$set: {
					...steps,
					attempts: 0,
					open: true,
					requestedAt: new Date(),
					servers,
				},
			},
			{ session }
		);
		// Somebody else pressed Retry a moment ago: that one counts.
		if (matchedCount > 0) {
			await logStaffAction(actor, `retries adding map ${row.map} (${id})`, {
				session,
			});
		}
	});
	return toView(await rowOf(id), actor);
}

/**
 * DELETE /map-adds/:id: an add that is not finished stops and leaves the list.
 * A run that works on it finds no row and stops writing (`Superseded`). What
 * it did already stays: nothing on FastDL, in a pool or on a server is undone.
 */
export async function removeMapAdd(
	id: string,
	actor: StaffActor
): Promise<void> {
	const row = await rowOf(id);
	await assertMayTouch(row, actor);
	if (MAP_ADD_STEPS.every((step) => isSettled(row.steps[step].state))) {
		throw refuse(
			MAP_ADD_DONE,
			`${row.map} is added. To stop playing it, take it out of its pools.`
		);
	}
	await withTransaction(async (session) => {
		const { deletedCount } = await MapAddModel.deleteOne(
			{ _id: row._id },
			{ session }
		);
		// Somebody else removed it a moment ago: they are in the log.
		if (deletedCount > 0) {
			await logStaffAction(actor, `stops adding map ${row.map} (${id})`, {
				session,
			});
		}
	});
	// What cannot be deleted now, the bucket deletes after a week.
	await removeParts(id, row.files).catch(() => null);
}
