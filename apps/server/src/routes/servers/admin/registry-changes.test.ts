// Edits and new plugin tokens of the server registry: a save from an old form
// is refused, the staff log names only what changed, and a second new token
// never ends the token of the live server without a clear word.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	send,
} from "./maps-commands.testing";

const { rotateServerToken, serverFromToken } = await import(
	"../../../services/servers/game"
);

const {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	MissionPoolModel,
	PluginUploadModel,
	RconCommandModel,
	ServerTemplateModel,
} = db;
const admin = buildApp("admin");
let id = "";

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	const server = await GameServerModel.create({
		address: "10.0.0.5:27015",
		host: "Azure",
		region: "SEA",
		tags: ["mvm"],
	});
	id = String(server._id);
});
afterAll(disconnect);

const stored = async () => {
	const server = await GameServerModel.findById(id).lean<{
		enabled: boolean;
		host: string;
		updatedAt: Date;
	}>();
	if (!server) {
		throw new Error("The server is gone");
	}
	return server;
};
const patch = (body: unknown) =>
	send(admin, "PATCH", `/admin/registry/${id}`, body);

describe("an edit", () => {
	test("from an old form is refused and changes nothing", async () => {
		const version = (await stored()).updatedAt.toISOString();
		expect((await patch({ enabled: false, version })).status).toBe(200);
		const late = await patch({ enabled: true, host: "Home", version });
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("SERVER_CHANGED");
		expect(await stored()).toMatchObject({ enabled: false, host: "Azure" });
		const fresh = (await stored()).updatedAt.toISOString();
		expect((await patch({ host: "Home", version: fresh })).status).toBe(200);
		expect(await stored()).toMatchObject({ enabled: false, host: "Home" });
	});

	test("is logged with the changed fields only", async () => {
		const whole = {
			address: "10.0.0.5:27015",
			alias: "",
			enabled: true,
			featured: true,
			host: "Azure",
			region: "SEA",
			tags: ["mvm"],
		};
		expect((await patch(whole)).status).toBe(200);
		const [row, ...more] = await logMessages();
		expect(row).toEndWith(": featured");
		expect(more).toEqual([]);
		// The same again changes nothing, so no row names a changed field.
		const before = (await stored()).updatedAt;
		expect((await patch(whole)).status).toBe(200);
		const named = (await logMessages()).filter((text) => text === row);
		expect(named).toHaveLength(1);
		expect((await stored()).updatedAt).toEqual(before);
	});
});

describe("a port that does not exist", () => {
	test("is refused in the address and the connect address", async () => {
		for (const body of [
			{ address: "10.0.0.5:72015" },
			{ address: "10.0.0.5:0" },
			{ alias: "mvm.titan.tf:72015" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one edit after another
			expect((await patch(body)).status).toBe(400);
		}
		const added = await send(admin, "POST", "/admin/registry", {
			address: "10.0.0.7:65536",
			region: "SEA",
		});
		expect(added.status).toBe(400);
		const rows = await GameServerModel.find().lean();
		expect(rows.map((row) => row.address)).toEqual(["10.0.0.5:27015"]);
		expect((await patch({ address: "10.0.0.5:65535" })).status).toBe(200);
	});
});

describe("a tag", () => {
	test("that no role or ban could name is refused", async () => {
		const tags = async () => (await GameServerModel.findById(id).lean())?.tags;
		expect((await patch({ tags: ["machine attacks"] })).status).toBe(400);
		expect(await tags()).toEqual(["mvm"]);
		expect((await patch({ tags: ["MvM", "high-tier_2"] })).status).toBe(200);
		expect(await tags()).toEqual(["mvm", "high-tier_2"]);
	});
});

describe("a deleted server", () => {
	test("leaves every list that names it, and the others stay", async () => {
		const other = await GameServerModel.create({
			address: "10.0.0.6:27015",
			region: "SEA",
		});
		const both = [id, String(other._id)];
		const pool = await MapPoolModel.create({ name: "MvM" });
		await MapPoolServerModel.create(
			both.map((serverId) => ({ poolId: pool._id, serverId }))
		);
		const template = await ServerTemplateModel.create({
			name: "MvM",
			serverIds: both,
		});
		const missions = await MissionPoolModel.create({
			name: "MvM",
			serverIds: both,
		});
		const upload = await PluginUploadModel.create({
			current: 1,
			name: "Rocket",
			serverIds: both,
		});
		await RconCommandModel.create({ command: "say hi", serverId: id });

		const remove = () =>
			send(buildApp("root"), "DELETE", `/admin/registry/${id}`);
		expect((await remove()).status).toBe(200);
		const left = [
			await ServerTemplateModel.findById(template._id).lean(),
			await MissionPoolModel.findById(missions._id).lean(),
			await PluginUploadModel.findById(upload._id).lean(),
			await MapPoolServerModel.find().lean(),
		];
		expect(JSON.stringify(left)).toContain(String(other._id));
		expect(JSON.stringify(left)).not.toContain(id);
		// Nothing is newer for the servers that stay.
		expect(left[2]).toMatchObject({ updatedAt: upload.updatedAt });
		expect(await RconCommandModel.countDocuments({})).toBe(0);
		expect((await remove()).status).toBe(404);
	});
});

describe("a new token", () => {
	const ask = (body: unknown = {}, key: string = crypto.randomUUID()) =>
		admin.request(`/admin/registry/${id}/token`, {
			body: JSON.stringify(body),
			headers: { "content-type": "application/json", "idempotency-key": key },
			method: "POST",
		});
	const tokenOf = async (res: Response) =>
		((await res.json()) as { token: string }).token;
	const works = async (token: string) => Boolean(await serverFromToken(token));

	/** The token the live server runs with. */
	let live = "";
	beforeEach(async () => {
		live = (await rotateServerToken(id)) ?? "";
	});

	test("a second one in a row does not cut the server off", async () => {
		const first = await ask();
		expect(first.status).toBe(200);
		const made = await tokenOf(first);
		const second = await ask();
		expect(second.status).toBe(409);
		expect(await errorCode(second)).toBe("TOKEN_IN_GRACE");
		expect(await works(live)).toBe(true);
		expect(await works(made)).toBe(true);
	});

	test("a second one is made when asked for once more", async () => {
		await ask();
		const again = await ask({ again: true });
		expect(again.status).toBe(200);
		expect(await works(await tokenOf(again))).toBe(true);
		expect(await works(live)).toBe(false);
	});

	test("a second one needs no question after the grace period", async () => {
		await ask();
		await GameServerModel.updateOne(
			{ _id: id },
			{ $set: { previousKeyExpiresAt: new Date(Date.now() - 1000) } }
		);
		expect((await ask()).status).toBe(200);
	});

	test("a revoke works at any time", async () => {
		const made = await tokenOf(await ask());
		expect((await ask({ revoke: true })).status).toBe(200);
		expect(await works(live)).toBe(false);
		expect(await works(made)).toBe(false);
	});

	test("a repeated press makes and shows no second one", async () => {
		const key = crypto.randomUUID();
		const made = await tokenOf(await ask({}, key));
		const repeat = await ask({}, key);
		expect(repeat.status).toBe(409);
		expect(repeat.headers.get("idempotent-replayed")).toBe("true");
		expect(JSON.stringify(await repeat.json())).not.toContain(made);
		expect(await works(made)).toBe(true);
	});
});
