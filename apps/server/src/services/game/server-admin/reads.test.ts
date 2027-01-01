// server-admin reads: GET /server/welcome, /server/commands, /server/content
// and the bootstrap server sections (server, version, sponsor, welcome,
// commands, content, applications).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	CARD_DESIGNER_DEADLINE,
	cardDesignerApplicationsOpen,
} from "@hype/contracts/card-designers";
import {
	FeatureFlagModel,
	GameContentFileModel,
	GameServerModel,
	GameVersionModel,
	GameWelcomeModel,
	type mongoose,
	ProfileModel,
	ServerCommandModel,
	StartupOrderModel,
	UserModel,
} from "@hype/db";
import { SERVER_CONTENT_PAGE_SIZE } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	PAYOUTS_NOT_BEFORE,
	tradebotConfigFromEnv,
} from "../../tradebot/config";
import { createSimServer } from "../testing/sim";
import { applicationsSectionBody } from "./reads";
import { getJson, resetServerAdmin, setupServerAdmin } from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
});

describe("GET /server/welcome", () => {
	test("per gamemode (case-insensitive), null when missing; default in bootstrap", async () => {
		await GameWelcomeModel.create([
			{ gamemode: "Slender Fortress", message: "Welcome to SF2!" },
			{ gamemode: "default", message: "Welcome to Titan!" },
		]);
		const sim = await createSimServer(app);
		const sf = await getJson<{ gamemode: string; text: string | null }>(
			sim,
			"/server/welcome?gamemode=slender%20fortress"
		);
		expect(sf.status).toBe(200);
		expect(sf.body.text).toBe("Welcome to SF2!");
		const none = await getJson<{ text: string | null }>(
			sim,
			"/server/welcome?gamemode=Unknown"
		);
		expect(none.body.text).toBeNull();
		const boot = await getJson<{ sections: Record<string, unknown> }>(
			sim,
			"/bootstrap"
		);
		expect(boot.body.sections.welcome).toMatchObject({
			text: "Welcome to Titan!",
		});
	});
});

describe("GET /server/commands", () => {
	test("every category, commas included, then one whole category's commands (#1338)", async () => {
		await ServerCommandModel.create([
			{
				alias: "!bal",
				category: "Economy",
				command: "!balance",
				description: "Shows your balance",
			},
			{
				alias: "",
				category: "Economy, Fun",
				command: "!pay &lt;target&gt;",
				description: "Pay",
			},
			{
				alias: "!h",
				category: "General",
				command: "!help",
				description: "x".repeat(400),
			},
		]);
		const sim = await createSimServer(app);
		const list = await getJson<{ categories: string[]; items: unknown[] }>(
			sim,
			"/server/commands"
		);
		expect(list.body.categories).toEqual([
			"Economy",
			"Economy, Fun",
			"General",
		]);
		expect(list.body.items).toEqual([]);
		const eco = await getJson<{
			items: { alias: string; command: string; description: string }[];
			pages: number;
		}>(sim, "/server/commands?category=economy");
		expect(eco.body.items.map((i) => i.command)).toEqual(["!balance"]);
		const fun = await getJson<{ items: { command: string }[] }>(
			sim,
			"/server/commands?category=economy%2C%20fun"
		);
		expect(fun.body.items.map((i) => i.command)).toEqual(["!pay <target&gt;"]);
		const gen = await getJson<{ items: { description: string }[] }>(
			sim,
			"/server/commands?category=General"
		);
		expect(gen.body.items[0]?.description.length).toBe(240);
		const bad = await sim.request("GET", "/server/commands?page=0");
		expect(bad.status).toBe(400);
	});
});

describe("GET /server/content", () => {
	test("pages of enabled files; rev in bootstrap changes with the list", async () => {
		const files = Array.from(
			{ length: SERVER_CONTENT_PAGE_SIZE + 5 },
			(_, i) => ({
				download: true,
				path: `sound/titan/file${String(i).padStart(3, "0")}.mp3`,
				precache: i % 2 === 0,
				type: "sound" as const,
			})
		);
		await GameContentFileModel.create([
			...files,
			{ enabled: false, path: "models/hidden.mdl", type: "model" },
		]);
		const sim = await createSimServer(app);
		const p1 = await getJson<{
			items: { path: string }[];
			pages: number;
			rev: string;
		}>(sim, "/server/content");
		expect(p1.body.pages).toBe(2);
		expect(p1.body.items).toHaveLength(SERVER_CONTENT_PAGE_SIZE);
		const p2 = await getJson<{ items: { path: string }[] }>(
			sim,
			"/server/content?page=2"
		);
		expect(p2.body.items).toHaveLength(5);
		expect(JSON.stringify(p1.body).length).toBeLessThan(16_000);
		const boot1 = await getJson<{
			sections: { content: { files: number; rev: string } };
		}>(sim, "/bootstrap");
		expect(boot1.body.sections.content.files).toBe(
			SERVER_CONTENT_PAGE_SIZE + 5
		);
		await GameContentFileModel.create({
			path: "models/new.mdl",
			type: "model",
		});
		const boot2 = await getJson<{ sections: { content: { rev: string } } }>(
			sim,
			"/bootstrap"
		);
		expect(boot2.body.sections.content.rev).not.toBe(
			boot1.body.sections.content.rev
		);
	});
});

