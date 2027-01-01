// What staff do with the plugins sponsors uploaded (titantf/titan#672): who
// may look and decide, approving (once, as a plugin upload for that one
// server), refusing with a reason, an approved plugin the owner removes, and
// the end of a sponsorship. The owner's side: ../sponsored-plugins.test.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { SponsoredPluginReview } from "@hype/contracts/sponsored-plugin-uploads";

import { fakeSmx } from "../../../services/servers/plugin-uploads/smx-fixture.testing";
import {
	admin,
	endSponsor,
	FRIEND_STEAM,
	freshMaps,
	friend,
	mod,
	refusalOf,
	root,
	sponsoredServer,
	staffAs,
} from "../sponsored-maps.testing";
import {
	addCoAdmin,
	PLUGIN_REVIEWS,
	plugin,
	pluginReviews,
	pluginsOf,
	removePlugin,
	SOURCE,
	uploaded,
	withdrawPlugin,
} from "../sponsored-plugins.testing";
import {
	connect,
	db,
	disconnect,
	logMessages,
	PLAYER_ID,
	PLAYER_STEAM,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";

const { manifestFor } = await import(
	"../../../services/servers/plugin-uploads/manifest"
);
const {
	GameServerModel,
	NotificationModel,
	PluginUploadModel,
	ProfileModel,
	RoleGrantModel,
	SponsoredPluginUploadModel,
	mongoose,
} = db;

const DECIDED = { code: "SPONSORED_PLUGIN_DECIDED", status: 409 };

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshMaps();
});
afterAll(disconnect);

const approve = (id: string, app = admin) =>
	send(app, "POST", `${PLUGIN_REVIEWS}/${id}/approve`);
const refuse = (id: string, reason: string, app = admin) =>
	send(app, "POST", `${PLUGIN_REVIEWS}/${id}/refuse`, { reason });
/** By the place of the file in the list: 0 is the .smx, 1 its source. */
const source = (id: string, index = 1, app = mod) =>
	send(app, "GET", `${PLUGIN_REVIEWS}/${id}/source/${index}`);
const download = (id: string, index = 0, app = admin) =>
	send(app, "GET", `${PLUGIN_REVIEWS}/${id}/files/${index}`);

const told = async () =>
	(
		await NotificationModel.find({ type: "servers.sponsored-plugin" })
			.sort({ _id: 1 })
			.lean()
	).map(({ message, recipientId, title }) => ({
		message,
		recipientId: String(recipientId),
		title,
	}));

/** The files a game server is told to load, by path. */
const sentTo = async (serverId: string) => {
	const id = new mongoose.Types.ObjectId(serverId);
	const { uploads } = await manifestFor(id);
	return uploads.flatMap(({ files }) => files.map(({ path }) => path));
};

const logsWith = async (text: string) =>
	(await logMessages()).filter((message) => message.includes(text));

describe("who decides", () => {
	test("mods look and read the source; the rest is for admins", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		expect(await pluginReviews(mod)).toMatchObject([
			{
				id,
				name: "rocket",
				server: { id: serverId },
				state: "waiting",
				uploadedBy: {
					name: "Requester",
					role: "owner",
					steamId: PLAYER_STEAM,
				},
				uploadId: null,
			},
		]);
		expect(await (await source(id)).json()).toEqual({
			name: "scripting/rocket.sp",
			text: SOURCE,
		});
		expect((await approve(id, mod)).status).toBe(403);
		expect((await refuse(id, "Not for our servers", mod)).status).toBe(403);
		expect((await download(id, 0, mod)).status).toBe(403);
		expect((await pluginsOf(serverId))[0]?.state).toBe("waiting");
	});

	test("an admin of other servers cannot decide on this one", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		const other = await GameServerModel.create({
			address: "203.0.113.99:27015",
			region: "SEA",
		});
		await RoleGrantModel.create({
			flags: "b",
			nickname: "Staff",
			servers: [String(other._id)],
			steamId: STAFF_STEAM,
		});
		const OUTSIDE = { code: "OUTSIDE_STAFF_SCOPE", status: 403 };
		expect(await refusalOf(await approve(id))).toEqual(OUTSIDE);
		expect(await refusalOf(await refuse(id, "Not here"))).toEqual(OUTSIDE);
		expect(await refusalOf(await download(id))).toEqual(OUTSIDE);
		expect((await pluginsOf(serverId))[0]?.state).toBe("waiting");
	});

	test("a download is the file as it was sent, and is logged", async () => {
		const serverId = await sponsoredServer();
		const smx = fakeSmx({ name: "Rocket" });
		const { id } = await uploaded(serverId, {
			"plugins/rocket.smx": smx,
			"scripting/rocket.sp": SOURCE,
		});
		const res = await download(id);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-disposition")).toBe(
			'attachment; filename="rocket.smx"'
		);
		expect(res.headers.get("cache-control")).toBe("no-store");
		const sent = Buffer.from(await res.arrayBuffer());
		expect(sent.equals(Buffer.from(smx))).toBe(true);
		expect(await logsWith("downloads plugins/rocket.smx")).toHaveLength(1);
		// The .smx is not text, and there is no third file.
		expect((await source(id, 0)).status).toBe(404);
		expect((await download(id, 2)).status).toBe(404);
	});
});

