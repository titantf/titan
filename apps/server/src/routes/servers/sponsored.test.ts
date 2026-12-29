// The panel of a sponsored server (titantf/titan#672): only its live owner, its
// co-admins (only on that server) and root (#5077) get in, a co-admin cannot
// change the co-admins, only marked templates can be picked, only the listed
// settings can be changed, and every change is in the staff log.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	MySponsoredServers,
	SponsoredMachine,
	SponsoredServerPanel,
} from "@hype/contracts/sponsored-server-panel";
import { serverKey } from "@hype/contracts/staff-server-configs";
import type { ServerTemplate } from "@hype/contracts/staff-server-templates";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	PLAYER_ID,
	PLAYER_STEAM,
	STAFF_ID,
	STAFF_STEAM,
	send,
} from "./admin/maps-commands.testing";

const { onError } = await import("../../lib/http");
const { sponsoredRoutes } = await import("./sponsored");

const { GameServerModel, ProfileModel } = db;
const root = buildApp("root");
const FRIEND_ID = new db.mongoose.Types.ObjectId();
const FRIEND_STEAM = "76561198000000077";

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

const owner = appOf(PLAYER_ID, PLAYER_STEAM, "Requester");
const friend = appOf(FRIEND_ID, FRIEND_STEAM, "Friend");
const staff = appOf(STAFF_ID, STAFF_STEAM, "Staff", "root");
const adminStaff = appOf(STAFF_ID, STAFF_STEAM, "Staff", "admin");
const modStaff = appOf(STAFF_ID, STAFF_STEAM, "Staff", "mod");
const signedOut = new Hono<AppEnv>();
signedOut.route("/sponsored", sponsoredRoutes);
signedOut.onError(onError);

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	await ProfileModel.create({
		name: "Friend",
		steamId: FRIEND_STEAM,
		userId: FRIEND_ID,
	});
});
afterAll(disconnect);

const addServer = async (address: string) =>
	String((await GameServerModel.create({ address, region: "SEA" }))._id);

async function sponsor(serverId: string, ownerId: unknown, body: object = {}) {
	const res = await send(root, "PUT", `/admin/registry/${serverId}/sponsor`, {
		ownerId: String(ownerId),
		...body,
	});
	expect(res.status).toBe(200);
}

async function sponsoredServer(address = "203.0.113.80:27015") {
	const id = await addServer(address);
	await sponsor(id, PLAYER_ID);
	return id;
}

async function template(name: string, open: boolean, serverIds: string[] = []) {
	const res = await send(root, "POST", "/admin/templates", {
		name,
		settings: [{ name: "mp_timelimit", value: "40" }],
	});
	expect(res.status).toBe(201);
	const { id } = (await res.json()) as ServerTemplate;
	if (open) {
		const marked = await send(root, "PUT", `/admin/templates/${id}/sponsors`, {
			sponsorPick: true,
		});
		expect(marked.status).toBe(200);
	}
	if (serverIds.length > 0) {
		const put = await send(root, "PUT", `/admin/templates/${id}/servers`, {
			serverIds,
		});
		expect(put.status).toBe(200);
	}
	return id;
}

const panel = async (id: string, app = owner) => {
	const res = await send(app, "GET", `/sponsored/${id}`);
	expect(res.status).toBe(200);
	return (await res.json()) as SponsoredServerPanel;
};
const setCoAdmins = (id: string, steamIds: string[], app = owner) =>
	send(app, "PUT", `/sponsored/${id}/co-admins`, { steamIds });
const saveSettings = (
	id: string,
	revision: number,
	values: { name: string; value: string | null }[]
) => send(owner, "PUT", `/sponsored/${id}/settings`, { revision, values });
const pick = (id: string, templateId: string) =>
	send(owner, "PUT", `/sponsored/${id}/template`, { templateId });