describe("bootstrap server sections", () => {
	test("applications: what is open now, as titan-chat reads it", async () => {
		const sim = await createSimServer(app);
		const boot = await getJson<{
			flat: Record<string, string>;
			sections: Record<string, Record<string, unknown>>;
		}>(sim, "/bootstrap");
		const open = cardDesignerApplicationsOpen(new Date());
		expect(boot.body.sections.applications).toEqual({
			cardDesigner: open,
			withdrawals: false,
		});
		expect(boot.body.flat["applications.cardDesigner"]).toBe(open ? "1" : "0");
		expect(boot.body.flat["applications.withdrawals"]).toBe("0");
	});

	test("applications: the call for card designers ends with its deadline", async () => {
		const config = tradebotConfigFromEnv({});
		const open = async (now: Date) =>
			(await applicationsSectionBody(config, now)).cardDesigner;
		const lastMoment = new Date(`${CARD_DESIGNER_DEADLINE}T23:59:59.999Z`);
		expect(await open(lastMoment)).toBe(true);
		expect(await open(new Date(lastMoment.getTime() + 1))).toBe(false);
	});

	test("applications: withdrawals follow the site's own switch (#1815)", async () => {
		const off = tradebotConfigFromEnv({});
		const on = {
			...off,
			enabled: true,
			payouts: { ...off.payouts, enabled: true, items: true },
		};
		const withdrawals = async (config: typeof off, now = PAYOUTS_NOT_BEFORE) =>
			(await applicationsSectionBody(config, now)).withdrawals;
		await FeatureFlagModel.deleteMany({ key: "botWithdrawals" });
		expect(await withdrawals(off)).toBe(false);
		expect(await withdrawals(on)).toBe(true);
		const before = new Date(PAYOUTS_NOT_BEFORE.getTime() - 1);
		expect(await withdrawals(on, before)).toBe(false);
		// Staff pause withdrawals in /admin/flags: the message stops too.
		await FeatureFlagModel.create({ enabled: false, key: "botWithdrawals" });
		try {
			expect(await withdrawals(on)).toBe(false);
		} finally {
			await FeatureFlagModel.deleteMany({ key: "botWithdrawals" });
		}
	});

	test("server, version and sponsor", async () => {
		const sim = await createSimServer(app, {
			address: "203.0.113.7:27015",
			name: "Titan.TF | Sponsored",
		});
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { countryId: "SG", tags: ["mvm"] } }
		);
		await GameVersionModel.create({
			build: 42,
			commit: "abc123",
			major: 3,
			minor: 1,
			releasedAt: new Date("2026-12-23T16:04:36Z"),
			required: true,
			revision: 0,
		});
		const user = await UserModel.create({
			email: "76561198000000301@steam.invalid",
			name: "Sponsor",
			steamId: "76561198000000301",
		});
		const userId = user._id as mongoose.Types.ObjectId;
		await ProfileModel.create({
			name: "Big Sponsor",
			steamId: "76561198000000301",
			userId,
		});
		await StartupOrderModel.create({
			amountCents: 1000,
			gamemode: "MvM",
			ip: "203.0.113.7",
			nextPaymentAt: new Date(Date.now() + 86_400_000),
			number: 1,
			plan: "Monthly",
			region: "SEA",
			status: "active",
			steamId: "76561198000000301",
			userId,
		});
		const boot = await getJson<{
			flat: Record<string, string>;
			sections: Record<string, Record<string, unknown>>;
		}>(sim, "/bootstrap");
		expect(boot.status).toBe(200);
		expect(boot.body.sections.server).toMatchObject({
			address: "203.0.113.7:27015",
			countryId: "SG",
			tags: ["mvm"],
			trust: "official",
		});
		expect(boot.body.sections.version).toMatchObject({
			build: 42,
			releasedAt: "2026-12-23T16:04:36.000Z",
			required: true,
			version: "3.1.0.42",
		});
		expect(boot.body.sections.sponsor).toEqual({
			active: true,
			name: "Big Sponsor",
			steamId: "76561198000000301",
		});
		expect(boot.body.flat["server.trust"]).toBe("official");
		// titan-server sends `afk` in player rows only when this is 1 (#200).
		expect(boot.body.flat["server.readsAfk"]).toBe("1");
		expect(boot.body.flat["sponsor.active"]).toBeDefined();
	});
});
