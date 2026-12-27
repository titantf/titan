/**
 * Ad and tracker blockers must let the ping test through (#942): EasyPrivacy's
 * `/ping.gif?` rule blocked the old ping file for every uBlock Origin, Brave
 * and Zen user, and the servers list said "Ping failed" for all of them.
 *
 * The matcher below reads Adblock Plus network rules the cautious way: it
 * ignores exception rules (@@) and most options, so it can only find more
 * matches than a real blocker, never fewer. Rules limited to other sites
 * (domain=) and first-party-only rules are skipped, as a blocker on titan.tf
 * skips them too. probe.test.ts keeps tracking words out of the address;
 * this checks the address against the lists themselves.
 *
 * The lists are not fetched when the test runs: blocklists/*.txt is a dated
 * snapshot of every rule in them that could apply to a ping host (rules tied
 * to other hosts are left out). To refresh it, run
 *   BLOCKLISTS_REFRESH=1 bun test src/lib/ping/blocklists.test.ts
 * and commit the new files with the reason.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";

import { withNonce } from "@/lib/ping/probe";
import { REGION_PING_POINTS } from "@/lib/ping/regions";

const LISTS = {
	easylist: [
		"https://easylist.to/easylist/easylist.txt",
		"https://ublockorigin.github.io/uAssets/thirdparties/easylist.txt",
	],
	easyprivacy: [
		"https://easylist.to/easylist/easyprivacy.txt",
		"https://ublockorigin.github.io/uAssets/thirdparties/easyprivacy.txt",
	],
} as const;
const REFRESH = process.env.BLOCKLISTS_REFRESH === "1";
const snapshotUrl = (name: string) =>
	new URL(`./blocklists/${name}.txt`, import.meta.url);
const HEADER = /^! (Title|Version|Last modified|License|Homepage):/;
const SNAPSHOT_DATE = /^! Snapshot taken: \d{4}-\d{2}-\d{2} from https:\/\//m;
const HOST_ANCHOR = /^(?:\|\||\|[a-z]+:\/\/)([^/^*|$:]+)/i;

const COSMETIC = /##|#@#|#\?#|#\$#|#%#/;
const OPTIONS = /\$(~?[\w-]+(=[^,]*)?(,~?[\w-]+(=[^,]*)?)*)$/;
/** Options that change a request instead of blocking it, or never apply to fetch(). */
const NOT_BLOCKING =
	/(^|,)(removeparam|csp|permissions|popup|elemhide|generichide|specifichide|redirect-rule|urlskip|uritransform|replace)(=|,|$)/;
const FIRST_PARTY_ONLY = /(^|,)(first-party|1p|~third-party|~3p)(,|$)/;
const DOMAINS = /(?:^|,)(?:domain|from)=([^,]*)/;
const SPECIAL = /[.+?${}()[\]\\/|]/g;
const SITE = "titan.tf";

const literal = (c: string) => c.replace(SPECIAL, "\\$&");

function patternOf(rule: string): string {
	let re = "";
	let i = 0;
	if (rule.startsWith("||")) {
		re = "^[a-z][a-z0-9+.-]*://([^/?#]*\\.)?";
		i = 2;
	} else if (rule.startsWith("|")) {
		re = "^";
		i = 1;
	}
	for (; i < rule.length; i += 1) {
		const c = rule[i] ?? "";
		if (c === "*") {
			re += ".*";
		} else if (c === "^") {
			re += "(?:[^\\w\\-.%]|$)";
		} else if (c === "|" && i === rule.length - 1) {
			re += "$";
		} else {
			re += literal(c);
		}
	}
	return re;
}

function appliesOnSite(options: string): boolean {
	if (NOT_BLOCKING.test(options) || FIRST_PARTY_ONLY.test(options)) {
		return false;
	}
	const domains = DOMAINS.exec(options)?.[1];
	const only = (domains ?? "")
		.split("|")
		.filter((d) => d && !d.startsWith("~"));
	return only.length === 0 || only.includes(SITE);
}

/** One blocking network rule as a RegExp, or null for anything else. */
function compileRule(line: string): RegExp | null {
	let rule = line.trim();
	if (
		!rule ||
		rule.startsWith("!") ||
		rule.startsWith("[") ||
		rule.startsWith("@@") ||
		COSMETIC.test(rule)
	) {
		return null;
	}
	const isRegex = rule.length > 2 && rule.startsWith("/") && rule.endsWith("/");
	if (!isRegex) {
		const m = OPTIONS.exec(rule);
		if (m) {
			if (!appliesOnSite(m[1] ?? "")) {
				return null;
			}
			rule = rule.slice(0, m.index);
		}
	}
	if (!rule || rule === "*") {
		return null;
	}
	try {
		return new RegExp(isRegex ? rule.slice(1, -1) : patternOf(rule), "i");
	} catch {
		return null;
	}
}

