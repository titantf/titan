// Public GitHub issue text of a bug ticket (#972): no personal data, no
// pings, the right labels, and the "same bug again" test.
import { describe, expect, test } from "bun:test";
import {
	duplicateComment,
	type IssueTicket,
	isBugCategory,
	issueBody,
	issueLabels,
	issueTitle,
	looksLikeTest,
	publicText,
	sameBug,
	sameText,
	scrubPersonalData,
	subjectPlace,
} from "./github-issue-text";

const STEAM_ID = "76561198012345678";
const ctx = { staffUrl: "https://titan.tf/admin/support/tickets/862" };

const inGame = (over: Partial<IssueTicket> = {}): IssueTicket => ({
	category: "Item/Loot Bug",
	createdAt: new Date("2026-12-18T17:56:45Z"),
	message: `The crate gave nothing, my id ${STEAM_ID}, server 203.0.113.7:27015`,
	number: 862,
	source: "game",
	subject: "Item/Loot Bug (mvm_coaltown Wave 2 @ 203.0.113.7:27015)",
	...over,
});

describe("personal data", () => {
	test("Steam IDs, IPs, e-mail, profile links and Discord ids are removed", () => {
		const out = scrubPersonalData(
			[
				STEAM_ID,
				"STEAM_0:1:2345678",
				"[U:1:4691357]",
				"198.51.100.20:27016 and 2001:db8:85a3:0:0:8a2e:370:7334",
				"mail me at player.one+tf@example.com",
				"https://steamcommunity.com/profiles/76561198012345678/",
				"https://steamcommunity.com/id/someone",
				"<@123456789012345678> <@!123456789012345678>",
			].join("\n")
		);
		for (const leak of [
			STEAM_ID,
			"STEAM_0",
			"U:1:",
			"198.51.100.20",
			"2001:db8",
			"example.com",
			"steamcommunity.com",
			"123456789012345678",
		]) {
			expect(out).not.toContain(leak);
		}
		expect(out).toContain("[steam id]");
		expect(out).toContain("[ip]");
		expect(out).toContain("[email]");
	});

	test("ordinary numbers and links stay", () => {
		const text =
			"Wave 7 crashed at 12:30, item 1234567, see https://youtu.be/abc";
		expect(scrubPersonalData(text)).toBe(text);
	});

	test("player text can not ping, cross-link or inject HTML", () => {
		const out = publicText("@octocat look at #12 <img src=x>");
		expect(out).not.toContain("@octocat");
		expect(out).not.toContain("#12");
		expect(out).not.toContain("<img");
	});
});

describe("issue text", () => {
	test("the in-game subject gives map and wave, never the address", () => {
		expect(subjectPlace(inGame().subject)).toEqual({
			address: "203.0.113.7:27015",
			map: "mvm_coaltown",
			wave: 2,
		});
		expect(subjectPlace("Bug Report")).toEqual({
			address: null,
			map: null,
			wave: null,
		});
	});

	test("title and body: category, map, server, link, report text, no personal data", () => {
		const t = inGame({
			attachments: [{ name: "clip.mp4", url: "https://titan.tf/api/x" }],
		});
		const title = issueTitle(t);
		expect(title.startsWith("Item/Loot Bug on mvm_coaltown: The crate")).toBe(
			true
		);
		expect(title.length).toBeLessThanOrEqual(100);
		const body = issueBody(t, { ...ctx, serverName: "12 (EU)" });
		expect(body).toContain("**Category:** Item/Loot Bug");
		expect(body).toContain("**Map:** mvm_coaltown (wave 2)");
		expect(body).toContain("**Server:** 12 (EU)");
		expect(body).toContain(ctx.staffUrl);
		expect(body).toContain("in-game report");
		expect(body).toContain("> The crate gave nothing");
		expect(body).toContain("[clip.mp4](https://titan.tf/api/x)");
		expect(body).toContain("<!-- titan-ticket:862 -->");
		for (const text of [title, body]) {
			expect(text).not.toContain(STEAM_ID);
			expect(text).not.toContain("203.0.113.7");
		}
	});

	test("a bug report form's title comes from its details", () => {
		const t = inGame({
			category: "Bug Report",
			message:
				"**Evidence**\n\nhttps://imgur.com/a/x\n \n**Details**\n\nShop page shows 0 gems",
			source: "discord",
			subject: "Bug Report",
		});
		expect(issueTitle(t)).toBe("Bug Report: Shop page shows 0 gems");
		expect(duplicateComment(t, ctx)).toContain(
			"Reported again in support ticket"
		);
	});

	test("labels: bug + needs-repro, game server or web when known", () => {
		expect(issueLabels({ category: "Gamemode Bug", source: "game" })).toEqual([
			"type:bug",
			"needs-repro",
			"area:game-server",
		]);
		expect(issueLabels({ category: "Website Bug", source: null })).toEqual([
			"type:bug",
			"needs-repro",
			"area:web",
		]);
		expect(issueLabels({ category: "Bug Report", source: "discord" })).toEqual([
			"type:bug",
			"needs-repro",
		]);
	});

	test("bug categories", () => {
		for (const c of ["Bug Report", "Map Bug", "Server Bug", "Website Bug"]) {
			expect(isBugCategory(c)).toBe(true);
		}
		for (const c of ["General", "Appeal a Ban", "Player Report", "Nope"]) {
			expect(isBugCategory(c)).toBe(false);
		}
	});
});

describe("same bug again", () => {
	test("near-identical text matches, different text does not", () => {
		expect(
			sameText(
				"The crate gave nothing after wave 2",
				"the crate gave NOTHING after wave 2!!"
			)
		).toBe(true);
		expect(
			sameText("The crate gave nothing", "Robots spawn inside the wall")
		).toBe(false);
	});

	test("needs the same category and map", () => {
		const a = inGame();
		expect(
			sameBug(a, inGame({ message: a.message.replace(STEAM_ID, "") }))
		).toBe(true);
		expect(
			sameBug(a, inGame({ subject: "Item/Loot Bug (mvm_decoy @ 1.2.3.4:1)" }))
		).toBe(false);
		expect(sameBug(a, inGame({ category: "Server Bug" }))).toBe(false);
	});

	test("staff tests are recognised by their text", () => {
		expect(
			looksLikeTest({
				message: "ignore",
				subject: "Staff test of Discord /ticket",
			})
		).toBe(true);
		expect(
			looksLikeTest({ message: "testing the bug form", subject: "x" })
		).toBe(true);
		expect(
			looksLikeTest({ message: "the latest update broke it", subject: "x" })
		).toBe(false);
	});
});
