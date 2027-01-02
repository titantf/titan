// A setting changed on the website or in the launcher reaches the game: the
// snapshot holds the newest chat prefix and the write bumps the `settings` rev
// of the player, so a connected server reads it again (issue #668).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { PLAYER_SETTING_DEFAULTS } from "@hype/contracts/player-settings";
import {
	GamePlayerRevModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { GAME_SETTING_KEYS } from "@hype/game-contract";

import type { App } from "../../../app";
import { savePlayerSettings } from "../../core/player-settings";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { A, type Sections } from "./protocol.fixtures";
import { applyChanges } from "./rev-changes";
import { settingsBody } from "./settings";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** A choice on the website, newer than any made in the game before. */
const soon = () => new Date(Date.now() + 1000);

async function connected() {
	const sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	const settings = async () => {
		const snap = await sim.snapshot(A);
		return ((snap.body?.sections ?? {}) as Sections).settings;
	};
	const profile = await ProfileModel.findOne({ steamId: A }).lean();
	if (!profile) {
		throw new Error("no profile");
	}
	return { profileId: profile._id, settings, sim };
}

describe("settings from outside the game", () => {
	test("the game's defaults are the ones of the shared list", () => {
		const body = settingsBody(null) as Record<string, unknown>;
		const list = PLAYER_SETTING_DEFAULTS as Record<string, unknown>;
		for (const key of GAME_SETTING_KEYS) {
			if (key === "chatPrefix") {
				expect(body[key]).toBe(String(list[key]));
			} else if (key in list) {
				expect([key, body[key]]).toEqual([key, list[key]]);
			}
		}
	});

	test("MvM auto-upgrade is on until the player turns it off (#1327)", async () => {
		const { profileId, settings, sim } = await connected();
		expect(await settings()).toMatchObject({ mvmAutoUpgrade: true });
		// The database default of an older release: stored, but nobody chose it.
		await ProfileModel.updateOne(
			{ _id: profileId },
			{ $set: { "gameSettings.mvmAutoUpgrade": false } }
		);
		expect(await settings()).toMatchObject({ mvmAutoUpgrade: true });
		sim.emit("player.settings.set", A, { patch: { mvmAutoUpgrade: 0 } });
		await sim.flush();
		expect(await settings()).toMatchObject({ mvmAutoUpgrade: false });
		await savePlayerSettings(profileId, { mvmAutoUpgrade: true }, soon());
		expect(await settings()).toMatchObject({ mvmAutoUpgrade: true });
	});

	test("an MvM upgrade order from the game or the website reaches the other (#1327)", async () => {
		const { profileId, settings, sim } = await connected();
		// Always sent: the plugin only offers the order when the API knows the key.
		expect(await settings()).toMatchObject({ mvmUpgradeOrder: "" });
		sim.emit("player.settings.set", A, {
			patch: { mvmUpgradeOrder: "6BWC3751dd67" },
		});
		await sim.flush();
		expect(await settings()).toMatchObject({ mvmUpgradeOrder: "6BWC3751dd67" });
		await savePlayerSettings(profileId, { mvmUpgradeOrder: "" }, soon());
		expect(await settings()).toMatchObject({ mvmUpgradeOrder: "" });
	});

	test("the side panel is on Auto until the player picks, in game or on the website (#1419)", async () => {
		const { profileId, settings, sim } = await connected();
		expect(await settings()).toMatchObject({ sidePanel: 1 });
		sim.emit("player.settings.set", A, { patch: { sidePanel: 0 } });
		await sim.flush();
		expect(await settings()).toMatchObject({ sidePanel: 0 });
		await savePlayerSettings(profileId, { sidePanel: 1 }, soon());
		expect(await settings()).toMatchObject({ sidePanel: 1 });
	});

	test("the MvM run timer shows everything until the player changes it, in game or on the website (#1653)", async () => {
		const { profileId, settings, sim } = await connected();
		const defaults = {
			mvmTimer: true,
			mvmTimerClock: 0,
			mvmTimes: true,
			mvmTimesPr: true,
			mvmTimesStars: true,
			mvmTimesWr: true,
		};
		expect(await settings()).toMatchObject(defaults);
		sim.emit("player.settings.set", A, {
			patch: { mvmTimer: 0, mvmTimerClock: 2, mvmTimesWr: 0 },
		});
		await sim.flush();
		expect(await settings()).toMatchObject({
			...defaults,
			mvmTimer: false,
			mvmTimerClock: 2,
			mvmTimesWr: false,
		});
		await savePlayerSettings(
			profileId,
			{ mvmTimer: true, mvmTimerClock: 1, mvmTimes: false },
			new Date(Date.now() + 1000)
		);
		expect(await settings()).toMatchObject({
			...defaults,
			mvmTimerClock: 1,
			mvmTimes: false,
			mvmTimesWr: false,
		});
	});

	test("only a choice is stored for footprints, killstreaks, hats, say sounds, skin weapons and trade ads (#1494, #416, #1549, #1372)", async () => {
		const { profileId, settings, sim } = await connected();
		const defaults = {
			afkAutoplay: true,
			afkServerOffer: true,
			autoHatchEggs: false,
			autoOpenChests: false,
			autoSeed: false,
			buildingHats: true,
			campaignNotifications: true,
			contractSummary: true,
			entranceThemes: true,
			footprints: 0,
			killstreakAmount: 0,
			killstreakEffect: 0,
			killstreakSheen: 0,
			lowPerformance: false,
			mentionSound: 0,
			mentionSoundVolume: 100,
			mentionSounds: true,
			merchantVoices: true,
			music: true,
			petMessages: true,
			roundEndMusic: true,
			roundEndMusicTold: false,
			roundStartMusic: true,
			saySounds: true,
			saySoundsChat: true,
			seasonalMusic: true,
			skinWeapons: true,
			sprayRulesSeen: false,
			strangeHud: true,
			tradeAds: true,
		};
		expect(await settings()).toMatchObject(defaults);
		const stored = await ProfileModel.findById(profileId).lean();
		for (const key of Object.keys(defaults)) {
			expect(stored?.gameSettings ?? {}).not.toHaveProperty(key);
		}
		sim.emit("player.settings.set", A, {
			patch: {
				afkAutoplay: 0,
				afkServerOffer: 0,
				autoHatchEggs: 1,
				autoOpenChests: 1,
				autoSeed: 1,
				buildingHats: 0,
				campaignNotifications: 0,
				contractSummary: 0,
				entranceThemes: 0,
				footprints: 18,
				killstreakAmount: 67,
				killstreakEffect: 7,
				killstreakSheen: 3,
				lowPerformance: 1,
				mentionSound: 3,
				mentionSoundVolume: 40,
				mentionSounds: 0,
				merchantVoices: 0,
				music: 0,
				petMessages: 0,
				roundEndMusic: 0,
				roundEndMusicTold: 1,
				roundStartMusic: 0,
				saySounds: 0,
				seasonalMusic: 0,
				skinWeapons: 0,
				sprayRulesSeen: 1,
				strangeHud: 0,
				tradeAds: 0,
			},
		});
		await sim.flush();
		expect(await settings()).toMatchObject({
			afkAutoplay: false,
			afkServerOffer: false,
			autoHatchEggs: true,
			autoOpenChests: true,
			autoSeed: true,
			buildingHats: false,
			campaignNotifications: false,
			contractSummary: false,
			entranceThemes: false,
			footprints: 18,
			killstreakAmount: 67,
			killstreakEffect: 7,
			killstreakSheen: 3,
			lowPerformance: true,
			mentionSound: 3,
			mentionSoundVolume: 40,
			mentionSounds: false,
			merchantVoices: false,
			petMessages: false,
			roundEndMusic: false,
			roundEndMusicTold: true,
			roundStartMusic: false,
			saySounds: false,
			saySoundsChat: true,
			seasonalMusic: false,
			skinWeapons: false,
			sprayRulesSeen: true,
			strangeHud: false,
			tradeAds: false,
		});
	});

	test("sizes and glow follow the account; a missing or broken value is the normal look (#1376)", async () => {
		const { profileId, settings, sim } = await connected();
		const normal = {
			bodySize: 0,
			glow: false,
			handSize: 0,
			headSize: 0,
			torsoSize: 0,
		};
		expect(await settings()).toMatchObject(normal);
		const stored = await ProfileModel.findById(profileId).lean();
		for (const key of Object.keys(normal)) {
			expect(stored?.gameSettings ?? {}).not.toHaveProperty(key);
		}
		sim.emit("player.settings.set", A, {
			patch: { bodySize: 2, glow: 1, headSize: 4 },
		});
		await sim.flush();
		expect(await settings()).toMatchObject({
			...normal,
			bodySize: 2,
			glow: true,
			headSize: 4,
		});
		// The newest choice wins, wherever it was made.
		await savePlayerSettings(profileId, { bodySize: 0, glow: false }, soon());
		expect(await settings()).toMatchObject({ ...normal, headSize: 4 });
		expect(
			settingsBody({ gameSettings: { bodySize: 9, glow: "yes" } })
		).toMatchObject(normal);
	});

	test("the choices of the servers' own plugins follow the account (#1828)", async () => {
		const { profileId, settings, sim } = await connected();
		const start = {
			amplifier: false,
			engineerPads: false,
			maHints: true,
			tradeChat: true,
			voicePitch: 100,
			zombieSkin: false,
		};
		// Always sent: titan-cosmetics only keeps what the API knows.
		expect(await settings()).toMatchObject(start);
		const stored = await ProfileModel.findById(profileId).lean();
		for (const key of Object.keys(start)) {
			expect(stored?.gameSettings ?? {}).not.toHaveProperty(key);
		}
		sim.emit("player.settings.set", A, {
			patch: { amplifier: 1, voicePitch: 130, zombieSkin: 1 },
		});
		await sim.flush();
		const chosen = {
			...start,
			amplifier: true,
			voicePitch: 130,
			zombieSkin: true,
		};
		expect(await settings()).toMatchObject(chosen);
		// The choices of an old server come with their time: they count when the
		// account has none yet, and lose to one made on the account since.
		const now = Math.floor(Date.now() / 1000);
		await savePlayerSettings(
			profileId,
			{ tradeChat: true },
			new Date((now - 1000) * 1000)
		);
		for (const patch of [
			{ maHints: 0 },
			{ engineerPads: 1 },
			{ tradeChat: 0 },
		]) {
			sim.emit("player.settings.set", A, { at: now - 5000, patch });
		}
		await sim.flush();
		expect(await settings()).toMatchObject({
			...chosen,
			engineerPads: true,
			maHints: false,
		});
		expect(
			settingsBody({ gameSettings: { maHints: "no", voicePitch: 900 } })
		).toMatchObject(start);
	});

	test("the level HUD position follows the account and stays on screen (#120)", async () => {
		const { profileId, settings, sim } = await connected();
		const top = { levelHudX: 3, levelHudY: 3 };
		// Always sent: !settings only offers the position when the API knows it.
		expect(await settings()).toMatchObject(top);
		const stored = await ProfileModel.findById(profileId).lean();
		for (const key of Object.keys(top)) {
			expect(stored?.gameSettings ?? {}).not.toHaveProperty(key);
		}
		sim.emit("player.settings.set", A, {
			patch: { levelHudX: 40, levelHudY: 100 },
		});
		await sim.flush();
		const moved = { levelHudX: 40, levelHudY: 100 };
		expect(await settings()).toMatchObject(moved);
		// The reset of the website, and of the menu, saves the default.
		await savePlayerSettings(profileId, top, new Date(Date.now() + 1000));
		expect(await settings()).toMatchObject(top);
		expect(
			settingsBody({ gameSettings: { levelHudX: 250, levelHudY: -1 } })
		).toMatchObject(top);
	});

	test("a choice carried over from a game server counts from when it was made (#1494)", async () => {
		const { profileId, settings, sim } = await connected();
		const now = Math.floor(Date.now() / 1000);
		const carry = async (footprints: number, at: number) => {
			sim.emit("player.settings.set", A, { at, patch: { footprints } });
			await sim.flush();
		};
		await carry(2, now - 5000);
		expect(await settings()).toMatchObject({ footprints: 2 });
		// Another server's older choice arrives later: the newest stays.
		await carry(4, now - 9000);
		expect(await settings()).toMatchObject({ footprints: 2 });
		await carry(5, now - 3000);
		expect(await settings()).toMatchObject({ footprints: 5 });
		// A choice made on the website since then beats it.
		await savePlayerSettings(
			profileId,
			{ footprints: 7 },
			new Date((now - 2000) * 1000)
		);
		await carry(6, now - 2500);
		expect(await settings()).toMatchObject({ footprints: 7 });
		// A server clock ahead of the event cannot block later choices.
		await carry(8, now + 90_000);
		await savePlayerSettings(
			profileId,
			{ footprints: 9 },
			new Date(Date.now() + 1000)
		);
		expect(await settings()).toMatchObject({ footprints: 9 });
	});

	test("the pet with its breed, dye and name follows the account (#419)", async () => {
		const { profileId, settings, sim } = await connected();
		const none = { petDye: 0, petName: "", petSkin: 0, petType: 0 };
		// Always sent: the plugin only keeps pets when the API knows them.
		expect(await settings()).toMatchObject(none);
		const stored = await ProfileModel.findById(profileId).lean();
		for (const key of Object.keys(none)) {
			expect(stored?.gameSettings ?? {}).not.toHaveProperty(key);
		}
		const now = Math.floor(Date.now() / 1000);
		const carry = async (petType: number, petSkin: number, at: number) => {
			sim.emit("player.settings.set", A, { at, patch: { petSkin, petType } });
			await sim.flush();
		};
		await carry(119, 39, now - 5000);
		// Another server's older pet arrives later, then a newer one of no breed.
		await carry(35, 2, now - 9000);
		expect(await settings()).toMatchObject({ petSkin: 39, petType: 119 });
		await carry(7, 0, now - 3000);
		expect(await settings()).toMatchObject({ petSkin: 0, petType: 7 });
		sim.emit("player.settings.set", A, {
			patch: { petDye: 12, petName: "Pierożek", petType: 0 },
		});
		await sim.flush();
		expect(await settings()).toMatchObject({
			petDye: 12,
			petName: "Pierożek",
			petSkin: 0,
			petType: 0,
		});
	});

	test("the snapshot holds the newest chat prefix, None included", async () => {
		const { profileId, settings, sim } = await connected();
		expect(await settings()).toMatchObject({ chatPrefix: "1", levelTiers: 1 });
		sim.emit("player.settings.set", A, { patch: { chatPrefix: "5" } });
		await sim.flush();
		expect(await settings()).toMatchObject({ chatPrefix: "5", levelTiers: 5 });
		await savePlayerSettings(
			profileId,
			{ chatPrefix: -1, radioVolume: 30 },
			new Date(Date.now() + 1000)
		);
		expect(await settings()).toMatchObject({
			chatPrefix: "-1",
			levelTiers: 1,
			radioVolume: 30,
		});
	});

	test("a game server stores only a chat prefix the player may pick (#729)", async () => {
		const { settings, sim } = await connected();
		sim.emit("player.settings.set", A, {
			patch: { chatPrefix: "23", levelTiers: 24 },
		});
		await sim.flush();
		expect(await settings()).toMatchObject({ chatPrefix: "1", levelTiers: 1 });
		await UserModel.updateOne({ steamId: A }, { $set: { role: "admin" } });
		sim.emit("player.settings.set", A, { patch: { chatPrefix: "23" } });
		await sim.flush();
		expect(await settings()).toMatchObject({
			chatPrefix: "23",
			levelTiers: 23,
		});
	});

	test("a game server stores the Title prefix only for a player with a title (#814)", async () => {
		// Loaded once the test env is set (testing/setup.ts).
		const { ensureGrant, ensureTitleDefinition, revokeGrant } = await import(
			"../../titles/grants"
		);
		const { profileId, settings, sim } = await connected();
		const pick = async () => {
			sim.emit("player.settings.set", A, { patch: { chatPrefix: "32" } });
			await sim.flush();
			return ((await settings()) as { chatPrefix?: string }).chatPrefix;
		};
		expect(await pick()).toBe("1");
		const profile = await ProfileModel.findById(profileId).lean();
		const userId = String(profile?.userId);
		await ensureTitleDefinition({ color: "4FE3D0", key: "hero", text: "Hero" });
		await ensureGrant({ key: "hero", silent: true, source: "test", userId });
		const prefixes = async () => {
			const snap = await sim.snapshot(A, { sections: ["social"] });
			const { social } = (snap.body?.sections ?? {}) as Sections;
			return (social as { prefixes: { title: { text: string } } }).prefixes;
		};
		expect((await prefixes()).title.text).toBe("Hero");
		expect(await pick()).toBe("32");
		// Taken away: the game gets no text, so the line shows the level tier.
		await revokeGrant({ key: "hero", userId });
		expect((await prefixes()).title.text).toBe("");
	});

	test("a website write bumps the settings rev", async () => {
		const { profileId } = await connected();
		const rev = async () =>
			(
				(await GamePlayerRevModel.findOne({ steamId: A }).lean())
					?.revs as unknown as Record<string, string> | undefined
			)?.settings;
		const change = (fields: Record<string, unknown>, second: number) =>
			applyChanges([
				{
					_id: { second },
					clusterTime: new mongoose.mongo.Timestamp({ i: 1, t: second }),
					documentKey: { _id: profileId },
					ns: { coll: ProfileModel.collection.collectionName },
					operationType: "update",
					updateDescription: { updatedFields: fields },
				},
			]);
		await change({ "settings.dark": 1 }, 1_900_000_000);
		expect(await rev()).not.toBe("1900000000000001");
		await change({ "gameSettings.snow": false }, 1_900_000_001);
		expect(await rev()).toBe("1900000001000001");
	});
});
