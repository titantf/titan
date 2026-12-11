/**
 * The render client: the TF2 game on this PC, started windowed at the rig's
 * size with its console reachable over RCON (`-usercon`, bound to
 * 127.0.0.1 with a password made for the run). The driver sets the view
 * cvars and presses the shutter (`screenshot`, a TGA in tf/screenshots,
 * read and removed at once).
 *
 * It is the owner's own game install, so the run leaves it as it found it:
 * it refuses to start while TF2 runs, saves tf/cfg/config.cfg and the video
 * settings (registry HKCU\Software\Valve\Source\tf\Settings) and puts both
 * back after the game quits. Steam must be running and signed in; the rig
 * starts it when it is not, and gives up when it does not sign in by itself
 * (it never types credentials).
 */
import type { ChildProcess } from "node:child_process";
import { spawn, spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
} from "node:fs";
import { join } from "node:path";
import { sleep } from "bun";

import { Rcon } from "../live/rcon";
import type { MapshotConfig } from "./config";
import { BUILD } from "./config";
import { processPaths } from "./render-server";

const GAME_PROCESSES = ["tf_win64", "tf", "hl2"];
const VIDEO_KEY = "HKCU\\Software\\Valve\\Source\\tf\\Settings";
const STEAM_KEY = "HKCU\\Software\\Valve\\Steam";
const TGA_EXT = /\.tga$/iu;
const REG_HEX = /0x(?<hex>[0-9a-f]+)/iu;
const REG_SZ = /REG_SZ\s+(?<value>.+)$/mu;

/** View settings for every shot: no HUD, no viewmodel, no chat, no overlays, no sound. */
export const VIEW_SETTINGS = [
	"cl_drawhud 0",
	"r_drawviewmodel 0",
	"hud_saytext_time 0",
	"cl_showfps 0",
	"cl_showpos 0",
	"net_graph 0",
	"crosshair 0",
	"con_drawnotify 0",
	"developer 0",
	"mat_motion_blur_enabled 0",
	"volume 0",
	"cl_leveloverview 0",
];

/** The overview camera draws everything (no visibility culling, 3D skybox or fog). */
export const OVERVIEW_ON = [
	"r_novis 1",
	"r_3dsky 0",
	"fog_override 1",
	"fog_enable 0",
	"fog_enable_water_fog 0",
];
export const OVERVIEW_OFF = [
	"cl_leveloverview 0",
	"r_novis 0",
	"r_3dsky 1",
	"fog_override 0",
];

function reg(args: string[]): string {
	const r = spawnSync("reg.exe", args, { encoding: "utf8" });
	return r.status === 0 ? r.stdout : "";
}

/** True when Steam runs with a signed-in account (ActiveProcess ActiveUser is not 0). */
export function steamSignedIn(): boolean {
	const m = REG_HEX.exec(
		reg(["query", `${STEAM_KEY}\\ActiveProcess`, "/v", "ActiveUser"])
	);
	return Boolean(m && Number.parseInt(m[1] ?? "0", 16) !== 0);
}

/** Starts Steam (minimised) when it is not signed in, and waits up to 2 minutes for it to sign in by itself. */
export async function ensureSteam() {
	if (steamSignedIn()) {
		return;
	}
	const exe = REG_SZ.exec(
		reg(["query", STEAM_KEY, "/v", "SteamExe"])
	)?.[1]?.trim();
	if (!(exe && existsSync(exe))) {
		throw new Error("Steam is not installed (no SteamExe in the registry)");
	}
	if (processPaths(["steam"]).length === 0) {
		spawn(exe, ["-silent"], { detached: true, stdio: "ignore" }).unref();
	}
	for (let i = 0; i < 60; i += 1) {
		await sleep(2000);
		if (steamSignedIn()) {
			return;
		}
	}
	throw new Error(
		"Steam did not sign in by itself; sign in to Steam on this PC, then run again"
	);
}

export class RenderClient {
	private readonly cfg: MapshotConfig;
	private readonly backup = join(BUILD, "client-backup");
	private process: ChildProcess | null = null;
	private pid: number | null = null;
	private rcon: Rcon | null = null;

	constructor(cfg: MapshotConfig) {
		this.cfg = cfg;
	}

	private get tf() {
		return join(this.cfg.clientDir, "tf");
	}

	private get shots() {
		return join(this.tf, "screenshots");
	}

	private saveSettings() {
		rmSync(this.backup, { force: true, recursive: true });
		mkdirSync(this.backup, { recursive: true });
		const config = join(this.tf, "cfg/config.cfg");
		if (existsSync(config)) {
			copyFileSync(config, join(this.backup, "config.cfg"));
		}
		const r = spawnSync(
			"reg.exe",
			["export", VIDEO_KEY, join(this.backup, "video.reg"), "/y"],
			{ stdio: "ignore" }
		);
		if (r.status !== 0) {
			rmSync(join(this.backup, "video.reg"), { force: true });
		}
	}

