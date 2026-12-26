// Role-grant sync (scheduled vs. console-authoritative), legacy token expansion, global
// search sections, response DTOs and the device-session prune job.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	DELETED,
	DeviceSessionModel,
	EmoteModel,
	ForumThreadModel,
	itemSearchName,
	mongoose,
	PostModel,
	ProfileModel,
	RoleGrantModel,
	SessionModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import { pruneDeviceSessions } from "../../jobs/pkg-core";
import { clearCache } from "../stats/cache";
import { toMeProfileDto, toNotificationDto } from "./dto";
import {
	expandLegacyTokens,
	renderMarkdownWithTokens,
	renderRichText,
} from "./format";
import { syncRoleGrant } from "./roles";
import { globalSearch } from "./search";
import "./search-providers";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
const { ObjectId } = mongoose.Types;

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all([
		UserModel.init(),
		RoleGrantModel.init(),
		ProfileModel.init(),
		// The search providers need the text / collated indexes before the
		// first query; a background autoIndex build loses that race under a
		// loaded mongod ($text → "text index required" → empty section).
		PostModel.init(),
		ForumThreadModel.init(),
		StoreItemModel.init(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

let seq = 0;
async function makeUser(role: string) {
	seq += 1;
	const steamId = String(76_561_198_100_000_000n + BigInt(seq));
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: `u${seq}`,
		role,
		steamId,
	});
	return { id: user._id, steamId };
}

const roleOf = async (steamId: string) =>
	(await UserModel.findOne({ steamId }).lean())?.role;

const HOUR = 3_600_000;

describe("syncRoleGrant", () => {
	test("an active grant raises the role but never lowers a higher one", async () => {
		const u = await makeUser("user");
		await RoleGrantModel.create({ flags: "o", steamId: u.steamId });
		await syncRoleGrant(u.steamId);
		expect(await roleOf(u.steamId)).toBe("mod");

		const admin = await makeUser("admin");
		await RoleGrantModel.create({ flags: "o", steamId: admin.steamId });
		await syncRoleGrant(admin.steamId);
		expect(await roleOf(admin.steamId)).toBe("admin");
	});

	test("an expired grant demotes only the role it conferred", async () => {
		const u = await makeUser("mod");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() - HOUR),
			flags: "o",
			steamId: u.steamId,
		});
		await syncRoleGrant(u.steamId);
		expect(await roleOf(u.steamId)).toBe("user");

		// Promoted elsewhere to admin: an old mod grant expiring keeps admin.
		const promoted = await makeUser("admin");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() - HOUR),
			flags: "o",
			steamId: promoted.steamId,
		});
		await syncRoleGrant(promoted.steamId);
		expect(await roleOf(promoted.steamId)).toBe("admin");
	});

	test("an authoritative (console) sync sets exactly the granted role", async () => {
		const u = await makeUser("admin");
		await RoleGrantModel.create({ flags: "o", steamId: u.steamId });
		await syncRoleGrant(u.steamId);
		expect(await roleOf(u.steamId)).toBe("admin");
		await syncRoleGrant(u.steamId, new Date(), { authoritative: true });
		expect(await roleOf(u.steamId)).toBe("mod");
	});
});

describe("legacy tokens", () => {
	beforeAll(async () => {
		await EmoteModel.create({
			image: "https://cdn.example.com/kappa.png",
			name: "Kappa",
			steamId: "76561198000000001",
		});
		await EmoteModel.create({
			image: "javascript:alert(1)",
			name: "evil",
			steamId: "76561198000000001",
		});
	});

	test("expands emotes (case-insensitive), !thread and !item; leaves code alone", async () => {
		const out = await expandLegacyTokens(
			"hi :kappa: :evil: :nope: !thread abc123 and !item 42 `:kappa: !thread x`"
		);
		expect(out).toContain("![:kappa:](https://cdn.example.com/kappa.png)");
		expect(out).toContain(":evil:");
		expect(out).not.toContain("javascript:");
		expect(out).toContain(":nope:");
		expect(out).toContain("[Thread #abc123](/forum/thread/abc123)");
		expect(out).toContain("[Item #42](/inventory?item=42)");
		expect(out).toContain("`:kappa: !thread x`");
	});

	test("renderMarkdownWithTokens (lib/sanitize surfaces) expands too", async () => {
		const html = await renderMarkdownWithTokens("see !thread t1 :Kappa:");
		expect(html).toContain('href="/forum/thread/t1"');
		expect(html).toContain('src="https://cdn.example.com/kappa.png"');
	});

	test("renderRichText emits a sanitized emote image", async () => {
		const html = await renderRichText("gg :Kappa:");
		expect(html).toContain('class="emote"');
		expect(html).toContain('src="https://cdn.example.com/kappa.png"');
	});
});

