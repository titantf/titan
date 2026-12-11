/**
 * The render server: the local TF2 dedicated server with the pinned
 * SourceMod runtime and titan-mapshot only (no titan-api, no game plugins),
 * cheats on, LAN only. It reuses the live tests' runtime cache, install
 * steps and process handling (scripts/game/live).
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { GAME, ROOT, SCRIPTING } from "../live/config";
import { clean, findBash, installRuntime } from "../live/install";
import type { ArtifactName } from "../live/runtime";
import type { MapshotConfig } from "./config";
import { BUILD } from "./config";

const SM = "addons/sourcemod";
export const PLUGIN = "titan-mapshot";

/** Compiles game/render/titan-mapshot.sp with the pinned compiler; returns the .smx path. */
export function compilePlugin(runtime: Record<ArtifactName, string>): string {
	const scripting = join(runtime.compiler, SM, "scripting");
	const spcomp = ["spcomp64.exe", "spcomp.exe"]
		.map((f) => join(scripting, f))
		.find((f) => existsSync(f));
	if (!spcomp) {
		throw new Error(`no spcomp in ${scripting}`);
	}
	const out = join(BUILD, "plugins");
	rmSync(out, { force: true, recursive: true });
	// compile.sh takes plugins relative to the scripting folder.
	const source = relative(
		SCRIPTING,
		join(GAME, "render", `${PLUGIN}.sp`)
	).replaceAll("\\", "/");
	const r = spawnSync(
		findBash(),
		[
			join(GAME, "scripts/compile.sh").replaceAll("\\", "/"),
			"--out",
			out.replaceAll("\\", "/"),
			source,
		],
		{
			cwd: ROOT,
			env: { ...process.env, SPCOMP: spcomp.replaceAll("\\", "/") },
			stdio: ["ignore", "inherit", "inherit"],
		}
	);
	if (r.status !== 0) {
		throw new Error(`compiling ${PLUGIN} failed`);
	}
	return join(out, `${PLUGIN}.smx`);
}

/** Installs the runtime and titan-mapshot into a clean plugin folder, and the render server.cfg. */
export function installRenderServer(
	cfg: MapshotConfig,
	runtime: Record<ArtifactName, string>,
	smx: string
) {
	const tf = join(cfg.serverDir, "tf");
	clean(tf);
	installRuntime(tf, runtime);
	mkdirSync(join(tf, SM, "plugins"), { recursive: true });
	cpSync(smx, join(tf, SM, "plugins", `${PLUGIN}.smx`));
	// server.cfg runs after the command line, so it owns every setting here.
	writeFileSync(
		join(tf, "cfg/server.cfg"),
		[
			"// Written by scripts/game/mapshot for each run: the local, LAN-only render server.",
			'hostname "titan render"',
			`rcon_password "${cfg.rconPassword}"`,
			"sv_lan 1",
			// The client's overview camera and clean view settings are cheat cvars.
			"sv_cheats 1",
			"sv_pure 0",
			"mp_waitingforplayers_time 0",
			"mp_timelimit 0",
			"mp_winlimit 0",
			"mp_maxrounds 0",
			"mp_autoteambalance 0",
			"tf_bot_quota 0",
			"tf_allow_server_hibernation 0",
			"",
		].join("\n")
	);
}

/** Running processes of an exe name with their paths (PowerShell, since tasklist has no paths). */
export function processPaths(names: string[]): { path: string; pid: number }[] {
	const list = names.map((n) => `'${n.replaceAll("'", "''")}'`).join(",");
	const r = spawnSync(
		"powershell.exe",
		[
			"-NoProfile",
			"-NonInteractive",
			"-Command",
			`Get-Process -Name ${list} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id)|$($_.Path)" }`,
		],
		{ encoding: "utf8" }
	);
	return (r.stdout ?? "")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean)
		.map((l) => {
			const [pid = "0", ...path] = l.split("|");
			return { path: path.join("|"), pid: Number(pid) };
		});
}

/** Refuses to touch a server folder another run is using. */
export function assertServerFree(serverDir: string) {
	const dir = serverDir.toLowerCase().replaceAll("/", "\\");
	const busy = processPaths(["srcds", "srcds_win64"]).filter((p) =>
		p.path.toLowerCase().startsWith(dir)
	);
	if (busy.length > 0) {
		throw new Error(
			`a server already runs from ${serverDir} (pid ${busy.map((p) => p.pid).join(", ")}); wait for it to finish`
		);
	}
}