describe("approving", () => {
	test("the plugin goes to that server only, without its source", async () => {
		const serverId = await sponsoredServer();
		const other = await sponsoredServer("203.0.113.91:27015");
		const { id } = await uploaded(serverId);
		const res = await approve(id);
		expect(res.status).toBe(200);
		const review = (await res.json()) as SponsoredPluginReview;
		expect(review).toMatchObject({ decidedBy: "Staff", state: "approved" });

		const uploads = await PluginUploadModel.find({}).lean();
		expect(uploads).toHaveLength(1);
		expect(String(uploads[0]?._id)).toBe(review.uploadId ?? "");
		expect(uploads[0]?.serverIds.map(String)).toEqual([serverId]);
		expect(uploads[0]?.templateIds).toEqual([]);
		expect(uploads[0]?.packIds).toEqual([]);
		expect(await sentTo(serverId)).toEqual(["plugins/rocket.smx"]);
		expect(await sentTo(other)).toEqual([]);

		expect((await pluginsOf(serverId))[0]).toMatchObject({
			rollout: "waiting",
			state: "approved",
		});
		expect(await told()).toEqual([
			{
				message:
					"rocket loads on your server at a map change in the next minutes.",
				recipientId: String(PLAYER_ID),
				title: "Your plugin was approved",
			},
		]);
		expect(await logsWith("approves the plugin of Requester")).toHaveLength(1);
	});

	test("twice at the same moment is once", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		const both = await Promise.all([approve(id), approve(id)]);
		expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
		expect(await refusalOf(await approve(id))).toEqual(DECIDED);
		expect(await refusalOf(await refuse(id, "Too late"))).toEqual(DECIDED);
		expect(await PluginUploadModel.countDocuments({})).toBe(1);
		const saved = await PluginUploadModel.findOne({}).lean();
		expect(saved?.versions).toHaveLength(1);
		expect(await told()).toHaveLength(1);
		expect(await logsWith("approves the plugin")).toHaveLength(1);
	});

	test("the uploader hears it, also when that is a co-admin", async () => {
		const serverId = await sponsoredServer();
		await addCoAdmin(serverId);
		const { id } = await uploaded(serverId, plugin(), friend);
		expect((await approve(id)).status).toBe(200);
		const profile = await ProfileModel.findOne({
			steamId: FRIEND_STEAM,
		}).lean();
		expect((await told()).map(({ recipientId }) => recipientId)).toEqual([
			String(profile?.userId),
		]);
	});

	test("the next version takes the place of the last one", async () => {
		const serverId = await sponsoredServer();
		const first = await uploaded(serverId);
		await approve(first.id);
		const next = await uploaded(serverId, plugin("rocket", "2.0"));
		// The approved one stays until staff decide on the next.
		expect((await PluginUploadModel.findOne({}).lean())?.current).toBe(1);
		expect((await approve(next.id)).status).toBe(200);
		expect(await PluginUploadModel.countDocuments({})).toBe(1);
		expect(
			(await pluginsOf(serverId)).map(({ rollout, version }) => [
				version,
				rollout,
			])
		).toEqual([
			["2.0", "waiting"],
			["1.0", "replaced"],
		]);
	});

	test("staff cannot send it to more servers", async () => {
		const serverId = await sponsoredServer();
		const other = await sponsoredServer("203.0.113.91:27015");
		await approve((await uploaded(serverId)).id);
		const saved = await PluginUploadModel.findOne({}).lean();
		const res = await send(
			admin,
			"PUT",
			`/admin/plugin-uploads/${String(saved?._id)}/targets`,
			{
				revision: saved?.revision,
				targets: {
					packIds: [],
					serverIds: [serverId, other],
					templateIds: [],
				},
			}
		);
		expect(res.status).toBe(400);
		expect(await sentTo(other)).toEqual([]);
	});

	test("the sponsor cannot withdraw it any more", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		await approve(id);
		expect(await refusalOf(await withdrawPlugin(serverId, id))).toEqual(
			DECIDED
		);
		expect(await sentTo(serverId)).toEqual(["plugins/rocket.smx"]);
	});
});

describe("refusing", () => {
	test("the sponsor reads why, and the files are gone", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		expect((await refuse(id, "x")).status).toBe(400);
		expect((await refuse(id, "It reads the server config")).status).toBe(200);
		expect((await pluginsOf(serverId))[0]).toMatchObject({
			reason: "It reads the server config",
			rollout: null,
			state: "refused",
		});
		expect((await told())[0]).toEqual({
			message: "rocket: It reads the server config",
			recipientId: String(PLAYER_ID),
			title: "Your plugin was refused",
		});
		expect(await logsWith("refuses the plugin rocket")).toHaveLength(1);
		expect((await source(id)).status).toBe(404);
		expect((await download(id)).status).toBe(404);
		expect(await refusalOf(await approve(id))).toEqual(DECIDED);
		expect(await PluginUploadModel.countDocuments({})).toBe(0);
	});
});

