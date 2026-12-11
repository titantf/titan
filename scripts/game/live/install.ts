/**
 * Builds the plugins and installs a clean titan server into the local TF2
 * dedicated server, the way docs/ops/game-servers.md §3 installs a real one:
 * the pinned runtime, the kept stock plugins, the vendored plugins, gamedata,
 * translations, configs and the titan-* plugins (compiled here, as the test
 * build with TITAN_LIVETEST). Every run starts from a fresh plugin folder and
 * a fresh titan-api install identity.
 */
import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import type { LiveConfig } from "./config";
import { BUILD, GAME, ROOT, SCRIPTING, TESTS } from "./config";
import type { ArtifactName } from "./runtime";

const SM = "addons/sourcemod";
const NEWLINE = /\r?\n/u;
const COMMENT = /#.*/u;
const SP_EXT = /\.sp$/u;
const SMX_EXT = /\.smx$/u;

/** Test plugins of game/tests (not in game/plugins.txt, never shipped). */
export function testPlugins(): string[] {
	return readdirSync(TESTS).filter((f) => f.endsWith(".sp"));
}

/** The titan plugins of game/plugins.txt, as .smx file names. */
export function titanPlugins(): string[] {
	return readFileSync(join(GAME, "plugins.txt"), "utf8")
		.split(NEWLINE)
		.map((l) => l.replace(COMMENT, "").trim())
		.filter(Boolean)
		.map((l) => l.replace(SP_EXT, ".smx"));
}

/**
 * The bash that runs compile.sh: LIVE_BASH, else Git for Windows' bash (a
 * PowerShell or cmd window has no bash on PATH, and System32\bash.exe is WSL,
 * which cannot run the Windows compiler), else bash from PATH.
 */
export function findBash(): string {
	if (process.env.LIVE_BASH) {
		return process.env.LIVE_BASH;
	}
	const roots = [
		process.env.ProgramFiles,
		process.env["ProgramFiles(x86)"],
		process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs"),
	];
	for (const root of roots) {
		const bash = root && join(root, "Git", "bin", "bash.exe");
		if (bash && existsSync(bash)) {
			return bash;
		}
	}
	return "bash";
}

/** Compiles plugins.txt plus the test plugins with the pinned compiler. */
export function compile(runtime: Record<ArtifactName, string>): string {
	const scripting = join(runtime.compiler, SM, "scripting");
	const spcomp = ["spcomp64.exe", "spcomp.exe"]
		.map((f) => join(scripting, f))
		.find((f) => existsSync(f));
	if (!spcomp) {
		throw new Error(`no spcomp in ${scripting}`);
	}
	const out = join(BUILD, "plugins");
	rmSync(out, { force: true, recursive: true });
	const tests = testPlugins().map((f) =>
		relative(SCRIPTING, join(TESTS, f)).replaceAll("\\", "/")
	);
	const plugins = titanPlugins().map((f) => f.replace(SMX_EXT, ".sp"));
	const bash = findBash();
	const r = spawnSync(
		bash,
		[
			join(GAME, "scripts/compile.sh").replaceAll("\\", "/"),
			"--out",
			out.replaceAll("\\", "/"),
			"--define",
			"TITAN_LIVETEST",
			"--include",
			join(TESTS, "include").replaceAll("\\", "/"),
			...plugins,
			...tests,
		],
		{
			cwd: ROOT,
			env: { ...process.env, SPCOMP: spcomp.replaceAll("\\", "/") },
			stdio: ["ignore", "inherit", "inherit"],
		}
	);
	if (r.error) {
		throw new Error(
			`could not run ${bash} (${r.error.message}); install Git for Windows or set LIVE_BASH`
		);
	}
	if (r.status !== 0) {
		throw new Error("compiling the plugins failed");
	}
	return out;
}

function copy(from: string, to: string) {
	cpSync(from, to, { force: true, recursive: true });
}

/** SourceMod, Metamod and REST in Pawn, with only the stock plugins a titan server keeps. */
export function installRuntime(
	tf: string,
	runtime: Record<ArtifactName, string>
) {
	const sm = join(runtime.sourcemod, SM);
	for (const dir of [
		"bin",
		"extensions",
		"gamedata",
		"translations",
		"configs",
	]) {
		copy(join(sm, dir), join(tf, SM, dir));
	}
	copy(join(runtime.sourcemod, "cfg/sourcemod"), join(tf, "cfg/sourcemod"));
	const stock = JSON.parse(
		readFileSync(join(GAME, "vendor/stock-plugins.json"), "utf8")
	) as { keep: string[] };
	const vendored = vendoredPlugins();
	for (const name of stock.keep) {
		if (!vendored.includes(`${name}.smx`)) {
			copy(
				join(sm, "plugins", `${name}.smx`),
				join(tf, SM, "plugins", `${name}.smx`)
			);
		}
	}
	copy(
		join(runtime.metamod, "addons/metamod/bin"),
		join(tf, "addons/metamod/bin")
	);
	const rip = join(runtime.ripext, SM);
	copy(
		join(rip, "extensions/rip.ext.dll"),
		join(tf, SM, "extensions/rip.ext.dll")
	);
	copy(join(rip, "configs/ripext"), join(tf, SM, "configs/ripext"));
}

