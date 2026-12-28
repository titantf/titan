// Maps the owner and co-admins of a sponsored server upload
// (titantf/titan#672). A file waits in the private bucket, in the same parts
// as a map of staff (../map-adds/parts); nobody outside staff can read it.
// Handed in, the `map-adds` job reads every byte (./map-check) and staff
// decide (./map-review). Every routine takes the caller's rights from ./access,
// so it only ever touches uploads of that one server and that owner's time.
import {
	isOpenSponsoredMap,
	planSponsoredMap,
	SPONSORED_MAPS_OPEN_MAX,
	type SponsoredMap,
	type SponsoredMapList,
	type SponsoredMapRollout,
} from "@hype/contracts/sponsored-map-uploads";
import {
	MAP_ADD_STEPS,
	type NewMapFile,
	partSize,
} from "@hype/contracts/staff-map-adds";
import {
	MapAddModel,
	type MapAddRow,
	SponsoredMapUploadModel,
	type SponsoredMapUploadRow,
	SponsoredServerModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, forbidden, notFound } from "../../../lib/errors";
import type { StaffActor } from "../../admin/logs";
import { bspProblem, navProblem } from "../map-adds/check";
import { isWhole, putPart, removeParts } from "../map-adds/parts";
import { isSettled } from "../map-adds/run";
import { MAP_PARTS_MISSING } from "../map-adds/staff";
import { storageReady, uploadsReady } from "../map-adds/targets";
import type { SponsoredAccess } from "./access";
import type { SponsorLog } from "./changes";
import {
	assertMapNameFree,
	assertMapsOpen,
	assertNotUploadedYet,
	openSince,
	openUploads,
	refusal,
	SPONSORED_MAP_SENT,
	SPONSORED_MAPS_FULL,
	shownState,
} from "./map-shared";

const SHOWN = 20;

/** The uploads of this server since this owner's time began. */
const ofServer = ({ server, startedAt }: SponsoredAccess) => ({
	createdAt: { $gte: startedAt },
	serverId: server._id,
});

/** How far an approved map is on the server, from the add staff started. */
function rolloutOf(
	add: MapAddRow | undefined,
	serverId: string
): SponsoredMapRollout {
	if (!add) {
		return "stopped";
	}
	const here = add.servers.find((entry) => String(entry.serverId) === serverId);
	if (here?.state === "done") {
		return "done";
	}
	if (add.open) {
		return "adding";
	}
	if (!MAP_ADD_STEPS.every((step) => isSettled(add.steps[step].state))) {
		return "stuck";
	}
	return here?.state === "offline" ? "later" : "done";
}

const toView = (
	row: SponsoredMapUploadRow,
	add: MapAddRow | undefined,
	callerId: string
): SponsoredMap => {
	const state = shownState(row);
	return {
		createdAt: row.createdAt.toISOString(),
		decidedAt: row.decidedAt?.toISOString() ?? null,
		files: row.files.map(({ kind, name, size }) => ({ kind, name, size })),
		id: String(row._id),
		map: row.map,
		reason: row.reason,
		rollout: state === "approved" ? rolloutOf(add, String(row.serverId)) : null,
		state,
		submittedAt: row.submittedAt?.toISOString() ?? null,
		upload:
			state === "uploading"
				? {
						mine: row.uploader.id === callerId,
						parts: row.files.map(({ got, name }) => ({
							file: name,
							got: got.toSorted((a, b) => a - b),
						})),
					}
				: null,
		uploadedBy: row.uploader.name,
	};
};

/** GET /sponsored/:id/maps. An upload nobody finished leaves the list. */
export async function sponsoredMaps(
	access: SponsoredAccess,
	callerId: string
): Promise<SponsoredMapList> {
	const rows = await SponsoredMapUploadModel.find({
		...ofServer(access),
		$or: [{ state: { $ne: "uploading" } }, { createdAt: { $gt: openSince() } }],
	})
		.sort({ createdAt: -1 })
		.limit(SHOWN)
		.lean<SponsoredMapUploadRow[]>();
	const approved = rows.filter((row) => row.state === "approved");
	const adds =
		approved.length === 0
			? []
			: await MapAddModel.find({
					_id: { $in: approved.map((row) => row._id) },
				}).lean<MapAddRow[]>();
	const byId = new Map(adds.map((add) => [String(add._id), add]));
	return {
		items: rows.map((row) => toView(row, byId.get(String(row._id)), callerId)),
		ready: uploadsReady() && storageReady(),
	};
}

async function uploadOf(
	access: SponsoredAccess,
	uploadId: string
): Promise<SponsoredMapUploadRow> {
	const row = await SponsoredMapUploadModel.findOne({
		...ofServer(access),
		_id: uploadId,
	}).lean<SponsoredMapUploadRow>();
	if (!row) {
		throw notFound("This map is no longer in the list");
	}
	return row;
}

