// Health and ammo must come back after a web window closes (issue #630). TF2's
// MOTD window hides the health HUD on the client every frame while it is open
// and never undoes it, so include/titan/common/motd.inc resends the server's
// m_iHideHUD once a window it opened closes. These checks pin that every titan
// web window goes through that helper and that the repair keeps a deliberate
// Hide Health from !settings. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game",
	"tf",
	"addons",
	"sourcemod",
	"scripting"
);
const MOTD_PATH = join(SCRIPTING, "include", "titan", "common", "motd.inc");
const MOTD = readFileSync(MOTD_PATH, "utf8");
const HEALTH = 8; // 1 << 3
const INFO_PANEL = /ShowVGUIPanel\([^;]*"info"/u;
const PATTERNS = 4096;

function define(name: string): string {
	const match = new RegExp(`^#define ${name} (\\S+)`, "mu").exec(MOTD);
	if (!match?.[1]) {
		throw new Error(`motd.inc has no #define ${name}`);
	}
	return match[1].trim();
}

function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	if (start < 0) {
		throw new Error(`missing ${signature}`);
	}
	const open = source.indexOf("{", start);
	let depth = 0;
	for (let i = open; i < source.length; i += 1) {
		if (source[i] === "{") {
			depth += 1;
		} else if (source[i] === "}") {
			depth -= 1;
			if (depth === 0) {
				return source.slice(open, i + 1);
			}
		}
	}
	throw new Error(`unbalanced ${signature}`);
}

function sources(dir: string): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			out.push(...sources(path));
		} else if (name.endsWith(".sp") || name.endsWith(".inc")) {
			out.push(path);
		}
	}
	return out;
}

// The two pure stocks, mirrored with arithmetic to check the rule on every
// m_iHideHUD pattern below 4096.
function hasHealth(hide: number): boolean {
	return Math.floor(hide / HEALTH) % 2 === 1;
}
function pulseStart(hide: number): number {
	return hasHealth(hide) ? -1 : hide + HEALTH;
}
function pulseEnd(hide: number): number {
	return hasHealth(hide) ? hide - HEALTH : hide;
}

describe("MOTD HUD repair (#630)", () => {
	test("uses Valve's HIDEHUD_HEALTH and closed_htmlpage values", () => {
		expect(MOTD).toContain("#define TITAN_HIDEHUD_HEALTH (1 << 3)");
		expect(define("TITAN_MOTD_CMD_CLOSED_HTMLPAGE")).toBe("5");
	});

	test("every visible window asks for closed_htmlpage and is watched", () => {
		const show = body(MOTD, "stock void Titan_ShowMOTD(");
		expect(show).toContain('kv.SetNum("cmd", TITAN_MOTD_CMD_CLOSED_HTMLPAGE)');
		expect(show).toContain('ShowVGUIPanel(client, "info", kv, true)');
		expect(show).toContain("Titan_WatchMOTD(client)");
		expect(body(MOTD, "stock void Titan_WatchMOTD(")).toContain(
			'AddCommandListener(Titan_MotdClosedListener, "closed_htmlpage")'
		);
	});

	test("closing, a hidden URL and the Close button end the watch", () => {
		expect(body(MOTD, "stock void Titan_CloseMOTD(")).toContain(
			"Titan_EndMOTDWatch(client)"
		);
		expect(body(MOTD, "stock void Titan_HiddenMOTD(")).toContain(
			"Titan_EndMOTDWatch(client)"
		);
		expect(body(MOTD, "stock Action Titan_MotdClosedListener(")).toContain(
			"Titan_EndMOTDWatch(client)"
		);
		expect(body(MOTD, "stock void Titan_EndMOTDWatch(")).toContain(
			"Titan_ResendHideHud(client)"
		);
	});

	test("the fallback waits for a quiet tick before input counts as closed", () => {
		const tick = body(MOTD, "stock Action Titan_MotdWatchTimer(");
		const quiet = tick.indexOf("g_bTitanMotdWatchIdle[client] = true");
		const gate = tick.indexOf("if (!g_bTitanMotdWatchIdle[client])");
		const end = tick.indexOf("Titan_EndMOTDWatch(client)");
		expect(quiet).toBeGreaterThan(0);
		expect(gate).toBeGreaterThan(quiet);
		expect(end).toBeGreaterThan(gate);
	});

	test("the pure stocks match the rule", () => {
		expect(body(MOTD, "stock int Titan_HideHudPulseStart(")).toContain(
			"(hide & TITAN_HIDEHUD_HEALTH) ? -1 : (hide | TITAN_HIDEHUD_HEALTH)"
		);
		expect(body(MOTD, "stock int Titan_HideHudPulseEnd(")).toContain(
			"hide & ~TITAN_HIDEHUD_HEALTH"
		);
		for (let hide = 0; hide < PATTERNS; hide += 1) {
			const start = pulseStart(hide);
			if (hasHealth(hide)) {
				expect(start).toBe(-1);
			} else {
				expect(start).toBe(hide + HEALTH);
				expect(pulseEnd(start)).toBe(hide);
			}
		}
	});

	test("a deliberate Hide Health and other plugins' bits are never cleared", () => {
		const resend = body(MOTD, "stock void Titan_ResendHideHud(");
		expect(resend).toContain("IsPlayerAlive(client)");
		expect(resend).toContain("if (next == -1)");
		expect(resend).toContain("g_iTitanMotdPulseUser[client] = user");
		const end = body(MOTD, "stock Action Titan_HideHudPulseTimer(");
		expect(end).toContain("g_iTitanMotdPulseUser[client] != user");
		expect(end).toContain("Titan_HideHudPulseEnd(hide)");
		expect(end.indexOf("g_iTitanMotdPulseUser[client] != user")).toBeLessThan(
			end.indexOf("SetEntProp")
		);
	});

	test("titan plugins open the info panel only through motd.inc", () => {
		const offenders = sources(SCRIPTING)
			.filter((path) => path !== MOTD_PATH)
			.filter((path) => INFO_PANEL.test(readFileSync(path, "utf8")))
			.map((path) => relative(SCRIPTING, path).replaceAll("\\", "/"));
		expect(offenders).toEqual([]);
	});

	test("hidden URLs use the shared helper", () => {
		const admin = readFileSync(
			join(SCRIPTING, "titan-admin", "commands.sp"),
			"utf8"
		);
		expect(body(admin, "public Action Root_HiddenUrl(")).toContain(
			"Titan_HiddenMOTD(targets[i], url)"
		);
	});
});
