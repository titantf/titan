// bun test packages/auth/src/plugins/steam-openid-fields.test.ts
// The one reader of a Steam callback's openid.* fields: a repeated or
// look-alike key refuses the callback, and the body for Steam is built from
// the very values the local checks read.
import { describe, expect, test } from "bun:test";

import {
	checkAuthenticationBody,
	OPENID_FIELD_NAMES,
	readOpenIdFields,
} from "./steam-openid-fields";

const GENUINE = "https://steamcommunity.com/openid/id/76561198000000001";
const VICTIM = "https://steamcommunity.com/openid/id/76561198000000002";

/** A genuine assertion as a raw query string (keys and values encoded). */
function genuineQuery(): string {
	return new URLSearchParams({
		"openid.assoc_handle": "1234567890",
		"openid.claimed_id": GENUINE,
		"openid.identity": GENUINE,
		"openid.mode": "id_res",
		"openid.ns": "http://specs.openid.net/auth/2.0",
		"openid.op_endpoint": "https://steamcommunity.com/openid/login",
		"openid.response_nonce": "2026-12-07T00:00:00Zabc",
		"openid.return_to": "http://localhost:3000/api/auth/steam/callback?state=s",
		"openid.sig": "c2ln",
		"openid.signed":
			"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
	}).toString();
}

const victimPair = (claimedKey: string, identityKey: string) =>
	`${claimedKey}=${encodeURIComponent(VICTIM)}&${identityKey}=${encodeURIComponent(VICTIM)}`;

const read = (query: string) => readOpenIdFields(new URLSearchParams(query));

describe("readOpenIdFields", () => {
	test("accepts a genuine assertion and ignores other parameters", () => {
		const result = read(`state=abc&${genuineQuery()}&utm_source=x`);
		expect(result.ok).toBe(true);
		if (!result.ok) {
			return;
		}
		expect(result.fields.get("openid.claimed_id")).toBe(GENUINE);
		expect(result.fields.has("state")).toBe(false);
		expect(result.fields.has("utm_source")).toBe(false);
		for (const key of result.fields.keys()) {
			expect(OPENID_FIELD_NAMES.has(key)).toBe(true);
		}
	});

	test("refuses another SteamID placed BEFORE the genuine values", () => {
		const pair = victimPair("openid.claimed_id", "openid.identity");
		expect(read(`state=abc&${pair}&${genuineQuery()}`)).toEqual({
			ok: false,
			reason: "repeated",
		});
	});

	test("refuses another SteamID placed AFTER the genuine values", () => {
		const pair = victimPair("openid.claimed_id", "openid.identity");
		expect(read(`state=abc&${genuineQuery()}&${pair}`)).toEqual({
			ok: false,
			reason: "repeated",
		});
	});

	test("refuses a repeated key written with an encoded dot", () => {
		const pair = victimPair("openid%2Eclaimed_id", "openid%2Eidentity");
		expect(read(`${pair}&${genuineQuery()}`)).toEqual({
			ok: false,
			reason: "repeated",
		});
		expect(read(`${genuineQuery()}&${pair}`)).toEqual({
			ok: false,
			reason: "repeated",
		});
	});

	test("refuses a repeat of any field, also with the same value", () => {
		for (const key of ["openid.sig", "openid.signed", "openid.return_to"]) {
			const value = new URLSearchParams(genuineQuery()).get(key) ?? "";
			const repeat = `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
			expect(read(`${genuineQuery()}&${repeat}`)).toEqual({
				ok: false,
				reason: "repeated",
			});
		}
	});

	test("refuses keys that only look like a protocol field", () => {
		const lookAlikes = [
			"OpenID.claimed_id",
			"OPENID.CLAIMED_ID",
			"openid_claimed_id",
			"openid.claimed.id",
			"openid.claimed_id%20",
			"%20openid.claimed_id",
			"openid.claimed_id%5B%5D",
			"openid.claimed_id%00",
			"openid.ns.sreg",
			"openid.unknown",
		];
		for (const key of lookAlikes) {
			const extra = `${key}=${encodeURIComponent(VICTIM)}`;
			expect(read(`${extra}&${genuineQuery()}`)).toEqual({
				ok: false,
				reason: "unknown",
			});
			expect(read(`${genuineQuery()}&${extra}`)).toEqual({
				ok: false,
				reason: "unknown",
			});
		}
	});
});

describe("checkAuthenticationBody", () => {
	test("sends Steam exactly the values that were read, mode replaced", () => {
		const result = read(`state=abc&${genuineQuery()}`);
		expect(result.ok).toBe(true);
		if (!result.ok) {
			return;
		}
		const body = checkAuthenticationBody(result.fields);
		expect(body.get("openid.mode")).toBe("check_authentication");
		expect(body.has("state")).toBe(false);
		const keys = [...body.keys()];
		expect(new Set(keys).size).toBe(keys.length);
		expect(keys.sort()).toEqual([...result.fields.keys()].sort());
		for (const [key, value] of result.fields) {
			if (key !== "openid.mode") {
				expect(body.getAll(key)).toEqual([value]);
			}
		}
	});
});
