/**
 * The local TF2 dedicated server of a live test run: 32-bit srcds.exe (the
 * game servers run the 32-bit SourceMod 1.12 runtime), LAN only, bound to
 * 127.0.0.1, console mirrored to tf/console.log (-condebug), driven over RCON.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "bun";

import type { LiveConfig } from "./config";
import { Rcon } from "./rcon";

/** What starting and reading a server needs (the capture rig reuses these, scripts/game/mapshot). */
export type ServerTarget = Pick<
	LiveConfig,
	"map" | "port" | "rconPassword" | "serverDir"
>;

export function consolePath(cfg: ServerTarget): string {
	return join(cfg.serverDir, "tf/console.log");
}

export function readConsole(cfg: ServerTarget): string {
	const path = consolePath(cfg);
	return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** SourceMod error log lines of this run (the logs folder is emptied before it). */
export function readErrorLogs(cfg: ServerTarget): string {
	const dir = join(cfg.serverDir, "tf/addons/sourcemod/logs");
	if (!existsSync(dir)) {
		return "";
	}
	return readdirSync(dir)
		.filter((f) => f.startsWith("errors_"))
		.map((f) => readFileSync(join(dir, f), "utf8"))
		.join("\n");
}

/** A running srcds, known by its process id. */
export interface ServerProcess {
	pid: number;
}

/** True while the process exists (signal 0 only checks). */
export function isRunning(server: ServerProcess): boolean {
	try {
		process.kill(server.pid, 0);
		return true;
	} catch {
		return false;
	}
}

export function startServer(cfg: ServerTarget): ServerProcess {
	const args = [
		"-game",
		"tf",
		"-console",
		"-condebug",
		"-nocrashdialog",
		"-nohltv",
		"-insecure",
		"+ip",
		"127.0.0.1",
		"-port",
		String(cfg.port),
		"+clientport",
		String(cfg.port + 1),
		"+maxplayers",
		"24",
		"+sv_lan",
		"1",
		"+rcon_password",
		cfg.rconPassword,
		"+map",
		cfg.map,
	];
	// srcds -console needs a console of its own: started without one (a piped
	// or detached child) it dies on "CTextConsoleWin32::GetLine:
	// !GetNumberOfConsoleInputEvents". Start-Process gives it a hidden one.
	const quoted = args.map((a) => `'${a.replaceAll("'", "''")}'`).join(",");
	const exe = join(cfg.serverDir, "srcds.exe").replaceAll("'", "''");
	const dir = cfg.serverDir.replaceAll("'", "''");
	const r = spawnSync(
		"powershell.exe",
		[
			"-NoProfile",
			"-NonInteractive",
			"-Command",
			`(Start-Process -FilePath '${exe}' -WorkingDirectory '${dir}' -ArgumentList ${quoted} -WindowStyle Hidden -PassThru).Id`,
		],
		{ encoding: "utf8" }
	);
	const pid = Number(r.stdout.trim());
	if (r.status !== 0 || !Number.isInteger(pid) || pid <= 0) {
		throw new Error(`starting srcds failed: ${r.stderr || r.stdout}`);
	}
	return { pid };
}

/** Waits until the server answers RCON (map loaded, SourceMod up). */
export async function waitForRcon(
	cfg: ServerTarget,
	server: ServerProcess,
	timeoutMs = 240_000
): Promise<Rcon> {
	const end = Date.now() + timeoutMs;
	let last = "";
	while (Date.now() < end) {
		if (!isRunning(server)) {
			throw new Error(
				"srcds exited during start, see build/game/live/console.log"
			);
		}
		try {
			const rcon = await Rcon.open(
				"127.0.0.1",
				cfg.port,
				cfg.rconPassword,
				5000
			);
			const answer = await rcon.exec("sm version");
			if (answer.includes("SourceMod Version")) {
				return rcon;
			}
			last = answer;
			rcon.close();
		} catch (error) {
			last = String(error);
		}
		await sleep(2000);
	}
	throw new Error(
		`the server did not come up in ${timeoutMs / 1000}s (${last})`
	);
}

/** Waits for a console line matching `pattern` written after `from` (a console.log length). */
export async function waitForConsole(
	cfg: ServerTarget,
	pattern: RegExp,
	from: number,
	timeoutMs: number
): Promise<string | null> {
	const end = Date.now() + timeoutMs;
	while (Date.now() < end) {
		const text = readConsole(cfg).slice(from);
		const m = pattern.exec(text);
		if (m) {
			return m[0];
		}
		await sleep(500);
	}
	return null;
}

export async function stopServer(server: ServerProcess, rcon: Rcon | null) {
	try {
		await rcon?.exec("quit", 5000);
	} catch {
		// The connection drops while the server quits.
	}
	rcon?.close();
	for (let i = 0; i < 20 && isRunning(server); i += 1) {
		await sleep(500);
	}
	if (isRunning(server)) {
		spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
			stdio: "ignore",
		});
	}
}