const rulesOf = (text: string) =>
	text.split("\n").flatMap((line) => {
		const re = compileRule(line);
		return re ? [{ line: line.trim(), re }] : [];
	});

/** Every address the ping test calls, with the per-try nonce it adds. */
const probeUrls = () =>
	Object.values(REGION_PING_POINTS).flatMap((p) => [
		p.target,
		withNonce(p.target),
	]);

const PING_HOSTS = Object.values(REGION_PING_POINTS).map(
	(p) => new URL(p.target).hostname
);

/** False for a rule tied to a host that is none of the ping hosts. */
function canHitPingHost(line: string): boolean {
	const host = HOST_ANCHOR.exec(line.trim())?.[1]?.toLowerCase();
	return !host || PING_HOSTS.some((h) => h === host || h.endsWith(`.${host}`));
}

/** The header lines worth keeping, then every rule that could hit a ping host. */
function snapshotOf(text: string, source: string): string {
	const lines = text.split("\n").map((l) => l.trim());
	const head = lines.filter((l) => HEADER.test(l));
	const kept = lines.filter((l) => compileRule(l) && canHitPingHost(l));
	const day = new Date().toISOString().slice(0, 10);
	return [
		"[Adblock Plus 2.0]",
		...head,
		`! Snapshot taken: ${day} from ${source}`,
		"! Only rules that could apply to the Titan ping hosts; see blocklists.test.ts.",
		"! EasyList and EasyPrivacy are dual licensed GPL-3.0 / CC BY-SA 3.0 (https://easylist.to).",
		...kept,
		"",
	].join("\n");
}

/** The list from its first mirror that answers, or null when none does (refresh only). */
async function download(
	urls: readonly string[]
): Promise<{ text: string; url: string } | null> {
	for (const url of urls) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: mirrors are tried one after another
			const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
			const text = res.ok ? await res.text() : "";
			if (text.includes("[Adblock Plus")) {
				return { text, url };
			}
		} catch {
			// try the next mirror
		}
	}
	return null;
}

describe("ping addresses and blockers (#942)", () => {
	test("the matcher catches the rule that broke the old ping file", () => {
		const rules = rulesOf(
			"/ping.gif?\n@@||example.com^\n##.ad\n*.gif$domain=other.example,image"
		);
		const old = "https://titanpingeu.z1.web.core.windows.net/ping.gif?t=abc123";
		expect(rules.some((r) => r.re.test(old))).toBe(true);
		expect(rules).toHaveLength(1);
	});

	test("a rule tied to another host is left out of the snapshot", () => {
		expect(canHitPingHost("||example.com/ping.gif")).toBe(false);
		expect(canHitPingHost("||windows.net^$third-party")).toBe(true);
		expect(canHitPingHost("/ping.gif?")).toBe(true);
	});

	for (const [name, mirrors] of Object.entries(LISTS)) {
		test.if(REFRESH)(
			`refresh the ${name} snapshot`,
			async () => {
				const got = await download(mirrors);
				expect(got).not.toBeNull();
				if (got) {
					writeFileSync(snapshotUrl(name), snapshotOf(got.text, got.url));
				}
			},
			60_000
		);

		test(`no rule in the ${name} snapshot blocks a ping address`, () => {
			const text = readFileSync(snapshotUrl(name), "utf8");
			expect(text).toMatch(SNAPSHOT_DATE);
			const rules = rulesOf(text);
			expect(rules.length).toBeGreaterThan(500);
			const hits = probeUrls().flatMap((url) =>
				rules.filter((r) => r.re.test(url)).map((r) => `${url} <- ${r.line}`)
			);
			expect(hits).toEqual([]);
		});
	}

	test("the EasyPrivacy snapshot still blocks the old ping file", () => {
		const rules = rulesOf(readFileSync(snapshotUrl("easyprivacy"), "utf8"));
		const old = "https://titanpingeu.z1.web.core.windows.net/ping.gif?t=abc123";
		expect(rules.some((r) => r.re.test(old))).toBe(true);
	});
});