/** Enabled vendored .smx of game/vendor/plugins.json (plugins/disabled stays out). */
function vendoredPlugins(): string[] {
	const manifest = JSON.parse(
		readFileSync(join(GAME, "vendor/plugins.json"), "utf8")
	) as { plugins: { enabled: boolean; path: string }[] };
	return manifest.plugins
		.filter((p) => p.enabled && !p.path.includes("/"))
		.map((p) => p.path);
}

/** The repo's game files (runbook §3 table), on top of the runtime. */
function installRepo(tf: string) {
	const repoSm = join(GAME, "tf", SM);
	copy(join(repoSm, "gamedata"), join(tf, SM, "gamedata"));
	copy(join(repoSm, "translations"), join(tf, SM, "translations"));
	copy(join(repoSm, "data"), join(tf, SM, "data"));
	for (const entry of readdirSync(join(repoSm, "configs"))) {
		// databases.cfg is the production MySQL layout: keep SourceMod's SQLite one.
		if (entry !== "databases.cfg" && !entry.endsWith(".example.cfg")) {
			copy(join(repoSm, "configs", entry), join(tf, SM, "configs", entry));
		}
	}
	for (const file of vendoredPlugins()) {
		copy(join(repoSm, "plugins", file), join(tf, SM, "plugins", file));
	}
	copy(join(GAME, "tf/addons/metamod.vdf"), join(tf, "addons/metamod.vdf"));
	copy(join(GAME, "tf/addons/metamod"), join(tf, "addons/metamod"));
	copy(join(GAME, "tf/cfg"), join(tf, "cfg"));
}

function writeConfigs(tf: string, cfg: LiveConfig, token: string) {
	const titan = join(tf, SM, "configs/titan");
	mkdirSync(titan, { recursive: true });
	writeFileSync(
		join(titan, "api.cfg"),
		[
			"// Written by scripts/game/live for a local test run. Not a real token.",
			'"TitanAPI"',
			"{",
			`\t"base_url"\t"http://127.0.0.1:${cfg.apiPort}/api/game/v1"`,
			`\t"token"\t"${token}"`,
			'\t"allow_insecure"\t"1"',
			'\t"timeout"\t"10"',
			'\t"hibernation"\t"0"',
			'\t"allowed_hosts"\t""',
			"}",
			"",
		].join("\n")
	);
	// The plugins the boot suite expects running (titan-livetest reads it).
	writeFileSync(
		join(titan, "livetest-plugins.txt"),
		`${titanPlugins().join("\n")}\n`
	);
	const site = `http://127.0.0.1:${cfg.apiPort}`;
	// server.cfg runs after the command line, so it owns every setting here:
	// a server.cfg left by another project must not change the RCON password.
	writeFileSync(
		join(tf, "cfg/server.cfg"),
		[
			"// Written by scripts/game/live for each run: a local, LAN-only test server.",
			'hostname "titan live test"',
			`rcon_password "${cfg.rconPassword}"`,
			"sv_lan 1",
			"log on",
			"sv_cheats 0",
			"mp_waitingforplayers_time 0",
			"mp_autoteambalance 0",
			"mp_teams_unbalance_limit 0",
			"tf_bot_quota 0",
			"tf_bot_join_after_player 0",
			// The taunt suite needs one bot of each class: bots must not switch
			// class after dying. The spawn-room switch is a cheat cvar, so
			// titan-livetest turns it off (PinBotClasses).
			"tf_bot_keep_class_after_death 1",
			'titan_api_url ""',
			`titan_site_url "${site}"`,
			"",
		].join("\n")
	);
}

/** Fresh plugin folder, fresh install identity, empty logs. */
export function clean(tf: string) {
	rmSync(join(tf, SM, "plugins"), { force: true, recursive: true });
	rmSync(join(tf, SM, "logs"), { force: true, recursive: true });
	const sqlite = join(tf, SM, "data/sqlite");
	if (existsSync(sqlite)) {
		for (const f of readdirSync(sqlite)) {
			if (f.startsWith("titan_local")) {
				rmSync(join(sqlite, f), { force: true });
			}
		}
	}
	// Plugin configs are written again with their defaults on first start.
	const smCfg = join(tf, "cfg/sourcemod");
	if (existsSync(smCfg)) {
		for (const f of readdirSync(smCfg)) {
			if (f.startsWith("titan-")) {
				rmSync(join(smCfg, f), { force: true });
			}
		}
	}
	rmSync(join(tf, "console.log"), { force: true });
}

export function install(
	cfg: LiveConfig,
	runtime: Record<ArtifactName, string>,
	plugins: string,
	token: string
) {
	const tf = join(cfg.serverDir, "tf");
	clean(tf);
	installRuntime(tf, runtime);
	installRepo(tf);
	copy(plugins, join(tf, SM, "plugins"));
	writeConfigs(tf, cfg, token);
}