/** POST /sponsored/:id/maps: which files come; nothing is sent yet. */
export async function createSponsoredMap(
	access: SponsoredAccess,
	files: readonly NewMapFile[],
	uploader: StaffActor,
	log: SponsorLog
): Promise<SponsoredMap> {
	const plan = planSponsoredMap(files);
	if (plan.problem !== null) {
		throw badRequest(plan.problem);
	}
	await assertMapNameFree(plan.map);
	await assertNotUploadedYet(plan.map, access);
	const created = await withTransaction(async (session) => {
		// A write on the sponsor's row: two uploads at the same moment cannot
		// both be the last one allowed, and a sponsor that just ended gets none.
		const { matchedCount } = await SponsoredServerModel.updateOne(
			{
				active: true,
				gameServerId: access.server._id,
				userId: access.ownerId,
			},
			{ $set: { updatedAt: new Date() } },
			{ session }
		);
		if (matchedCount === 0) {
			throw notFound("Server not found");
		}
		const open = await SponsoredMapUploadModel.countDocuments({
			...openUploads(),
			// Not those an owner before this one left behind.
			createdAt: { $gt: openSince(), $gte: access.startedAt },
			serverId: access.server._id,
		}).session(session);
		if (open >= SPONSORED_MAPS_OPEN_MAX) {
			throw refusal(
				SPONSORED_MAPS_FULL,
				`${SPONSORED_MAPS_OPEN_MAX} maps of this server are open already. Wait for staff, or delete one.`
			);
		}
		const [row] = await SponsoredMapUploadModel.create(
			[
				{
					files: plan.files,
					map: plan.map,
					serverId: access.server._id,
					uploader: {
						id: String(uploader.id),
						name: uploader.name,
						role: access.role,
						steamId: uploader.steamId ?? "",
					},
				},
			],
			{ session }
		);
		await log(
			`started to upload the map ${plan.map} (${plan.files.map(({ name }) => name).join(", ")})`,
			session
		);
		return row;
	});
	const row = await uploadOf(access, String(created?._id));
	return toView(row, undefined, String(uploader.id));
}

const sent = () =>
	refusal(SPONSORED_MAP_SENT, "This map was handed in already.");

/** POST /sponsored/map-part: one part; sent again it replaces itself. */
export async function addSponsoredMapPart(
	access: SponsoredAccess,
	{
		file: name,
		part,
		uploadId,
	}: { file: string; part: number; uploadId: string },
	bytes: Uint8Array,
	callerId: string
): Promise<{ got: number[] }> {
	const row = await uploadOf(access, uploadId);
	const file = row.files.find((entry) => entry.name === name);
	if (!file) {
		throw notFound("This map has no such file");
	}
	if (row.uploader.id !== callerId) {
		throw forbidden(`${row.uploader.name} is uploading this map`);
	}
	if (shownState(row) !== "uploading") {
		throw sent();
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
	// Said at once, not after the whole file: the job looks again at the end.
	if (part === 0) {
		const problem =
			file.kind === "bsp" ? bspProblem(bytes, file.size) : navProblem(bytes);
		if (problem) {
			throw badRequest(`${name} ${problem}`);
		}
	}
	assertMapsOpen();
	await putPart(uploadId, name, part, bytes);
	const next = await SponsoredMapUploadModel.findOneAndUpdate(
		{ _id: row._id, "files.name": name, state: "uploading" },
		{ $addToSet: { "files.$.got": part } },
		{ returnDocument: "after" }
	).lean<SponsoredMapUploadRow>();
	if (!next) {
		// Handed in in the meantime, or deleted: that one says so itself.
		await uploadOf(access, uploadId);
		throw sent();
	}
	const got = next.files.find((entry) => entry.name === name)?.got ?? [];
	return { got: got.toSorted((a, b) => a - b) };
}

/**
 * POST /sponsored/:id/maps/:uploadId/submit: every part is here. Asked twice,
 * it is handed in once. From here on no part can change.
 */
export async function submitSponsoredMap(
	access: SponsoredAccess,
	uploadId: string,
	callerId: string,
	log: SponsorLog
): Promise<SponsoredMap> {
	const row = await uploadOf(access, uploadId);
	if (row.state === "uploading") {
		if (shownState(row) === "expired") {
			throw notFound("This upload is too old. Add the map again.");
		}
		const missing = row.files.find((file) => !isWhole(file));
		if (missing) {
			throw refusal(
				MAP_PARTS_MISSING,
				`${missing.name} is not completely uploaded yet`
			);
		}
		await assertMapNameFree(row.map);
		await withTransaction(async (session) => {
			const { modifiedCount } = await SponsoredMapUploadModel.updateOne(
				{ _id: row._id, state: "uploading" },
				{ $set: { state: "checking", submittedAt: new Date() } },
				{ session }
			);
			if (modifiedCount > 0) {
				await log(`sent the map ${row.map} to staff`, session);
			}
		});
	}
	const now = await uploadOf(access, uploadId);
	const add =
		now.state === "approved"
			? await MapAddModel.findById(now._id).lean<MapAddRow>()
			: null;
	return toView(now, add ?? undefined, callerId);
}

/** DELETE /sponsored/:id/maps/:uploadId: until staff decided. */
export async function withdrawSponsoredMap(
	access: SponsoredAccess,
	uploadId: string,
	log: SponsorLog
): Promise<void> {
	const row = await uploadOf(access, uploadId);
	const decided = () =>
		refusal(SPONSORED_MAP_SENT, "Staff have decided on this map already.");
	if (!isOpenSponsoredMap(row.state)) {
		throw decided();
	}
	await withTransaction(async (session) => {
		const { deletedCount } = await SponsoredMapUploadModel.deleteOne(
			{ _id: row._id, state: { $nin: ["approved", "refused"] } },
			{ session }
		);
		if (deletedCount > 0) {
			await log(`deleted the uploaded map ${row.map}`, session);
			return;
		}
		// Deleted twice is deleted; decided a moment ago is not.
		if (
			await SponsoredMapUploadModel.exists({ _id: row._id }).session(session)
		) {
			throw decided();
		}
	});
	// What cannot be deleted now, the bucket deletes after a week.
	await removeParts(uploadId, row.files).catch(() => null);
}