	private restoreSettings() {
		const config = join(this.backup, "config.cfg");
		if (existsSync(config)) {
			copyFileSync(config, join(this.tf, "cfg/config.cfg"));
		}
		const video = join(this.backup, "video.reg");
		if (existsSync(video)) {
			spawnSync("reg.exe", ["import", video], { stdio: "ignore" });
		}
	}

	/** Game processes started from the client folder. */
	private gameProcesses() {
		const dir = this.cfg.clientDir.toLowerCase();
		return processPaths(GAME_PROCESSES).filter((p) =>
			p.path.toLowerCase().startsWith(dir)
		);
	}

	private alive(): boolean {
		if (this.pid === null) {
			return false;
		}
		if (this.process && this.process.pid === this.pid) {
			return this.process.exitCode === null;
		}
		return this.gameProcesses().some((p) => p.pid === this.pid);
	}

	/** Starts the game, connects it to the render server and opens its console. */
	async start(server: { host: string; port: number }) {
		if (this.gameProcesses().length > 0) {
			throw new Error(
				"TF2 is already running on this PC; close it first (the rig never takes over a running game)"
			);
		}
		await ensureSteam();
		this.saveSettings();
		const { height, width } = this.cfg.window;
		const args = [
			"-game",
			"tf",
			"-steam",
			"-novid",
			"-nojoy",
			"-nosteamcontroller",
			"-nohltv",
			"-windowed",
			"-noborder",
			"-w",
			String(width),
			"-h",
			String(height),
			"-usercon",
			"+ip",
			"127.0.0.1",
			"+hostport",
			String(this.cfg.clientPort),
			"+rcon_password",
			this.cfg.clientRconPassword,
			"+sv_rcon_whitelist_address",
			"127.0.0.1",
			"+net_start",
			"+connect",
			`${server.host}:${server.port}`,
		];
		this.process = spawn(join(this.cfg.clientDir, "tf_win64.exe"), args, {
			cwd: this.cfg.clientDir,
			detached: true,
			stdio: "ignore",
		});
		this.process.unref();
		this.pid = this.process.pid ?? null;
		const end = Date.now() + 240_000;
		let last = "";
		while (Date.now() < end) {
			if (!this.alive()) {
				// Steam may hand the start over to a new process: follow it.
				this.pid = this.gameProcesses()[0]?.pid ?? null;
				if (this.pid === null) {
					throw new Error("TF2 exited during start");
				}
			}
			try {
				this.rcon = await Rcon.open(
					"127.0.0.1",
					this.cfg.clientPort,
					this.cfg.clientRconPassword,
					5000
				);
				return;
			} catch (error) {
				last = String(error);
			}
			await sleep(3000);
		}
		throw new Error(`the TF2 console did not answer in 240 s (${last})`);
	}

	/** Runs client console commands, one by one. */
	async exec(commands: string[]): Promise<string> {
		if (!this.rcon) {
			throw new Error("the render client is not started");
		}
		let out = "";
		for (const command of commands) {
			out += await this.rcon.exec(command, 20_000);
		}
		return out;
	}

	private listShots(): Set<string> {
		return new Set(
			existsSync(this.shots)
				? readdirSync(this.shots).filter((f) => TGA_EXT.test(f))
				: []
		);
	}

	/** Takes a screenshot; returns the TGA's bytes and removes the file. */
	async screenshot(timeoutMs = 20_000): Promise<Uint8Array> {
		const before = this.listShots();
		await this.exec(["screenshot"]);
		const end = Date.now() + timeoutMs;
		while (Date.now() < end) {
			await sleep(400);
			const fresh = [...this.listShots()].find((f) => !before.has(f));
			if (!fresh) {
				continue;
			}
			const path = join(this.shots, fresh);
			// The game writes the file in one go; wait until its size holds.
			let size = -1;
			while (Date.now() < end && statSync(path).size !== size) {
				({ size } = statSync(path));
				await sleep(300);
			}
			const bytes = new Uint8Array(readFileSync(path));
			rmSync(path, { force: true });
			return bytes;
		}
		throw new Error(
			`no screenshot appeared in ${this.shots} within ${timeoutMs / 1000} s`
		);
	}

	/** Quits the game, waits for it to close and puts the owner's settings back. */
	async stop() {
		try {
			await this.rcon?.exec("quit", 5000);
		} catch {
			// The console connection drops while the game quits.
		}
		this.rcon?.close();
		this.rcon = null;
		for (let i = 0; i < 60 && this.alive(); i += 1) {
			await sleep(500);
		}
		if (this.pid !== null && this.alive()) {
			spawnSync("taskkill", ["/PID", String(this.pid), "/T", "/F"], {
				stdio: "ignore",
			});
			await sleep(2000);
		}
		this.pid = null;
		this.restoreSettings();
	}
}