const mine = async (app: typeof owner) =>
	(
		(await (
			await send(app, "GET", "/sponsored/mine")
		).json()) as MySponsoredServers
	).items.map(({ id, role }) => ({ id, role }));

describe("who gets in", () => {
	test("the owner sees it; players, mods and admins get 404 on every route", async () => {
		const id = await sponsoredServer();
		const other = String(new db.mongoose.Types.ObjectId());
		expect(await panel(id)).toMatchObject({
			coAdmins: [],
			id,
			owner: { name: "Requester", steamId: PLAYER_STEAM },
			role: "owner",
			template: null,
		});
		expect(await mine(owner)).toEqual([{ id, role: "owner" }]);

		const ROUTES: [string, string, unknown?][] = [
			["GET", ""],
			["GET", "/machine"],
			["POST", "/power", { action: "stop" }],
			["PUT", "/template", { templateId: other }],
			[
				"PUT",
				"/settings",
				{ revision: 0, values: [{ name: "sv_alltalk", value: "1" }] },
			],
			["PUT", "/co-admins", { steamIds: [] }],
		];
		for (const [app, refused] of [
			[friend, 404],
			[modStaff, 404],
			[adminStaff, 404],
			[signedOut, 401],
		] as const) {
			if (refused === 404) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
				expect(await mine(app)).toEqual([]);
			}
			for (const [method, path, body] of ROUTES) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
				const res = await send(app, method, `/sponsored/${id}${path}`, body);
				expect({ method, path, status: res.status }).toEqual({
					method,
					path,
					status: refused,
				});
			}
		}
	});

	test("root sees every part of it, and it is not among their own servers", async () => {
		const id = await sponsoredServer();
		expect(await panel(id, staff)).toMatchObject({
			id,
			owner: { name: "Requester", steamId: PLAYER_STEAM },
			role: "root",
		});
		for (const part of ["/machine", "/maps", "/plugins"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(staff, "GET", `/sponsored/${id}${part}`);
			expect({ part, status: res.status }).toEqual({ part, status: 200 });
		}
		expect(await mine(staff)).toEqual([]);
	});

	test("root who is a co-admin still counts as root there", async () => {
		const id = await sponsoredServer();
		await setCoAdmins(id, [FRIEND_STEAM]);
		const both = appOf(FRIEND_ID, FRIEND_STEAM, "Friend", "root");
		expect((await panel(id, both)).role).toBe("root");
		expect(await mine(both)).toEqual([{ id, role: "co-admin" }]);
	});

	test("a change by root is logged under root's own name, for staff and on the page", async () => {
		const id = await sponsoredServer();
		await template("Open", true, [id]);
		const { settingsRevision } = await panel(id, staff);
		const saved = await send(staff, "PUT", `/sponsored/${id}/settings`, {
			revision: settingsRevision,
			values: [{ name: "mp_timelimit", value: "60" }],
		});
		expect(saved.status).toBe(200);
		expect((await setCoAdmins(id, [FRIEND_STEAM], staff)).status).toBe(200);

		const added = `added co-admin Friend (${FRIEND_STEAM})`;
		const row = (await logMessages()).find((m) => m.includes(added));
		expect(row).toStartWith(`"Staff <${STAFF_STEAM}>`);
		expect(row).toContain(`as root: ${added}`);
		const seen = await panel(id);
		expect(seen.changes.map(({ by, text }) => ({ by, text }))).toEqual([
			{ by: "Staff", text: added },
			{
				by: "Staff",
				text: "changed settings: Time per map from standard to 60",
			},
		]);
		expect(seen.coAdmins).toHaveLength(1);
		// Still the server of its owner.
		expect(seen.role).toBe("owner");
	});

	test("an owner has no rights on another sponsored or plain server", async () => {
		await sponsoredServer();
		const plain = await addServer("203.0.113.81:27015");
		const theirs = await addServer("203.0.113.82:27015");
		await sponsor(theirs, FRIEND_ID);
		for (const id of [plain, theirs]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await send(owner, "GET", `/sponsored/${id}`)).status).toBe(404);
			expect((await setCoAdmins(id, [])).status).toBe(404);
		}
	});

	test("the panel closes when the sponsor ends", async () => {
		const id = await sponsoredServer();
		const res = await send(root, "DELETE", `/admin/registry/${id}/sponsor`);
		expect(res.status).toBe(200);
		for (const app of [owner, staff]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await send(app, "GET", `/sponsored/${id}`)).status).toBe(404);
		}
		expect(await mine(owner)).toEqual([]);
	});
});