describe("global search sections", () => {
	test("finds players, items, posts and threads, the best match first", async () => {
		const author = new ObjectId();
		await ProfileModel.create({
			name: "Zebrafan",
			steamId: "76561198000000777",
			userId: author,
		});
		await StoreItemModel.collection.insertOne({
			name: "Zebra Hat",
			quality: "Unique",
			searchName: itemSearchName("Unique", "Zebra Hat"),
			type: "hat",
		});
		await PostModel.collection.insertOne({
			authorId: author,
			createdAt: new Date(),
			deleted: DELETED.visible,
			kind: "user",
			// Phrase $text search matches whole words ("zebras" would not match).
			message: "I love zebra stripes",
		});
		await PostModel.collection.insertOne({
			authorId: author,
			createdAt: new Date(),
			deleted: DELETED.author,
			kind: "user",
			message: "deleted zebra",
		});
		await ForumThreadModel.collection.insertOne({
			authorId: author,
			deleted: DELETED.visible,
			message: "body",
			title: "Zebra guide",
			viewCount: 3,
		});
		// Names are read once per few minutes; another file may have read them.
		clearCache("search:names:");
		clearCache("items:catalog:");
		const sections = await globalSearch("zebra");
		const keys = sections.map((s) => s.key);
		// Found by its name goes before found in its text.
		expect(keys.indexOf("items")).toBeLessThan(keys.indexOf("activity"));
		const byKey = Object.fromEntries(sections.map((s) => [s.key, s.items]));
		expect(byKey.players?.[0]?.title).toBe("Zebrafan");
		expect(byKey.items?.[0]?.title).toBe("Zebra Hat");
		expect(byKey.items?.[0]?.href).toStartWith("/items/");
		expect(byKey.activity).toHaveLength(1);
		expect(byKey.activity?.[0]?.description).toBe("Zebrafan");
		expect(byKey.forum?.[0]?.title).toBe("Zebra guide");
		expect(await globalSearch("a")).toEqual([]);
	});

	test("regex metacharacters are literal", async () => {
		const sections = await globalSearch(".*.*");
		for (const s of sections) {
			expect(s.items).toEqual([]);
		}
	});
});

describe("DTOs", () => {
	test("a party's notification says which party, and nothing else of it", () => {
		const n = toNotificationDto(
			{
				_id: new ObjectId(),
				payload: { href: "/servers#party", partyId: "p1", secret: "x" },
				type: "party.invite",
			},
			"/servers#party"
		);
		expect(n.partyId).toBe("p1");
		expect(n).not.toHaveProperty("payload");
	});

	test("notification and profile DTOs never expose _id/__v", () => {
		const n = toNotificationDto(
			{
				__v: 0,
				_id: new ObjectId(),
				createdAt: new Date(0),
				read: true,
				recipientId: new ObjectId(),
				title: "t",
			} as never,
			"/x"
		);
		expect(Object.keys(n)).not.toContain("_id");
		expect(Object.keys(n)).not.toContain("recipientId");
		expect(n.href).toBe("/x");
		expect(n).not.toHaveProperty("partyId");
		const p = toMeProfileDto({
			__v: 0,
			_id: new ObjectId(),
			nameColor: "javascript",
			secretKey: "hunter22",
			steamId: "76561198000000001",
		} as never);
		expect(Object.keys(p)).not.toContain("secretKey");
		expect(p.nameColor).toBe("");
		expect(typeof p.id).toBe("string");
	});
});

describe("core-prune-device-sessions", () => {
	test("keyset scan removes dead rows behind more than one batch of live ones", async () => {
		const userId = new ObjectId();
		// 1,000+ live device rows first (more than one batch), then dead ones.
		const live = await SessionModel.collection.insertMany(
			Array.from({ length: 1001 }, (_, i) => ({
				createdAt: new Date(),
				expiresAt: new Date(Date.now() + HOUR),
				token: `live-${i}`,
				updatedAt: new Date(),
				userId,
			}))
		);
		await DeviceSessionModel.collection.insertMany(
			Object.values(live.insertedIds).map((sessionId) => ({
				sessionId,
				userId,
			}))
		);
		await DeviceSessionModel.collection.insertMany(
			Array.from({ length: 5 }, () => ({ sessionId: new ObjectId(), userId }))
		);
		const controller = new AbortController();
		const result = await pruneDeviceSessions.run({
			log: () => undefined,
			signal: controller.signal,
		} as never);
		expect(result).toMatchObject({ removed: 5, scanned: 1006 });
		expect(await DeviceSessionModel.countDocuments({ userId })).toBe(1001);
	});
});
