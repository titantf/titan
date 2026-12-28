// Staff decide on the maps sponsors uploaded (titantf/titan#672). Approved, a
// map becomes an add of staff (../map-adds) with the same id and the checked
// SHA-256: the job then puts it on FastDL and the servers as any other map.
// The answer, the add, the log row and the uploader's notification are one
// transaction, so a map is decided once and never added twice.
import {
	isOpenSponsoredMap,
	type SponsoredMapReview,
	type SponsoredMapReviewList,
} from "@hype/contracts/sponsored-map-uploads";
import type { MapAddPlaces } from "@hype/contracts/staff-map-adds";
import {
	GameServerModel,
	MapAddModel,
	mongoose,
	SponsoredMapUploadModel,
	type SponsoredMapUploadRow,
	SponsoredServerModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notFound } from "../../../lib/errors";
import { logStaffAction, type StaffActor } from "../../admin/logs";
import { assertServersWithinScope } from "../../admin/server-scope";
import { STAFF_PLACE_FIELDS, staffPlace } from "../format";
import { readFile, removeParts } from "../map-adds/parts";
import { assertPlacesExist, reachOf } from "../map-adds/places";
import { countOf } from "../map-adds/step";
import { type SponsoredPlaceRow, sponsoredServersOf } from "./access";
import {
	assertMapNameFree,
	openSince,
	openUploads,
	refusal,
	SPONSOR_ENDED,
	SPONSORED_MAP_NOT_WAITING,
	shownState,
	tellUploader,
} from "./map-shared";

const OPEN_SHOWN = 100;
const DECIDED_SHOWN = 20;

const targetOf = (serverId: string) => ({ target: `sponsored:${serverId}` });

const toReview = (
	row: SponsoredMapUploadRow,
	server: SponsoredPlaceRow | undefined
): SponsoredMapReview => ({
	decidedAt: row.decidedAt?.toISOString() ?? null,
	decidedBy: row.decidedBy?.name ?? "",
	files: row.files.map(({ kind, name, size }) => ({ kind, name, size })),
	id: String(row._id),
	map: row.map,
	reason: row.reason,
	server: server ? { ...staffPlace(server), id: String(server._id) } : null,
	state: shownState(row),
	submittedAt: row.submittedAt?.toISOString() ?? null,
	uploadedBy: {
		name: row.uploader.name,
		role: row.uploader.role,
		steamId: row.uploader.steamId,
	},
});

async function withServers(
	rows: readonly SponsoredMapUploadRow[]
): Promise<SponsoredMapReview[]> {
	const servers =
		rows.length === 0
			? []
			: await GameServerModel.find({
					_id: { $in: rows.map((row) => row.serverId) },
				})
					.select(STAFF_PLACE_FIELDS)
					.lean<SponsoredPlaceRow[]>();
	const byId = new Map(servers.map((server) => [String(server._id), server]));
	return rows.map((row) => toReview(row, byId.get(String(row.serverId))));
}

/** GET /admin/sponsored-maps. */
export async function sponsoredMapReviews(): Promise<SponsoredMapReviewList> {
	const [open, decided] = await Promise.all([
		SponsoredMapUploadModel.find({
			...openUploads(),
			submittedAt: { $ne: null },
		})
			.sort({ submittedAt: 1 })
			.limit(OPEN_SHOWN)
			.lean<SponsoredMapUploadRow[]>(),
		SponsoredMapUploadModel.find({ state: { $in: ["approved", "refused"] } })
			.sort({ decidedAt: -1 })
			.limit(DECIDED_SHOWN)
			.lean<SponsoredMapUploadRow[]>(),
	]);
	return { items: await withServers([...open, ...decided]) };
}

async function rowOf(id: string): Promise<SponsoredMapUploadRow> {
	const row =
		await SponsoredMapUploadModel.findById(id).lean<SponsoredMapUploadRow>();
	// One that is still being uploaded is not for staff yet.
	if (!row || row.state === "uploading") {
		throw notFound("This map is no longer in the list");
	}
	return row;
}

const reviewOf = async (id: string): Promise<SponsoredMapReview> => {
	const [review] = await withServers([await rowOf(id)]);
	if (!review) {
		throw notFound("This map is no longer in the list");
	}
	return review;
};

const notWaiting = (row: SponsoredMapUploadRow) => {
	const state = shownState(row);
	if (state === "checking") {
		return refusal(
			SPONSORED_MAP_NOT_WAITING,
			"The files are being checked. Try again in a few minutes."
		);
	}
	return refusal(
		SPONSORED_MAP_NOT_WAITING,
		state === "expired"
			? `The files of ${row.map} are too old. It has to be uploaded again.`
			: `${row.map} is ${state} already.`
	);
};

const alreadyDecided = () =>
	refusal(
		SPONSORED_MAP_NOT_WAITING,
		"Somebody decided on this map, or deleted it, a moment ago."
	);

