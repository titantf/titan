// What a move of a stolen account (#246) takes away besides the sessions: the
// sites that may ask who the player is, the secrets of the player's own apps,
// what waits for a removed Discord account, and an emailed sign-in link to an
// address that is no longer theirs.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { tokenIdentifier } from "@hype/auth/plugins/email-link";
import type { AccountMovePreview } from "@hype/contracts/account-moves";

import {
	type Cast,
	call,
	db,
	makeUser,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../../testing/staff-people-harness";

const { auth } = await import("../../../services");
const {
	AccountModel,
	EmailAddressModel,
	OauthAccessTokenModel,
	OauthClientModel,
	OauthConsentModel,
	ProfileModel,
	RateLimitModel,
	SessionModel,
	SupportRelayModel,
} = db;

const ADDRESS = "player@example.com";
const SECRET = "the-old-secret";

let cast: Cast;
let player: TestUser;
let target: TestUser;
let clientId = "";

const move = (removeSignIns: boolean) =>
	call("POST", `/api/admin/users/${player.id}/move`, {
		body: {
			confirm: target.steamId,
			reason: "The old Steam account was stolen",
			removeSignIns,
			toSteamId: target.steamId,
		},
		key: randomUUID(),
		user: cast.root,
	});

const app = () =>
	OauthClientModel.findOne({ clientId }).select("+clientSecret").lean();

const confirmAddress = () =>
	Promise.all([
		EmailAddressModel.create({
			address: ADDRESS,
			userId: player.id,
			verifiedAt: new Date(),
		}),
		ProfileModel.updateOne(
			{ userId: player.id },
			{ $set: { contactEmail: ADDRESS } }
		),
	]);

/** A sign-in link as the plugin stores it, opened by whoever has it. */
async function openLink() {
	const token = randomUUID().replaceAll("-", "").padEnd(48, "a");
	const ctx = await auth.$context;
	await ctx.internalAdapter.createVerificationValue({
		expiresAt: new Date(Date.now() + 60_000),
		identifier: tokenIdentifier(token),
		value: JSON.stringify({ email: ADDRESS, userId: player.id }),
	});
	return await call("POST", "/api/auth/sign-in/email-link/verify", {
		body: { token },
	});
}

beforeAll(async () => {
	cast = await setUpCast();
}, 60_000);
beforeEach(async () => {
	await Promise.all([
		EmailAddressModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
	]);
	player = await makeUser("user");
	target = await makeUser("user");
	clientId = `titan_${randomUUID()}`;
	await AccountModel.create({
		accountId: target.steamId,
		providerId: "steam",
		userId: target.id,
	});
	await OauthClientModel.create({
		clientId,
		clientSecret: SECRET,
		name: "Player's app",
		redirectUris: ["https://example.com/callback"],
		userId: player.id,
	});
	// The app's own token names no player.
	await OauthAccessTokenModel.create({
		clientId,
		expiresAt: new Date(Date.now() + 3_600_000),
		token: randomUUID(),
	});
	await OauthConsentModel.create({ clientId: "a-site", userId: player.id });
});
afterAll(tearDown, 60_000);

test("the preview lists apps and sites, also without an email address", async () => {
	const res = await call(
		"GET",
		`/api/admin/users/${player.id}/move/preview?to=${target.steamId}`,
		{ user: cast.root }
	);
	const { signIns } = (await res.json()) as AccountMovePreview;
	expect(signIns).toEqual({
		apps: ["Player's app"],
		email: null,
		links: [],
		sites: 1,
	});
});

test("a normal move keeps the apps and the sites", async () => {
	expect((await move(false)).status).toBe(200);
	expect(await app()).toMatchObject({
		clientSecret: SECRET,
		redirectUris: ["https://example.com/callback"],
	});
	expect(await OauthConsentModel.countDocuments({ userId: player.id })).toBe(1);
});

test("a stolen account loses the sites and its apps are closed", async () => {
	expect((await move(true)).status).toBe(200);
	const closed = await app();
	expect(closed?.redirectUris).toEqual([]);
	expect(closed?.clientSecret).toBeTruthy();
	expect(closed?.clientSecret).not.toBe(SECRET);
	expect(await OauthAccessTokenModel.countDocuments({ clientId })).toBe(0);
	expect(await OauthConsentModel.countDocuments({ userId: player.id })).toBe(0);
});

test.each([
	["a normal move keeps", false, 1],
	["a stolen account loses", true, 0],
] as const)("%s what waits for its Discord", async (_name, stolen, left) => {
	const discordId = `discord-${player.steamId}`;
	await AccountModel.create({
		accountId: discordId,
		providerId: "discord",
		userId: player.id,
	});
	await SupportRelayModel.create({
		channel: "discord",
		target: discordId,
		text: "Staff replied",
		ticketNumber: 1,
	});
	expect((await move(stolen)).status).toBe(200);
	expect(await SupportRelayModel.countDocuments({ target: discordId })).toBe(
		left
	);
});

test("an emailed link signs in only while the address is still the player's", async () => {
	await confirmAddress();
	expect((await openLink()).status).toBe(200);
	const before = await SessionModel.countDocuments({ userId: player.id });
	await EmailAddressModel.updateOne(
		{ userId: player.id },
		{ $set: { verifiedAt: null } }
	);
	expect((await openLink()).status).toBe(400);
	expect(await SessionModel.countDocuments({ userId: player.id })).toBe(before);
});