describe("co-admins", () => {
	test("the owner adds one, who gets in but cannot change the co-admins", async () => {
		const id = await sponsoredServer();
		const res = await setCoAdmins(id, [FRIEND_STEAM]);
		expect(res.status).toBe(200);
		expect(((await res.json()) as SponsoredServerPanel).coAdmins).toMatchObject(
			[{ name: "Friend", steamId: FRIEND_STEAM }]
		);
		expect((await panel(id, friend)).role).toBe("co-admin");
		expect(await mine(friend)).toEqual([{ id, role: "co-admin" }]);
		expect((await setCoAdmins(id, [], friend)).status).toBe(403);
		expect(
			(await logMessages()).some((m) =>
				m.includes(`as owner: added co-admin Friend (${FRIEND_STEAM})`)
			)
		).toBe(true);

		expect((await setCoAdmins(id, [])).status).toBe(200);
		expect((await send(friend, "GET", `/sponsored/${id}`)).status).toBe(404);
	});

	test("refuses the owner, a stranger to the site, and more than five", async () => {
		const id = await sponsoredServer();
		const many = Array.from({ length: 6 }, (_, i) => `7656119800000010${i}`);
		for (const list of [[PLAYER_STEAM], ["76561198000000999"], many]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await setCoAdmins(id, list)).status).toBe(400);
		}
	});

	test("a new owner starts without the old co-admins", async () => {
		const id = await sponsoredServer();
		await setCoAdmins(id, [FRIEND_STEAM]);
		await sponsor(id, STAFF_ID);
		expect((await send(friend, "GET", `/sponsored/${id}`)).status).toBe(404);
		expect((await send(owner, "GET", `/sponsored/${id}`)).status).toBe(404);
		expect(await panel(id, staff)).toMatchObject({
			coAdmins: [],
			role: "owner",
		});
	});

	test("saving the same owner again keeps the co-admins", async () => {
		const id = await sponsoredServer();
		await setCoAdmins(id, [FRIEND_STEAM]);
		await sponsor(id, PLAYER_ID, { note: "paid by bank" });
		expect((await panel(id)).coAdmins).toHaveLength(1);
	});
});

describe("template", () => {
	test("only marked templates are offered and taken; only this server moves", async () => {
		const id = await sponsoredServer();
		const neighbour = await addServer("203.0.113.83:27015");
		const from = await template("Old", false, [id, neighbour]);
		const open = await template("Open", true);
		const closed = await template("Closed", false);

		const before = await panel(id);
		expect(before.template).toEqual({ id: from, name: "Old" });
		expect(before.templates).toEqual([
			{ description: "", id: open, mapPool: null, name: "Open" },
		]);

		const refused = await pick(id, closed);
		expect(refused.status).toBe(409);
		expect(await errorCode(refused)).toBe("TEMPLATE_NOT_OFFERED");

		const moved = await pick(id, open);
		expect(moved.status).toBe(200);
		expect(((await moved.json()) as SponsoredServerPanel).template).toEqual({
			id: open,
			name: "Open",
		});
		const old = await db.ServerTemplateModel.findById(from).lean();
		expect(old?.serverIds.map(String)).toEqual([neighbour]);
		expect(
			(await panel(id)).changes.map(({ by, text }) => ({ by, text }))
		).toEqual([
			{ by: "Requester", text: "switched the template from Old to Open" },
		]);
	});
});

