/**
 * Deployment files at the repository root (Dockerfiles, ignore files, the
 * production compose example and the secrets entrypoint). These are not
 * built in CI, so their load-bearing invariants are pinned here.
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { YAML } from "bun";

const ROOT = join(import.meta.dir, "../../../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const REGEX_SPECIALS = /[.+^${}()|[\]\\]/gu;
const USER_LINE = /^USER hype$/mu;
const HEALTHCHECK_LINE = /^HEALTHCHECK /mu;
const STOPSIGNAL_LINE = /^STOPSIGNAL SIGTERM$/mu;
const WORKDIR_LINE = /^WORKDIR (?<dir>\S+)/gmu;
const MD_LINK = /\]\((?<target>[^)\s]+)\)/gu;
const URL_SCHEME = /^[a-z]+:/iu;
const LOG_MAX_SIZE = /^\d+m$/u;
const CADDY_TRY_DURATION = /lb_try_duration \d+s/u;
const CADDY_PROXY_LINE = /^\treverse_proxy .*$/gmu;
const CADDY_RETRY_IMPORT = /^\t\timport retry_upstream$/gmu;
const GENERATE_TYPES_NO_AUTO =
	/^# @generateTsTypes\(path=\.\/src\/env\.ts, exposeEnv=local, auto=false\)$/mu;

/** .dockerignore pattern → RegExp (Docker semantics: `**`, `*`, `?`). */
function patternRegex(pattern: string): RegExp {
	let out = "";
	for (let i = 0; i < pattern.length; i += 1) {
		const ch = pattern[i] as string;
		if (pattern.startsWith("**/", i)) {
			out += "(?:.*/)?";
			i += 2;
		} else if (pattern.startsWith("**", i)) {
			out += ".*";
			i += 1;
		} else if (ch === "*") {
			out += "[^/]*";
		} else if (ch === "?") {
			out += "[^/]";
		} else {
			out += ch.replace(REGEX_SPECIALS, "\\$&");
		}
	}
	return new RegExp(`^${out}$`, "u");
}

/** Is `path` excluded from the build context? Last matching rule wins. */
function excluded(ignoreFile: string, path: string): boolean {
	const rules = ignoreFile
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith("#"));
	const parts = path.split("/");
	const prefixes = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
	let result = false;
	for (const rule of rules) {
		const negate = rule.startsWith("!");
		const re = patternRegex(negate ? rule.slice(1) : rule);
		if (prefixes.some((p) => re.test(p))) {
			result = !negate;
		}
	}
	return result;
}

describe("docker ignore files", () => {
	for (const file of [
		".dockerignore",
		"apps/trade-bot/Dockerfile.dockerignore",
	]) {
		const ignore = read(file);
		test(`${file} keeps every .env.schema in the context`, () => {
			for (const path of [
				"apps/server/.env.schema",
				"apps/web/.env.schema",
				"apps/fumadocs/.env.schema",
				"packages/db/.env.schema",
			]) {
				expect(excluded(ignore, path)).toBe(false);
			}
		});
		test(`${file} keeps app route folders named data (/settings/data)`, () => {
			expect(
				excluded(ignore, "apps/web/src/app/(site)/settings/data/page.tsx")
			).toBe(false);
			expect(excluded(ignore, "apps/server/data/dump.archive")).toBe(true);
		});
		test(`${file} still drops real env files, secrets and builds`, () => {
			for (const path of [
				".env",
				"apps/server/.env",
				"apps/web/.env.local",
				"apps/server/.env.production",
				"apps/server/.env.production.local",
				"apps/trade-bot/secrets/token",
				"apps/web/node_modules/next/package.json",
				"apps/web/.next/BUILD_ID",
				// Large trees no image needs.
				"game/tf/addons/sourcemod/plugins/titan-api.smx",
				"build/game/plugins/titan-api.smx",
				"apps/desktop/src-tauri/target/release/titan-desktop",
				"apps/web/e2e/__screenshots__/user/light-1440/index.png",
			]) {
				expect(excluded(ignore, path)).toBe(true);
			}
		});
	}
});

