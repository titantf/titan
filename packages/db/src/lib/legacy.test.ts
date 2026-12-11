// `exemptLegacy`: imported legacy documents may lack values (or hold values)
// the rules for new documents reject; new documents are validated as before.
import { describe, expect, test } from "bun:test";
import { Schema, Types } from "mongoose";
import { ServerLogModel } from "../models/admin";
import { GiveawayModel, LotteryModel, SafeModel } from "../models/casino";
import { ForumThreadModel } from "../models/forum";
import { MarketListingModel, MysteryboxModel } from "../models/market";
import { CampaignModel } from "../models/progression";
import { exemptLegacy, isLegacyDocument, legacyPlugin } from "./legacy";
import { defineModel } from "./model";

/** Validation error paths of a document (empty when valid). */
async function invalidPaths(doc: {
	validate: () => Promise<unknown>;
}): Promise<string[]> {
	try {
		await doc.validate();
		return [];
	} catch (err) {
		return Object.keys((err as { errors?: object }).errors ?? {}).sort();
	}
}

const oid = () => new Types.ObjectId();

describe("exemptLegacy", () => {
	test("isLegacyDocument", () => {
		expect(isLegacyDocument({ legacyId: 0 })).toBe(true);
		expect(isLegacyDocument({ legacyId: "h:abc" })).toBe(true);
		expect(isLegacyDocument({ legacyId: null })).toBe(false);
		expect(isLegacyDocument({})).toBe(false);
		expect(isLegacyDocument(null)).toBe(false);
	});

	test("relaxes only the listed rules, only for imported documents", async () => {
		const schema = new Schema({
			code: { maxlength: 4, type: String },
			name: { maxlength: 3, required: true, type: String },
			price: { min: 1, required: true, type: Number },
		});
		schema.plugin(legacyPlugin);
		exemptLegacy(schema, { name: ["maxlength"], price: ["required", "min"] });
		const Model = defineModel("ExemptLegacyProbe", schema);

		expect(await invalidPaths(new Model({ name: "abcd", price: 0 }))).toEqual([
			"name",
			"price",
		]);
		expect(await invalidPaths(new Model({ name: "abc" }))).toEqual(["price"]);
		expect(await invalidPaths(new Model({ name: "abc", price: 1 }))).toEqual(
			[]
		);
		// imported: long name, price 0 and a missing price are kept
		expect(
			await invalidPaths(new Model({ legacyId: 7, name: "abcd", price: 0 }))
		).toEqual([]);
		expect(await invalidPaths(new Model({ legacyId: 8, name: "abc" }))).toEqual(
			[]
		);
		// rules not listed still apply to imported documents
		expect(
			await invalidPaths(new Model({ code: "abcde", legacyId: 9, name: "a" }))
		).toEqual(["code"]);
		// a missing name is still required
		expect(await invalidPaths(new Model({ legacyId: 10, price: 1 }))).toEqual([
			"name",
		]);
	});

	test("rejects unknown paths and rules the path does not have", () => {
		const schema = new Schema({ a: { type: Number } });
		expect(() => exemptLegacy(schema, { b: ["required"] })).toThrow(
			"unknown path b"
		);
		expect(() => exemptLegacy(schema, { a: ["min"] })).toThrow("has no min");
		expect(() => exemptLegacy(schema, { a: ["required"] })).toThrow(
			"has no required"
		);
	});

	test("replaces the required validator and keeps its message", async () => {
		const schema = new Schema({
			name: { required: [true, "a name is needed"], type: String },
		});
		schema.plugin(legacyPlugin);
		exemptLegacy(schema, { name: ["required"] });
		const { validators } = schema.path("name") as unknown as {
			validators: { type?: string }[];
		};
		expect(validators.filter((v) => v.type === "required")).toHaveLength(1);
		const Model = defineModel("ExemptLegacyRequiredProbe", schema);
		let message: string | undefined;
		try {
			await new Model({ name: "" }).validate();
		} catch (err) {
			const { errors } = err as {
				errors: Partial<Record<string, { message: string }>>;
			};
			message = errors.name?.message;
		}
		expect(message).toBe("a name is needed");
		// an empty string counts as missing for strings: legacy keeps it
		expect(await invalidPaths(new Model({ legacyId: 1, name: "" }))).toEqual(
			[]
		);
	});
});

