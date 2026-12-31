// Plugins a sponsor uploads (titantf/titan#672), the owner's side: who gets
// in, which files are taken, how many at once, and withdrawing. The answer of
// staff: ./admin/sponsored-plugins.test.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { SPONSORED_PLUGINS_OPEN_MAX } from "@hype/contracts/sponsored-plugin-uploads";

import { fakeSmx } from "../../services/servers/plugin-uploads/smx-fixture.testing";
import {
	connect,
	db,
	disconnect,
	logMessages,
	send,
} from "./admin/maps-commands.testing";
import {
	endSponsor,
	freshMaps,
	friend,
	owner,
	refusalOf,
	sponsoredServer,
	staff,
	staffAs,
} from "./sponsored-maps.testing";
import {
	addCoAdmin,
	plugin,
	pluginReviews,
	pluginsOf,
	SOURCE,
	upload,
	uploaded,
	withdrawPlugin,
} from "./sponsored-plugins.testing";

const { PluginUploadModel, SponsoredPluginUploadModel, mongoose } = db;

const NOT_FOUND = { code: "NOT_FOUND", status: 404 };
const REFUSED = { code: "SPONSORED_PLUGIN_REFUSED", status: 422 };
const TAKEN = { code: "SPONSORED_PLUGIN_TAKEN", status: 409 };

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshMaps();
});
afterAll(disconnect);

describe("who gets in", () => {
	test("the owner uploads a plugin with its source; it waits for staff", async () => {
		const serverId = await sponsoredServer();
		const sent = await uploaded(serverId, {
			...plugin(),
			"scripting/include/rocket.inc": "#define ROCKET 1\n",
		});
		expect(sent).toMatchObject({
			decidedAt: null,
			name: "rocket",
			rollout: null,
			state: "waiting",
			uploadedBy: "Requester",
			version: "1.0",
		});
		expect(sent.files.map(({ kind, path }) => [kind, path])).toEqual([
			["plugin", "plugins/rocket.smx"],
			["source", null],
			["source", null],
		]);
		expect(await pluginsOf(serverId)).toEqual([sent]);
		// Nothing is for a server before staff decide.
		expect(await PluginUploadModel.countDocuments({})).toBe(0);
		expect((await logMessages()).at(-1)).toContain(
			"uploaded the plugin rocket for staff to check (rocket.smx)"
		);
	});

	test("strangers, mods and admins get 404 on every route, and send nothing", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		const everyRoute = async (app: typeof owner) => [
			(await send(app, "GET", `/sponsored/${serverId}/plugins`)).status,
			(await upload(serverId, plugin("other"), app)).status,
			(await withdrawPlugin(serverId, id, app)).status,
		];
		expect(await everyRoute(friend)).toEqual([404, 404, 404]);
		expect(await everyRoute(staffAs("mod"))).toEqual([404, 404, 404]);
		expect(await everyRoute(staffAs("admin"))).toEqual([404, 404, 404]);
		expect(await SponsoredPluginUploadModel.countDocuments({})).toBe(1);
	});

	test("root uploads as root and withdraws what the owner sent", async () => {
		const serverId = await sponsoredServer();
		const { id } = await uploaded(serverId);
		expect((await withdrawPlugin(serverId, id, staff)).status).toBe(200);
		const theirs = await uploaded(serverId, plugin("other"), staff);
		expect(theirs.uploadedBy).toBe("Staff");
		expect((await logMessages()).at(-1)).toContain("as root: ");
		expect((await pluginReviews())[0]?.uploadedBy).toMatchObject({
			name: "Staff",
			role: "root",
		});
	});

	test("a co-admin uploads, sees and withdraws until they are removed", async () => {
		const serverId = await sponsoredServer();
		await addCoAdmin(serverId);
		const theirs = await uploaded(serverId, plugin(), friend);
		expect(theirs.uploadedBy).toBe("Friend");
		expect((await logMessages()).at(-1)).toContain("as co-admin: ");
		expect((await pluginReviews())[0]?.uploadedBy).toMatchObject({
			name: "Friend",
			role: "co-admin",
		});
		expect((await pluginsOf(serverId))[0]?.id).toBe(theirs.id);
		const gone = await withdrawPlugin(serverId, theirs.id, friend);
		expect(gone.status).toBe(200);

		await send(owner, "PUT", `/sponsored/${serverId}/co-admins`, {
			steamIds: [],
		});
		const late = await upload(serverId, plugin(), friend);
		expect(await refusalOf(late)).toEqual(NOT_FOUND);
	});

	test("an upload of one server is not reached through another", async () => {
		const serverId = await sponsoredServer();
		const other = await sponsoredServer("203.0.113.91:27015");
		const { id } = await uploaded(serverId);
		expect(await pluginsOf(other)).toEqual([]);
		expect(await refusalOf(await withdrawPlugin(other, id))).toEqual(NOT_FOUND);
		expect(await pluginsOf(serverId)).toHaveLength(1);
	});

	test("nobody uploads once the sponsorship ended", async () => {
		const serverId = await sponsoredServer();
		await endSponsor(serverId);
		expect(await refusalOf(await upload(serverId, plugin()))).toEqual(
			NOT_FOUND
		);
		expect(await SponsoredPluginUploadModel.countDocuments({})).toBe(0);
	});
});