describe("settings", () => {
	const TIME = "mp_timelimit";
	const settingOf = ({ settings }: SponsoredServerPanel, name: string) =>
		settings.find((s) => s.name === name);

	test("changes this server only and keeps what staff set", async () => {
		const id = await sponsoredServer();
		const templateId = await template("Open", true, [id]);
		await db.ServerConfigModel.create({
			key: serverKey(id),
			kind: "server",
			revision: 1,
			settings: [{ name: "sv_gravity", value: "700" }],
		});
		const { settingsRevision } = await panel(id);
		const res = await saveSettings(id, settingsRevision, [
			{ name: TIME, value: "60" },
		]);
		expect(res.status).toBe(200);
		const saved = (await res.json()) as SponsoredServerPanel;
		expect(settingOf(saved, TIME)).toEqual({
			name: TIME,
			own: "60",
			standard: "40",
		});
		const doc = await db.ServerConfigModel.findOne({
			key: serverKey(id),
		}).lean();
		expect(
			doc?.settings.map(({ name, value }) => `${name} ${value}`).sort()
		).toEqual([`${TIME} 60`, "sv_gravity 700"]);
		const shared = await db.ServerTemplateModel.findById(templateId).lean();
		expect(shared?.settings.map(({ value }) => value)).toEqual(["40"]);
		expect(saved.changes[0]?.text).toBe(
			"changed settings: Time per map from standard to 60"
		);

		const back = await saveSettings(id, saved.settingsRevision, [
			{ name: TIME, value: null },
		]);
		expect(back.status).toBe(200);
		expect(
			settingOf((await back.json()) as SponsoredServerPanel, TIME)?.own
		).toBeNull();
	});

	test("refuses other settings and values out of range", async () => {
		const id = await sponsoredServer();
		await template("Open", true, [id]);
		for (const value of [
			{ name: "rcon_password", value: "x" },
			{ name: "sv_cheats", value: "1" },
			{ name: TIME, value: "9999" },
			{ name: TIME, value: "30;quit" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await saveSettings(id, 0, [value])).status).toBe(400);
		}
		expect(await db.ServerConfigModel.countDocuments({})).toBe(0);
	});

	test("an old page cannot overwrite a newer save", async () => {
		const id = await sponsoredServer();
		await template("Open", true, [id]);
		const { settingsRevision } = await panel(id);
		const first = await saveSettings(id, settingsRevision, [
			{ name: TIME, value: "60" },
		]);
		expect(first.status).toBe(200);
		const second = await saveSettings(id, settingsRevision, [
			{ name: TIME, value: "90" },
		]);
		expect(second.status).toBe(409);
		expect(await errorCode(second)).toBe("CONFIG_CHANGED");
	});

	test("a server on no template takes no settings", async () => {
		const id = await sponsoredServer();
		const res = await saveSettings(id, 0, [{ name: TIME, value: "60" }]);
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("SPONSOR_NO_TEMPLATE");
	});
});

describe("machine", () => {
	test("says so when the site does not manage it, and refuses to stop it", async () => {
		const id = await sponsoredServer();
		const res = await send(owner, "GET", `/sponsored/${id}/machine`);
		expect(res.status).toBe(200);
		expect((await res.json()) as SponsoredMachine).toEqual({
			canPower: false,
			connection: "none",
			playersOnline: null,
			state: null,
			stats: null,
		});
		const stop = await send(owner, "POST", `/sponsored/${id}/power`, {
			action: "stop",
		});
		expect(stop.status).toBe(409);
		expect(await errorCode(stop)).toBe("HOST_NOT_CONNECTED");
	});

	test("a force stop is not offered to owners", async () => {
		const id = await sponsoredServer();
		const res = await send(owner, "POST", `/sponsored/${id}/power`, {
			action: "kill",
			reason: "x",
		});
		expect(res.status).toBe(400);
	});
});
