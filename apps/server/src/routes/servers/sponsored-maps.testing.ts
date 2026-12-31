// What the suites of sponsors' maps share (./sponsored-maps.test,
// ./admin/sponsored-maps.test; titantf/titan#672): the panel's router with
// somebody signed in, a sponsored server, and an upload as the page does it.
// The storages are in memory. Import it first, as the harness it builds on.
import type {
	SponsoredMap,
	SponsoredMapList,
	SponsoredMapReview,
	SponsoredMapReviewList,
} from "@hype/contracts/sponsored-map-uploads";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	fakeBsp,
	fakeTargets,
} from "../../services/servers/map-adds/fakes.testing";
import {
	buildApp,
	db,
	errorCode,
	freshData,
	PLAYER_ID,
	PLAYER_STEAM,
	STAFF_ID,
	STAFF_STEAM,
	send,
} from "./admin/maps-commands.testing";

const { onError } = await import("../../lib/http");
const { sponsoredRoutes } = await import("./sponsored");
const { setMapAddTargets } = await import(
	"../../services/servers/map-adds/targets"
);
const { runMapAdds } = await import("../../services/servers/map-adds/run");
const { checkSponsoredMaps } = await import(
	"../../services/servers/sponsored/map-check"
);

export const MAP = "koth_mine_b1";
export const FILE = `${MAP}.bsp`;
export const SIZE = 2048;
export const REVIEWS = "/admin/sponsored-maps";

const FRIEND_ID = new db.mongoose.Types.ObjectId();
export const FRIEND_STEAM = "76561198000000077";

function appOf(id: unknown, steamId: string, name: string, role = "user") {
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		c.set("user", { id: String(id), name, role } as unknown as NonNullable<
			AppEnv["Variables"]["user"]
		>);
		c.set("profile", {
			_id: new db.mongoose.Types.ObjectId(),
			name,
			steamId,
			userId: id,
		} as unknown as NonNullable<AppEnv["Variables"]["profile"]>);
		await next();
	});
	app.route("/sponsored", sponsoredRoutes);
	app.onError(onError);
	return app;
}

export const owner = appOf(PLAYER_ID, PLAYER_STEAM, "Requester");
export const friend = appOf(FRIEND_ID, FRIEND_STEAM, "Friend");
/** A staff member on the panel; `staff` is root. */
export const staffAs = (role: string) =>
	appOf(STAFF_ID, STAFF_STEAM, "Staff", role);
export const staff = staffAs("root");
export const root = buildApp("root");
export const admin = buildApp("admin");
export const mod = buildApp("mod");
type App = typeof owner;

/** Call in `beforeEach`: an empty database, the two players, empty storages. */
export async function freshMaps() {
	await freshData();
	await db.ProfileModel.create({
		name: "Friend",
		steamId: FRIEND_STEAM,
		userId: FRIEND_ID,
	});
	const fake = fakeTargets();
	setMapAddTargets(fake.targets);
	return fake;
}

export async function sponsoredServer(address = "203.0.113.90:27015") {
	const { _id } = await db.GameServerModel.create({ address, region: "SEA" });
	const id = String(_id);
	const res = await send(root, "PUT", `/admin/registry/${id}/sponsor`, {
		ownerId: String(PLAYER_ID),
	});
	if (res.status !== 200) {
		throw new Error(`no sponsor: ${res.status}`);
	}
	return id;
}

export const endSponsor = (serverId: string) =>
	send(root, "DELETE", `/admin/registry/${serverId}/sponsor`);

export const start = (
	serverId: string,
	files: { name: string; size: number }[] = [{ name: FILE, size: SIZE }],
	app: App = owner
) => send(app, "POST", `/sponsored/${serverId}/maps`, { files });

export async function started(serverId: string, map = MAP, app: App = owner) {
	const res = await start(serverId, [{ name: `${map}.bsp`, size: SIZE }], app);
	if (res.status !== 200) {
		throw new Error(`not started: ${res.status} ${await res.text()}`);
	}
	return (await res.json()) as SponsoredMap;
}

export const sendPart = (
	serverId: string,
	uploadId: string,
	bytes: Uint8Array<ArrayBuffer> = fakeBsp(),
	{ app = owner, file = FILE, part = 0 } = {}
) =>
	app.request(
		`/sponsored/map-part?serverId=${serverId}&uploadId=${uploadId}&file=${file}&part=${part}`,
		{
			body: bytes,
			headers: { "content-type": "application/octet-stream" },
			method: "POST",
		}
	);

export const submit = (serverId: string, uploadId: string, app: App = owner) =>
	send(app, "POST", `/sponsored/${serverId}/maps/${uploadId}/submit`);

export const withdraw = (
	serverId: string,
	uploadId: string,
	app: App = owner
) => send(app, "DELETE", `/sponsored/${serverId}/maps/${uploadId}`);

export const check = (signal = new AbortController().signal) =>
	checkSponsoredMaps({ log: () => undefined, signal });

/** The job that puts approved maps on FastDL and the servers. */
export const rollOut = () =>
	runMapAdds({
		alert: () => Promise.resolve(),
		log: () => undefined,
		signal: new AbortController().signal,
	});

/** An upload that is handed in and passed the file check. */
export async function waiting(serverId: string, map = MAP): Promise<string> {
	const { id } = await started(serverId, map);
	await sendPart(serverId, id, fakeBsp(), { file: `${map}.bsp` });
	await submit(serverId, id);
	await check();
	return id;
}

export async function listed(serverId: string, app: App = owner) {
	const res = await send(app, "GET", `/sponsored/${serverId}/maps`);
	if (res.status !== 200) {
		throw new Error(`no list: ${res.status}`);
	}
	return (await res.json()) as SponsoredMapList;
}

export async function reviews(app = mod): Promise<SponsoredMapReview[]> {
	const res = await send(app, "GET", REVIEWS);
	return ((await res.json()) as SponsoredMapReviewList).items;
}

/** The status and the error code of an answer. */
export const refusalOf = async (res: Response) => ({
	code: await errorCode(res),
	status: res.status,
});