describe("which files", () => {
	const smx = fakeSmx({ name: "Rocket" });
	const BAD: [string, Record<string, Uint8Array | string>][] = [
		["no source", { "rocket.smx": smx }],
		["the source of another plugin", { "mine.sp": SOURCE, "rocket.smx": smx }],
		["an include alone", { "rocket.inc": SOURCE, "rocket.smx": smx }],
		["no plugin", { "rocket.sp": SOURCE }],
		["a plugin of Titan", { "titan_x.smx": smx, "titan_x.sp": SOURCE }],
		["a plugin of SourceMod", { "basebans.smx": smx, "basebans.sp": SOURCE }],
		[
			"a config of SourceMod",
			{ ...plugin(), "configs/admins_simple.ini": '"x" "z"\n' },
		],
		["a folder that is not allowed", { ...plugin(), "extensions/x.so": "x" }],
		["a way out of the folder", { ...plugin(), "../configs/x.cfg": "x" }],
		["not a real .smx", { "rocket.smx": "hello", "rocket.sp": SOURCE }],
		[
			"source that is not text",
			{ "rocket.smx": smx, "rocket.sp": new Uint8Array([0xff, 0, 1]) },
		],
		[
			"source with turned text",
			{ "rocket.smx": smx, "rocket.sp": `// \u202E${SOURCE}` },
		],
	];

	for (const [what, files] of BAD) {
		test(`refused: ${what}`, async () => {
			const serverId = await sponsoredServer();
			expect(await refusalOf(await upload(serverId, files))).toEqual(REFUSED);
			expect(await SponsoredPluginUploadModel.countDocuments({})).toBe(0);
		});
	}

	test("a file of a live staff upload is taken, without saying whose", async () => {
		const serverId = await sponsoredServer();
		await PluginUploadModel.collection.insertOne({
			_id: new mongoose.Types.ObjectId(),
			live: true,
			name: "Secret staff plugin",
			paths: ["plugins/rocket.smx"],
		});
		const res = await upload(serverId, plugin());
		const text = await res.clone().text();
		expect(await refusalOf(res)).toEqual(TAKEN);
		expect(text).not.toContain("Secret");
	});
});

describe("how many", () => {
	test("some wait at once; withdrawing one makes room", async () => {
		const serverId = await sponsoredServer();
		const ids: string[] = [];
		for (let i = 0; i < SPONSORED_PLUGINS_OPEN_MAX; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other, as a person sends them
			ids.push((await uploaded(serverId, plugin(`mine${i}`))).id);
		}
		const full = { code: "SPONSORED_PLUGINS_FULL", status: 409 };
		expect(await refusalOf(await upload(serverId, plugin("more")))).toEqual(
			full
		);
		expect((await withdrawPlugin(serverId, ids[0] ?? "")).status).toBe(200);
		expect((await logMessages()).at(-1)).toContain(
			"withdrew the uploaded plugin mine0"
		);
		expect((await upload(serverId, plugin("more"))).status).toBe(201);
	});

	test("two at the same moment do not pass the limit together", async () => {
		const serverId = await sponsoredServer();
		for (let i = 1; i < SPONSORED_PLUGINS_OPEN_MAX; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other, as a person sends them
			await uploaded(serverId, plugin(`mine${i}`));
		}
		const both = await Promise.all([
			upload(serverId, plugin("left")),
			upload(serverId, plugin("right")),
		]);
		expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
		expect(await pluginsOf(serverId)).toHaveLength(SPONSORED_PLUGINS_OPEN_MAX);
	});
});