describe("app Dockerfiles", () => {
	const server = read("apps/server/Dockerfile");
	const web = read("apps/web/Dockerfile");
	const docs = read("apps/fumadocs/Dockerfile");
	const lastWorkdir = (dockerfile: string) =>
		[...dockerfile.matchAll(WORKDIR_LINE)].at(-1)?.[1];

	test("varlock apps run from the directory that holds their .env.schema", () => {
		expect(lastWorkdir(server)).toBe("/app/apps/server");
		expect(server).toContain("/repo/apps/server/.env.schema /app/apps/server/");
		expect(lastWorkdir(web)).toBe("/app/apps/web");
		expect(web).toContain(
			"/repo/apps/web/.env.schema /app/apps/web/.env.schema"
		);
	});

	test("every image runs as the fixed non-root uid with health + SIGTERM", () => {
		for (const dockerfile of [server, web, docs]) {
			expect(dockerfile).toContain("adduser -u 10001");
			expect(dockerfile).toMatch(USER_LINE);
			expect(dockerfile).toMatch(HEALTHCHECK_LINE);
			expect(dockerfile).toMatch(STOPSIGNAL_LINE);
		}
	});

	test("the server binds all interfaces only inside the container", () => {
		expect(server).toContain("HOST=0.0.0.0");
	});

	test("the API image never writes src/env.ts at boot (no writable src/ in the image)", () => {
		// varlock regenerates @generateTsTypes output on load unless auto=false;
		// the runtime image is non-root and read_only (scripts/ops/server-image-smoke.ts).
		expect(read("apps/server/.env.schema")).toMatch(GENERATE_TYPES_NO_AUTO);
	});

	test("the docs build stage (--filter fumadocs) installs the varlock binary", () => {
		// Root overrides @next/env with the varlock integration, which exits when
		// no varlock binary is installed for the filtered workspace.
		const pkg = JSON.parse(read("apps/fumadocs/package.json")) as {
			devDependencies?: Record<string, string>;
		};
		expect(pkg.devDependencies?.varlock).toBeTruthy();
		expect(read("apps/fumadocs/Dockerfile")).toContain("--filter fumadocs");
	});

	test("Next apps build standalone output", () => {
		expect(web).toContain("NEXT_OUTPUT=standalone");
		expect(docs).toContain("NEXT_OUTPUT=standalone");
		expect(read("apps/web/next.config.ts")).toContain('"standalone"');
		expect(read("apps/fumadocs/next.config.mjs")).toContain('"standalone"');
	});
});

describe("docker-compose.prod-example.yml", () => {
	const compose = YAML.parse(read("docker-compose.prod-example.yml")) as {
		services: Partial<
			Record<
				string,
				{
					command?: string[];
					depends_on?: Record<string, { condition: string }> | string[];
					deploy?: { replicas?: number };
					environment?: Record<string, string>;
					logging?: {
						driver?: string;
						options?: Record<string, string>;
					};
					ports?: string[];
					stop_grace_period?: string;
				}
			>
		>;
	};
	const { services } = compose;

	test("servers start only after the one-shot index sync succeeded", () => {
		expect(services["sync-indexes"]?.command).toEqual([
			"bun",
			"dist/sync-indexes.mjs",
		]);
		for (const name of ["api", "scheduler"]) {
			expect(services[name]?.depends_on).toEqual({
				"sync-indexes": { condition: "service_completed_successfully" },
			});
		}
	});

	test("one scheduler runs jobs; request replicas never do", () => {
		expect(services.scheduler?.environment?.JOBS_ENABLED).toBe("true");
		expect(services.scheduler?.deploy?.replicas ?? 1).toBe(1);
		expect(services.api?.environment?.JOBS_ENABLED).toBe("false");
		expect(services["sync-indexes"]?.environment?.JOBS_ENABLED).toBe("false");
	});

	test("the game rev watcher runs on the scheduler only (one replica is enough)", () => {
		expect(services.scheduler?.environment?.GAME_REV_WATCHER).toBe("true");
		expect(services.api?.environment?.GAME_REV_WATCHER).toBe("false");
		expect(services["sync-indexes"]?.environment?.GAME_REV_WATCHER).toBe(
			"false"
		);
	});

	test("the live stream is served by the request replicas only", () => {
		expect(services.api?.environment?.LIVE_STREAM).toBe("true");
		expect(services.scheduler?.environment?.LIVE_STREAM).toBe("false");
		expect(services["sync-indexes"]?.environment?.LIVE_STREAM).toBe("false");
	});

	test("production client-IP rule is explicit and only the edge publishes ports", () => {
		const env = services.api?.environment ?? {};
		expect([env.CLIENT_IP_HEADER, env.TRUSTED_PROXY_HOPS].some(Boolean)).toBe(
			true
		);
		const published = Object.entries(services)
			.filter(([, s]) => (s?.ports ?? []).length > 0)
			.map(([name]) => name);
		expect(published).toEqual(["mongo", "edge"]);
		// MongoDB only on loopback (host-side import/backup tooling).
		for (const port of services.mongo?.ports ?? []) {
			expect(port.startsWith("127.0.0.1:")).toBe(true);
		}
	});

	test("MongoDB runs with auth (keyFile, root from a secret) and the API connects as a least-privilege user", () => {
		const mongo = services.mongo as
			| { command?: string[]; environment?: Record<string, string> }
			| undefined;
		expect(mongo?.command).toContain("--keyFile");
		expect(mongo?.environment?.MONGO_INITDB_ROOT_PASSWORD_FILE).toBeTruthy();
		const init = read("docker/mongo-init/01-users.js");
		for (const user of ["hype_app", "backup", "restore"]) {
			expect(init).toContain(`user: "${user}"`);
		}
		for (const name of ["api", "scheduler", "sync-indexes"]) {
			const env = services[name]?.environment ?? {};
			expect(env.DATABASE_URL).toBeUndefined();
			expect(env.DATABASE_URL_FILE).toBe("/run/secrets/database_url");
		}
	});

	test("every service caps its Docker logs (an uncapped json-file fills the disk)", () => {
		for (const [name, service] of Object.entries(services)) {
			expect(service?.logging?.driver, name).toBe("json-file");
			expect(service?.logging?.options?.["max-size"], name).toMatch(
				LOG_MAX_SIZE
			);
			expect(
				Number(service?.logging?.options?.["max-file"]),
				name
			).toBeGreaterThan(1);
		}
	});

	test("mongod gets time to shut down cleanly before Docker kills it", () => {
		expect(services.mongo?.stop_grace_period).toBe("60s");
	});

	test("the edge retries a refused upstream dial instead of answering 502 during a deploy", () => {
		for (const file of [
			"docker/Caddyfile.example",
			"docker/Caddyfile.cloudflare.example",
		]) {
			const caddyfile = read(file);
			expect(caddyfile, file).toMatch(CADDY_TRY_DURATION);
			const proxies = caddyfile.match(CADDY_PROXY_LINE) ?? [];
			expect(proxies.length, file).toBe(2);
			expect(caddyfile.match(CADDY_RETRY_IMPORT)?.length, file).toBe(
				proxies.length
			);
		}
	});

	test("the Cloudflare Email Routing token reaches the servers as a file secret only", () => {
		for (const name of ["api", "scheduler"]) {
			const env = services[name]?.environment ?? {};
			expect(env.CLOUDFLARE_EMAIL_ROUTING_TOKEN_FILE).toBe(
				"/run/secrets/cloudflare_email_routing_token"
			);
			expect(env.CLOUDFLARE_EMAIL_ROUTING_TOKEN).toBeUndefined();
		}
	});

	test("the API shares the included trade bot's credentials as file secrets", () => {
		expect(read("docker-compose.prod-example.yml")).toContain(
			"apps/trade-bot/docker-compose.example.yml"
		);
		for (const name of ["api", "scheduler"]) {
			const env = services[name]?.environment ?? {};
			expect(env.TRADEBOT_HMAC_SECRET_FILE).toBe(
				"/run/secrets/bot_hmac_secret"
			);
			expect(env.TRADEBOT_API_TOKEN_SHA256_FILE).toBeTruthy();
			expect(env.TRADEBOT_HMAC_SECRET).toBeUndefined();
		}
	});
});

