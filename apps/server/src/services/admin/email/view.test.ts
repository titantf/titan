// Staff email without a database or network: handle rules, masking, and how
// saved addresses and Cloudflare's rules become the page's view.
import { describe, expect, test } from "bun:test";
import {
	maskEmail,
	normalizeStaffHandle,
	STAFF_EMAIL_RESERVED,
	staffEmailInputSchema,
	staffHandleProblem,
} from "@hype/contracts/staff-email";

import type { CfAddress, CfRule } from "./cloudflare";
import type { AliasRecord, StaffPerson } from "./view";
import { buildBoard, hypeRuleName, markerUserId, recordView } from "./view";

const D = "titan.tf";
const ME = "a".repeat(24);
const OTHER = "b".repeat(24);
const THIRD = "c".repeat(24);

const rule = (
	id: string,
	to: string,
	forward: string,
	extra: Partial<CfRule> = {}
): CfRule => ({
	actions: [{ type: "forward", value: [forward] }],
	enabled: true,
	id,
	matchers: [{ field: "to", type: "literal", value: to }],
	name: "hand made",
	priority: 0,
	...extra,
});
const address = (email: string, verified: boolean): CfAddress => ({
	email,
	id: `id-${email}`,
	verified: verified ? "2026-12-11T10:00:00.000Z" : null,
});
const person = (id: string, name: string, nickname = ""): StaffPerson => ({
	id,
	image: null,
	name,
	nickname,
	role: "admin",
});
const record = (fields: Partial<AliasRecord> = {}): AliasRecord => ({
	destination: "me@gmail.com",
	handle: "myst",
	origin: "hype",
	ruleId: null,
	updatedAt: null,
	userId: ME,
	...fields,
});

describe("handles", () => {
	test("lower case letters, digits and . - _ between 2 and 32 characters", () => {
		for (const ok of ["myst", "jo", "a.b", "a-b_c", "x1", "a".repeat(32)]) {
			expect(staffHandleProblem(ok)).toBeNull();
		}
		for (const bad of [
			"a",
			"a".repeat(33),
			"-ab",
			"ab.",
			"a..b",
			"Myst",
			"my st",
			"jö",
			"a+b",
			"a@b",
		]) {
			expect(staffHandleProblem(bad)).not.toBeNull();
		}
	});

	test("every reserved team mailbox is refused", () => {
		for (const name of STAFF_EMAIL_RESERVED) {
			expect(staffHandleProblem(name)).toContain("team mailbox");
		}
		expect(STAFF_EMAIL_RESERVED).toContain("no-reply");
		expect(STAFF_EMAIL_RESERVED).toContain("dmarc");
	});

	test("normalizing trims, lower-cases and drops a pasted domain", () => {
		expect(normalizeStaffHandle("  Myst@Titan.TF ", D)).toBe("myst");
		expect(normalizeStaffHandle("Myst", D)).toBe("myst");
		expect(normalizeStaffHandle("myst@gmail.com", D)).toBe("myst@gmail.com");
	});

	test("the destination is lower-cased and must be an address", () => {
		expect(
			staffEmailInputSchema.parse({
				destination: " Me@Gmail.com ",
				handle: "x",
			}).destination
		).toBe("me@gmail.com");
		expect(
			staffEmailInputSchema.safeParse({ destination: "nope", handle: "x" })
				.success
		).toBe(false);
	});

	test("masking keeps the first letter and the domain", () => {
		expect(maskEmail("myst@gmail.com")).toBe("m***@gmail.com");
		expect(maskEmail("broken")).toBe("***");
	});
});

describe("hype rule names", () => {
	test("name the user, so a lost row is found again", () => {
		const name = hypeRuleName("myst@titan.tf", ME);
		expect(markerUserId(rule("r", "myst@titan.tf", "x@y.z", { name }))).toBe(
			ME
		);
		expect(markerUserId(rule("r", "myst@titan.tf", "x@y.z"))).toBeNull();
		expect(
			markerUserId(rule("r", "x@titan.tf", "x@y.z", { name: `(user ${ME})` }))
		).toBeNull();
	});
});