describe("models that keep legacy rows", () => {
	// dry run: 273 lotteries and 136 giveaways had no seeds
	test("lotteries and giveaways without seeds: legacy only", async () => {
		const lottery = {
			drawAt: new Date("2018-09-29T16:00:00Z"),
			number: 1,
			pot: 14_155_639,
			status: "drawn",
		};
		expect(await invalidPaths(new LotteryModel(lottery))).toEqual([
			"clientSeed",
			"serverSeed",
			"serverSeedHash",
		]);
		expect(
			await invalidPaths(new LotteryModel({ ...lottery, legacyId: 1 }))
		).toEqual([]);
		const giveaway = {
			durationSec: 86_400,
			endsAt: new Date("2018-09-25T12:50:45Z"),
			hostId: oid(),
			number: 1,
			title: "Giveaway",
		};
		expect(await invalidPaths(new GiveawayModel(giveaway))).toEqual([
			"clientSeed",
			"serverSeed",
			"serverSeedHash",
		]);
		expect(
			await invalidPaths(new GiveawayModel({ ...giveaway, legacyId: 1 }))
		).toEqual([]);
	});

	test("safes without hash and seeds: legacy only", async () => {
		const safe = { code: 1234, number: 15 };
		expect(await invalidPaths(new SafeModel(safe))).toEqual([
			"hash",
			"publicSeed",
			"serverSeed",
		]);
		expect(
			await invalidPaths(new SafeModel({ ...safe, legacyId: 15 }))
		).toEqual([]);
	});

	test("mystery boxes: $0, no price, long name and message stay legacy only", async () => {
		const box = { name: "Box", price: 0, sellerId: oid() };
		expect(await invalidPaths(new MysteryboxModel(box))).toEqual(["price"]);
		expect(
			await invalidPaths(new MysteryboxModel({ ...box, legacyId: 8 }))
		).toEqual([]);
		const long = {
			message: "m".repeat(524),
			name: "n".repeat(68),
			price: 4999,
			sellerId: oid(),
		};
		expect(await invalidPaths(new MysteryboxModel(long))).toEqual([
			"message",
			"name",
		]);
		expect(
			await invalidPaths(new MysteryboxModel({ ...long, legacyId: 39 }))
		).toEqual([]);
		const unpriced = { name: "box", sellerId: oid() };
		expect(await invalidPaths(new MysteryboxModel(unpriced))).toEqual([
			"price",
		]);
		expect(
			await invalidPaths(new MysteryboxModel({ ...unpriced, legacyId: 130 }))
		).toEqual([]);
	});

	test("market listings without a price: legacy only, price still at least 1", async () => {
		const listing = { itemId: oid(), sellerId: oid() };
		expect(await invalidPaths(new MarketListingModel(listing))).toEqual([
			"price",
		]);
		expect(
			await invalidPaths(new MarketListingModel({ ...listing, legacyId: 5599 }))
		).toEqual([]);
		expect(
			await invalidPaths(
				new MarketListingModel({ ...listing, legacyId: 5599, price: 0 })
			)
		).toEqual(["price"]);
	});

	test("empty server log, authorless thread, undated campaign: legacy only", async () => {
		expect(await invalidPaths(new ServerLogModel({ message: "" }))).toEqual([
			"message",
		]);
		expect(
			await invalidPaths(new ServerLogModel({ legacyId: 107_397, message: "" }))
		).toEqual([]);
		const thread = { title: "Welcome" };
		expect(await invalidPaths(new ForumThreadModel(thread))).toEqual([
			"authorId",
			"steamId",
		]);
		expect(
			await invalidPaths(new ForumThreadModel({ ...thread, legacyId: 2 }))
		).toEqual([]);
		const campaign = { name: "Campaign", slug: "campaign" };
		expect(await invalidPaths(new CampaignModel(campaign))).toEqual([
			"endsAt",
			"startsAt",
		]);
		expect(
			await invalidPaths(new CampaignModel({ ...campaign, legacyId: 3 }))
		).toEqual([]);
	});
});
