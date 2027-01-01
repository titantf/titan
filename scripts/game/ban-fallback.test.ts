// titan-admin local ban fallback (#673): source pins. When the website
// cannot be reached, a ban is written to SourceMod's own list instead; a
// refusal (no right, RATE_LIMITED, BAD_IP) bans nothing, and an account or an
// address is banned for 7 days at most, never permanently (#5086). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
	ADMIN_INGAME_BAN_MAX_MINUTES,
	banLiftsSection,
} from "../../packages/game-contract/src";

const ADMIN = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting/titan-admin"
);
const SERVER_ADMIN = join(
	import.meta.dir,
	"..",
	"..",
	"apps/server/src/services/game/server-admin"
);
const read = (name: string) =>
	readFileSync(join(ADMIN, name), "utf8").replaceAll("\r\n", "\n");

const CAP_RE = /#define BAN_FALLBACK_MAX_MINUTES (?<minutes>\d+)/u;
const REFUSAL_RE =
	/if \(status == TitanEvent_Rejected \|\| identity\[0\] == '\\0'\)\n\t\{\n\t\treturn;/u;
const BAN_CAP_RE =
	/if \(minutes <= 0 \|\| minutes > BAN_FALLBACK_MAX_MINUTES\)\n\t\{\n\t\tminutes = BAN_FALLBACK_MAX_MINUTES;/u;
const BAN_IDENTITY_RE = /\bBanIdentity\(/gu;

/** Body of `header` up to the next top-level closing brace. */
function fn(source: string, header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("titan-admin local ban fallback", () => {
	const bans = read("bans.sp");
	const fallback = fn(bans, "void Bans_Fallback(");

	test("a refusal bans nothing; an account or an address is banned for 7 days at most", () => {
		expect(Number(bans.match(CAP_RE)?.groups?.minutes)).toBe(
			ADMIN_INGAME_BAN_MAX_MINUTES
		);
		expect(fallback).toMatch(REFUSAL_RE);
		expect(fallback).toMatch(BAN_CAP_RE);
	});

	test("every local ban goes through the fallback", () => {
		const calls = readdirSync(ADMIN)
			.filter((f) => f.endsWith(".sp"))
			.flatMap((f) => read(f).match(BAN_IDENTITY_RE) ?? []);
		expect(calls).toHaveLength(1);
		expect(fallback.match(BAN_IDENTITY_RE)).toHaveLength(1);
		expect(fn(bans, "public void Bans_OnBanResult(")).toContain(
			"Bans_Fallback(status, fallback, minutes, reason, actor);"
		);
	});

	test("every ban that stays on the server is noted, so a lift on the website takes it away (#5086)", () => {
		expect(fallback).toContain("LocalBans_Note(identity, minutes);");
		const client = fn(bans, "public Action OnBanClient(");
		const identity = fn(bans, "public Action OnBanIdentity(");
		expect(client.split("LocalBans_Note(steam2, time);")).toHaveLength(3);
		expect(identity.split("LocalBans_Note(identity, time);")).toHaveLength(3);
		for (const header of [
			"public void Bans_OnBanResult(",
			"public Action OnRemoveBan(",
		]) {
			expect(fn(bans, header)).toContain("LocalBans_Forget(steamId);");
		}
		const main = readFileSync(join(ADMIN, "..", "titan-admin.sp"), "utf8");
		expect(fn(main, "public void TitanAPI_OnBootstrap(")).toContain(
			"LocalBans_OnBootstrap();"
		);
		expect(fn(read("localbans.sp"), "void LocalBans_OnBootstrap(")).toContain(
			`"${banLiftsSection.name}.accounts.%s"`
		);
	});

	test("an unconfirmed StAC SteamID is never banned locally: the fallback is the address", () => {
		const ban = fn(read("anticheat.sp"), "bool Anticheat_BanIdentity(");
		expect(ban).toContain('Anticheat_Pack(minutes, text, ip, "", ip);');
		expect(ban).not.toContain("Anticheat_Pack(minutes, text, identity");
	});

	test("reasons and staff log lines go through the address mask", () => {
		expect(fn(bans, "void Bans_Reason(")).toContain(
			"IpBans_Redact(text, maxlen);"
		);
		expect(fn(read("log.sp"), "public Action OnLogAction(")).toContain(
			"IpBans_Redact(text, sizeof(text));"
		);
	});

	test("everyone reads of a ban only when the website has it (#5086)", () => {
		const announce = "Bans_Announce(styled, name);";
		const accepted = "status == TitanEvent_Applied";
		for (const [file, header] of [
			["bans.sp", "public void Bans_OnBanResult("],
			["anticheat.sp", "public void Anticheat_OnResult("],
		] as const) {
			const result = fn(read(file), header);
			expect(result.indexOf(accepted)).toBeGreaterThan(-1);
			expect(result.indexOf(announce)).toBeGreaterThan(
				result.indexOf(accepted)
			);
			expect(result.split(announce)).toHaveLength(2);
		}
		const ban = fn(bans, "public Action OnBanClient(");
		expect(ban).not.toContain("Bans_Announce(");
	});

	test("the admin reads why a ban does not count on every server, and where to give it", () => {
		const ban = fn(bans, "public Action OnBanClient(");
		expect(ban).toContain("Bans_LocalOnly(");
		expect(fn(bans, "public Action OnBanIdentity(")).toContain(
			"Bans_LocalOnly("
		);
		expect(fn(bans, "public void Bans_OnBanResult(")).toContain(
			"Bans_TellNotRecorded(actor, status, code, name, fallback, local);"
		);
		const words = read("ban_texts.sp");
		expect(fn(words, "void Bans_TellNotRecorded(")).toContain(
			"Bans_TellFailed(actor, name, why, here, "
		);
		const failed = fn(words, "static void Bans_TellFailed(");
		expect(failed).toContain('"NOT banned"');
		expect(failed).toContain("To ban on every server, use %s.");
		const texts = fn(words, "void Bans_RefusalText(");
		const website = readdirSync(SERVER_ADMIN)
			.filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
			.map((f) => readFileSync(join(SERVER_ADMIN, f), "utf8"))
			.join("\n");
		for (const code of [
			"ACTOR_NOT_ESTABLISHED",
			"FORBIDDEN",
			"NOT_PRESENT",
			"OUTSIDE_STAFF_SCOPE",
			"RATE_LIMITED",
			"SELF",
			"TARGET_IMMUNE",
		]) {
			expect(texts).toContain(`StrEqual(code, "${code}")`);
			expect(website).toContain(`"${code}"`);
		}
	});

	test("a StAC ban the website refused is not banned on the server", () => {
		const result = fn(read("anticheat.sp"), "public void Anticheat_OnResult(");
		const refused = result.indexOf("if (status == TitanEvent_Rejected)");
		const local = result.indexOf("Bans_Fallback(");
		expect(refused).toBeGreaterThan(-1);
		expect(result.indexOf("return;", refused)).toBeLessThan(local);
	});
});
