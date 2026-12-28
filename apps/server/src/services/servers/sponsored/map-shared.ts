// What the parts of a sponsor's map upload share (titantf/titan#672): when an
// upload closes, whether its name is free, the refusals, and the notification
// of the uploader. The owner's side: ./map-uploads; the file check:
// ./map-check; the answer of staff: ./map-review.
import {
	SPONSORED_MAP_OPEN_DAYS,
	SPONSORED_MAP_OPEN_STATES,
	type SponsoredMapShownState,
} from "@hype/contracts/sponsored-map-uploads";
import {
	MapAddModel,
	type mongoose,
	SponsoredMapUploadModel,
	type SponsoredMapUploadRow,
} from "@hype/db";

import { HttpError } from "../../../lib/errors";
import { notifyUser } from "../../workshop/common";
import { fastdlKey } from "../../workshop/publish/targets";
import { nameInUse, reservedName } from "../map-adds/names";
import {
	MAP_ADD_RUNNING,
	MAP_NAME_TAKEN,
	UPLOADS_CLOSED,
} from "../map-adds/staff";
import { fastdlBucket, storageReady, uploadsReady } from "../map-adds/targets";
import type { SponsoredAccess } from "./access";

const DAY_MS = 86_400_000;

export const SPONSORED_MAPS_FULL = {
	code: "SPONSORED_MAPS_FULL",
	description: "As many maps of this server as allowed are open already",
	status: 409,
};
export const SPONSORED_MAP_SENT = {
	code: "SPONSORED_MAP_SENT",
	description:
		"The map was handed in or decided, so its files stay as they are",
	status: 409,
};
export const SPONSORED_MAP_NOT_WAITING = {
	code: "SPONSORED_MAP_NOT_WAITING",
	description: "The map does not wait for staff: decided, or not checked yet",
	status: 409,
};
export const SPONSOR_ENDED = {
	code: "SPONSOR_ENDED",
	description: "The server is not sponsored by this owner any more",
	status: 409,
};

export const refusal = (
	{ code, status }: { code: string; status: number },
	text: string
) => new HttpError(status as 409 | 503, code, text);

/** Uploads made before this moment are closed: their files are going. */
export const openSince = (now = Date.now()): Date =>
	new Date(now - SPONSORED_MAP_OPEN_DAYS * DAY_MS);

/** Matches uploads nobody has decided on yet. */
export const openUploads = () => ({
	createdAt: { $gt: openSince() },
	state: { $in: [...SPONSORED_MAP_OPEN_STATES] },
});

export const shownState = ({
	createdAt,
	state,
}: SponsoredMapUploadRow): SponsoredMapShownState =>
	state !== "approved" && state !== "refused" && createdAt <= openSince()
		? "expired"
		: state;

/** The answer about a map, from the file check or from staff. */
export const tellUploader = (
	row: SponsoredMapUploadRow,
	title: string,
	message: string,
	session: mongoose.ClientSession
) =>
	notifyUser(
		row.uploader.id,
		{
			message,
			payload: { href: `/servers/sponsored/manage/${String(row.serverId)}` },
			title,
			type: "servers.sponsored-map",
		},
		session
	);

/** 503 while maps cannot be taken: they need both storages. */
export function assertMapsOpen(): void {
	if (!(uploadsReady() && storageReady())) {
		throw refusal(
			UPLOADS_CLOSED,
			"Maps cannot be uploaded right now. Try again later."
		);
	}
}

/**
 * Refuses a name any server may have already: a server never downloads a map
 * it has, so the new file would never get there. Stricter than for staff
 * (map-adds/staff): a name on FastDL is taken whatever the file is, and
 * a storage that does not answer refuses too.
 */
export async function assertMapNameFree(map: string): Promise<void> {
	assertMapsOpen();
	const reserved = reservedName(map);
	if (reserved) {
		throw refusal(MAP_NAME_TAKEN, reserved);
	}
	if (await MapAddModel.exists({ map, open: true })) {
		throw refusal(
			MAP_ADD_RUNNING,
			`Another map called ${map} is being added right now. Give this file another name.`
		);
	}
	const onFastdl = await fastdlBucket()
		.find(fastdlKey(`maps/${map}.bsp`))
		.then(
			(found) => found !== null,
			() => null
		);
	if (onFastdl === null) {
		throw refusal(
			UPLOADS_CLOSED,
			"The map storage does not answer right now. Try again in a moment."
		);
	}
	if (onFastdl || (await nameInUse(map))) {
		throw refusal(
			MAP_NAME_TAKEN,
			`Our servers already have a map called ${map}. Give this file another name.`
		);
	}
}

/**
 * Refuses a name another open upload has. Not one an owner before this one left
 * on this server: staff cannot approve it any more, and the list does not show it.
 */
export async function assertNotUploadedYet(
	map: string,
	{ server, startedAt }: Pick<SponsoredAccess, "server" | "startedAt">,
	ownId?: string
): Promise<void> {
	const other = await SponsoredMapUploadModel.findOne({
		...openUploads(),
		...(ownId ? { _id: { $ne: ownId } } : {}),
		$nor: [{ createdAt: { $lt: startedAt }, serverId: server._id }],
		map,
	})
		.select({ serverId: 1 })
		.lean();
	if (other) {
		throw refusal(
			MAP_NAME_TAKEN,
			String(other.serverId) === String(server._id)
				? `${map} is in your list already. Go on with that one, or delete it first.`
				: `Somebody else is adding a map called ${map}. Give this file another name.`
		);
	}
}