describe("the owner removes an approved plugin", () => {
	const NOT_IN_USE = { code: "SPONSORED_PLUGIN_NOT_IN_USE", status: 409 };

	test("it leaves the server, once, and can come back with staff", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		await approve(id);
		expect((await removePlugin(serverId, id)).status).toBe(200);
		expect(await sentTo(serverId)).toEqual([]);
		expect((await PluginUploadModel.findOne({}).lean())?.live).toBe(false);
		expect((await pluginsOf(serverId))[0]).toMatchObject({
			rollout: "removed",
			state: "approved",
		});
		expect((await removePlugin(serverId, id)).status).toBe(200);
		expect(
			await logsWith("as owner: removed the plugin rocket from the server")
		).toHaveLength(1);

		const again = await uploaded(serverId);
		expect(await sentTo(serverId)).toEqual([]);
		expect((await approve(again.id)).status).toBe(200);
		expect(await sentTo(serverId)).toEqual(["plugins/rocket.smx"]);
	});

	test("a co-admin can; strangers, admins and other servers cannot", async () => {
		const serverId = await sponsoredServer();
		const other = await sponsoredServer("203.0.113.91:27015");
		const { id } = await uploaded(serverId);
		await approve(id);
		expect((await removePlugin(serverId, id, friend)).status).toBe(404);
		expect((await removePlugin(serverId, id, staffAs("admin"))).status).toBe(
			404
		);
		expect((await removePlugin(other, id)).status).toBe(404);
		expect(await sentTo(serverId)).toEqual(["plugins/rocket.smx"]);
		await addCoAdmin(serverId);
		expect((await removePlugin(serverId, id, friend)).status).toBe(200);
		expect(await sentTo(serverId)).toEqual([]);
	});

	test("it stays in the list while the server uses it, whatever came later", async () => {
		const serverId = await sponsoredServer();
		const old = await uploaded(serverId);
		await approve(old.id);
		const used = await uploaded(serverId, plugin("rocket", "2.0"));
		await approve(used.id);
		await SponsoredPluginUploadModel.insertMany(
			Array.from({ length: 20 }, () => ({
				name: "laser",
				ownerId: PLAYER_ID,
				reason: "No",
				serverId: new mongoose.Types.ObjectId(serverId),
				state: "refused",
				uploader: { id: String(PLAYER_ID), role: "owner" },
			}))
		);
		const olderIds = async () =>
			(await pluginsOf(serverId)).slice(20).map(({ id }) => id);
		// Not the first version: the next one took its place.
		expect(await olderIds()).toEqual([used.id]);
		expect((await removePlugin(serverId, used.id)).status).toBe(200);
		expect(await olderIds()).toEqual([]);
	});

	test("one that waits, or that a newer one replaced, is not on it", async () => {
		const serverId = await sponsoredServer();
		const first = await uploaded(serverId);
		expect(await refusalOf(await removePlugin(serverId, first.id))).toEqual(
			NOT_IN_USE
		);
		await approve(first.id);
		const next = await uploaded(serverId, plugin("rocket", "2.0"));
		await approve(next.id);
		expect(await refusalOf(await removePlugin(serverId, first.id))).toEqual(
			NOT_IN_USE
		);
		expect(await sentTo(serverId)).toEqual(["plugins/rocket.smx"]);
		expect((await removePlugin(serverId, next.id)).status).toBe(200);
		expect(await sentTo(serverId)).toEqual([]);
	});
});

describe("when the sponsorship ends", () => {
	test("a plugin that waits cannot be approved", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		await endSponsor(serverId);
		expect(await refusalOf(await approve(id))).toEqual({
			code: "SPONSOR_ENDED",
			status: 409,
		});
		expect(await PluginUploadModel.countDocuments({})).toBe(0);
	});

	test("an approved plugin leaves, and the next owner never sees it", async () => {
		const serverId = await sponsoredServer();
		await approve((await uploaded(serverId)).id);
		await endSponsor(serverId);
		expect(await sentTo(serverId)).toEqual([]);
		expect((await PluginUploadModel.findOne({}).lean())?.live).toBe(false);
		expect((await told()).at(-1)?.title).toBe("Your plugin left the server");
		expect(await logsWith("its sponsor no longer has")).toHaveLength(1);

		const profile = await ProfileModel.findOne({
			steamId: FRIEND_STEAM,
		}).lean();
		const res = await send(root, "PUT", `/admin/registry/${serverId}/sponsor`, {
			ownerId: String(profile?.userId),
		});
		expect(res.status).toBe(200);
		expect(await pluginsOf(serverId, friend)).toEqual([]);
		expect(await sentTo(serverId)).toEqual([]);
	});

	test("it stops at once, before anything closed it", async () => {
		const serverId = await sponsoredServer();
		await approve((await uploaded(serverId)).id);
		await db.SponsoredServerModel.updateMany({}, { $set: { active: false } });
		expect((await PluginUploadModel.findOne({}).lean())?.live).toBe(true);
		expect(await sentTo(serverId)).toEqual([]);
	});
});