describe("docker/env-from-files.sh", () => {
	const script = join(ROOT, "docker/env-from-files.sh");
	const run = (env: Record<string, string>) =>
		spawnSync(
			"sh",
			// biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion
			[script, "sh", "-c", 'printf "%s|%s" "$SECRET" "${SECRET_FILE-unset}"'],
			{
				encoding: "utf8",
				env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...env },
			}
		);

	test("exports NAME from NAME_FILE and drops NAME_FILE", () => {
		const dir = mkdtempSync(join(tmpdir(), "env-from-files-"));
		try {
			const file = join(dir, "secret");
			writeFileSync(file, "s3cr3t value\n");
			const res = run({ SECRET_FILE: file });
			expect(res.status).toBe(0);
			expect(res.stdout).toBe("s3cr3t value|unset");
		} finally {
			rmSync(dir, { force: true, recursive: true });
		}
	});

	test("refuses NAME and NAME_FILE together, and unreadable files", () => {
		expect(run({ SECRET: "a", SECRET_FILE: "/etc/hostname" }).status).toBe(64);
		expect(run({ SECRET_FILE: "/nonexistent/secret" }).status).toBe(66);
	});

	test("passes the environment through untouched without *_FILE", () => {
		const res = run({ SECRET: "plain" });
		expect(res.status).toBe(0);
		expect(res.stdout).toBe("plain|unset");
	});
});

describe("deploy docs", () => {
	for (const doc of ["README.md", "docs/DEVELOPMENT.md"]) {
		test(`${doc}: relative links resolve`, () => {
			const dir = doc.includes("/") ? doc.slice(0, doc.lastIndexOf("/")) : "";
			const missing = [...read(doc).matchAll(MD_LINK)]
				.map((m) => (m[1] ?? "").split("#")[0] ?? "")
				.filter((target) => target && !URL_SCHEME.test(target))
				.filter((target) => !existsSync(join(ROOT, dir, target)));
			expect(missing).toEqual([]);
		});
	}

	test("README points to the guide that links deploy files", () => {
		expect(read("README.md")).toContain("](docs/DEVELOPMENT.md)");
		const guide = read("docs/DEVELOPMENT.md");
		for (const target of [
			"../apps/server/Dockerfile",
			"../apps/web/Dockerfile",
			"../docker-compose.prod-example.yml",
		]) {
			expect(guide).toContain(`](${target})`);
		}
	});
});