/** The owner whose panel the map came from still has the server. */
async function assertStillSponsored(row: SponsoredMapUploadRow): Promise<void> {
	const serverId = String(row.serverId);
	const sponsor = await SponsoredServerModel.findOne({
		active: true,
		gameServerId: row.serverId,
	})
		.select({ userId: 1 })
		.lean();
	const [access] = sponsor
		? await sponsoredServersOf(
				{ id: String(sponsor.userId), steamId: null },
				serverId
			)
		: [];
	if (!access || row.createdAt < access.startedAt) {
		throw refusal(
			SPONSOR_ENDED,
			"This server is not sponsored by that owner any more. Refuse the map instead."
		);
	}
}

/** POST /admin/sponsored-maps/:id/approve. `picked` adds more places. */
export async function approveSponsoredMap(
	id: string,
	picked: MapAddPlaces,
	actor: StaffActor
): Promise<SponsoredMapReview> {
	const row = await rowOf(id);
	if (shownState(row) !== "waiting" || row.files.some((f) => !f.sha256)) {
		throw notWaiting(row);
	}
	await assertStillSponsored(row);
	const places: MapAddPlaces = {
		poolIds: [...new Set(picked.poolIds)],
		serverIds: [...new Set([String(row.serverId), ...picked.serverIds])],
		templateIds: [...new Set(picked.templateIds)],
	};
	await assertPlacesExist(places);
	const reach = await reachOf(places);
	await assertServersWithinScope(actor, reach.serverIds);
	await assertMapNameFree(row.map);
	const now = new Date();
	await withTransaction(async (session) => {
		const { modifiedCount } = await SponsoredMapUploadModel.updateOne(
			{ _id: row._id, createdAt: { $gt: openSince() }, state: "waiting" },
			{
				$set: {
					decidedAt: now,
					decidedBy: { id: String(actor.id), name: actor.name },
					state: "approved",
				},
			},
			{ session }
		);
		if (modifiedCount === 0) {
			throw alreadyDecided();
		}
		await MapAddModel.create(
			[
				{
					...places,
					// The same id: the parts stay where they are, and there is one add.
					_id: row._id,
					actor: {
						id: String(actor.id),
						name: actor.name,
						steamId: actor.steamId ?? null,
					},
					files: row.files,
					map: row.map,
					open: true,
					requestedAt: now,
					servers: reach.askIds.map((serverId) => ({
						serverId: new mongoose.Types.ObjectId(serverId),
					})),
					source: "upload",
				},
			],
			{ session }
		);
		await logStaffAction(
			actor,
			`approves map ${row.map} of ${row.uploader.name} for ${countOf(reach.serverIds.length, "server")} and ${countOf(places.poolIds.length, "pool")}`,
			{ on: targetOf(String(row.serverId)), session }
		);
		await tellUploader(
			row,
			"Your map was approved",
			`${row.map} is on its way to your server.`,
			session
		);
	});
	return await reviewOf(id);
}

/** POST /admin/sponsored-maps/:id/refuse. The uploader reads the reason. */
export async function refuseSponsoredMap(
	id: string,
	reason: string,
	actor: StaffActor
): Promise<SponsoredMapReview> {
	const row = await rowOf(id);
	if (!isOpenSponsoredMap(shownState(row))) {
		throw notWaiting(row);
	}
	await assertServersWithinScope(actor, [String(row.serverId)]);
	await withTransaction(async (session) => {
		const { modifiedCount } = await SponsoredMapUploadModel.updateOne(
			{ _id: row._id, state: { $in: ["checking", "waiting"] } },
			{
				$set: {
					decidedAt: new Date(),
					decidedBy: { id: String(actor.id), name: actor.name },
					reason,
					state: "refused",
				},
			},
			{ session }
		);
		if (modifiedCount === 0) {
			throw alreadyDecided();
		}
		await logStaffAction(
			actor,
			`refuses map ${row.map} of ${row.uploader.name}: ${reason}`,
			{ on: targetOf(String(row.serverId)), session }
		);
		await tellUploader(
			row,
			"Your map was refused",
			`${row.map}: ${reason}`,
			session
		);
	});
	// What cannot be deleted now, the bucket deletes after a week.
	await removeParts(id, row.files).catch(() => null);
	return await reviewOf(id);
}

export interface SponsoredMapDownload {
	body: ReadableStream<Uint8Array>;
	name: string;
	size: number;
}

/**
 * GET /admin/sponsored-maps/:id/files/:name: the file as it was uploaded, to
 * look at before the answer. Only a map that waits: later its parts are gone.
 */
export async function sponsoredMapFile(
	id: string,
	name: string,
	actor: StaffActor
): Promise<SponsoredMapDownload> {
	const row = await rowOf(id);
	const file = row.files.find((entry) => entry.name === name);
	if (!file) {
		throw notFound("This map has no such file");
	}
	if (shownState(row) !== "waiting") {
		throw notWaiting(row);
	}
	await assertServersWithinScope(actor, [String(row.serverId)]);
	await logStaffAction(
		actor,
		`downloads ${file.name}, uploaded by ${row.uploader.name}`,
		{ on: targetOf(String(row.serverId)) }
	);
	const bytes = readFile(id, file);
	return {
		body: new ReadableStream<Uint8Array>({
			async cancel() {
				await bytes.return(undefined);
			},
			async pull(controller) {
				const next = await bytes.next();
				if (next.done) {
					controller.close();
				} else {
					controller.enqueue(next.value);
				}
			},
		}),
		name: file.name,
		size: file.size,
	};
}