describe("recordView", () => {
	const viewer = { id: ME, root: false };

	test("waiting until the destination is verified", () => {
		const view = recordView(
			record(),
			{ addresses: [address("me@gmail.com", false)], rules: [] },
			D,
			viewer
		);
		expect(view.state).toBe("waiting");
		expect(view.verificationSent).toBe(true);
		expect(view.verifiedAt).toBeNull();
		expect(view.address).toBe("myst@titan.tf");
		expect(view.canRemove).toBe(true);
	});

	test("no destination at Cloudflare: the link has to be sent again", () => {
		const view = recordView(record(), { addresses: [], rules: [] }, D, viewer);
		expect(view.verificationSent).toBe(false);
		expect(view.state).toBe("waiting");
	});

	test("active only when the rule forwards exactly this address", () => {
		const cf = {
			addresses: [address("me@gmail.com", true)],
			rules: [rule("r1", "myst@titan.tf", "me@gmail.com")],
		};
		expect(recordView(record({ ruleId: "r1" }), cf, D, viewer).state).toBe(
			"active"
		);
		const off = {
			...cf,
			rules: [rule("r1", "myst@titan.tf", "me@gmail.com", { enabled: false })],
		};
		expect(recordView(record({ ruleId: "r1" }), off, D, viewer).state).toBe(
			"needs_sync"
		);
		expect(recordView(record(), cf, D, viewer).state).toBe("needs_sync");
	});

	test("a pending change shows what Cloudflare forwards meanwhile", () => {
		const cf = {
			addresses: [
				address("old@gmail.com", true),
				address("me@gmail.com", false),
			],
			rules: [rule("r1", "myst@titan.tf", "old@gmail.com")],
		};
		const view = recordView(record({ ruleId: "r1" }), cf, D, viewer);
		expect(view.state).toBe("waiting");
		expect(view.forwarding).toEqual({
			destination: "old@gmail.com",
			handle: "myst",
		});
	});

	test("an admin cannot remove a linked outside rule; an owner can", () => {
		const cf = { addresses: [], rules: [] };
		const linked = record({ origin: "imported" });
		expect(recordView(linked, cf, D, viewer).canRemove).toBe(false);
		expect(recordView(linked, cf, D, viewer).origin).toBe("outside");
		expect(recordView(linked, cf, D, { id: OTHER, root: true }).canRemove).toBe(
			true
		);
	});
});

describe("buildBoard", () => {
	const owner = { id: OTHER, root: true };
	const people = [
		person(ME, "Myst", "myst"),
		person(OTHER, "Chains"),
		person(THIRD, "Pyro"),
	];

	test("rules set up outside hype are listed; reserved and worker rules cannot be linked", () => {
		const cf = {
			addresses: [address("r@gmail.com", true)],
			rules: [
				rule("s", "support@titan.tf", "r@gmail.com"),
				{
					...rule("w", "auth-test@titan.tf", ""),
					actions: [{ type: "worker", value: ["auth-test-inbox"] }],
				},
				rule("other", "x@example.com", "r@gmail.com"),
				{
					...rule("all", "", "r@gmail.com"),
					matchers: [{ type: "all" }],
				},
			],
		};
		const board = buildBoard([], people, cf, D, owner);
		expect(board.outside.map((o) => [o.handle, o.linkable])).toEqual([
			["auth-test", false],
			["support", false],
		]);
		expect(board.outside[0]?.destination).toBe("auth-test-inbox");
		expect(board.outside[1]?.verifiedAt).not.toBeNull();
		expect(board.byUser.size).toBe(0);
	});

	test("an obvious owner (nickname, then display name) is matched, not claimed", () => {
		const cf = {
			addresses: [],
			rules: [
				rule("m", "myst@titan.tf", "m@gmail.com"),
				rule("c", "chains@titan.tf", "c@gmail.com"),
			],
		};
		const board = buildBoard([], people, cf, D, owner);
		expect(board.byUser.get(ME)).toMatchObject({
			claimed: false,
			match: "nickname",
			state: "outside_only",
		});
		expect(board.byUser.get(OTHER)?.match).toBe("name");
		expect(
			board.outside.find((o) => o.handle === "chains")?.suggestion
		).toEqual({ name: "Chains", userId: OTHER });
	});

	test("a saved address claims its rule; two rules for one person match neither", () => {
		const cf = {
			addresses: [],
			rules: [
				rule("saved", "pyro@titan.tf", "p@gmail.com"),
				rule("m1", "myst@titan.tf", "m@gmail.com"),
				rule("m2", "xm@titan.tf", "m@gmail.com", {
					name: hypeRuleName("xm@titan.tf", ME),
				}),
			],
		};
		const saved = record({
			destination: "p@gmail.com",
			handle: "pyro",
			ruleId: "saved",
			userId: THIRD,
		});
		const board = buildBoard([saved], people, cf, D, owner);
		expect(board.outside.map((o) => o.handle)).toEqual(["myst", "xm"]);
		expect(board.byUser.get(THIRD)?.claimed).toBe(true);
		expect(board.byUser.has(ME)).toBe(false);
	});

	test("a hype rule whose row is gone goes back to its user", () => {
		const cf = {
			addresses: [address("m@gmail.com", true)],
			rules: [
				rule("h", "zed@titan.tf", "m@gmail.com", {
					name: hypeRuleName("zed@titan.tf", THIRD),
				}),
			],
		};
		const board = buildBoard([], people, cf, D, owner);
		expect(board.byUser.get(THIRD)).toMatchObject({
			match: "marker",
			origin: "hype",
		});
	});
});
