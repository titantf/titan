// Supply-chain gate (`bun run check:hygiene`, CI job "Lint & audit").
// Pins the r5 supply review fixes (docs/ops/ci.md "Supply chain"):
// explicit lifecycle-script trust, release-age cooldowns, the desktop release
// split (read-only build, write-only publish), cargo-deny, digest-pinned
// images on the tested Node, Node from .node-version in CI, SBOMs + image scans.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TOML, YAML } from "bun";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const DIGEST = /@sha256:[0-9a-f]{64}$/;
const STORE_ENTRY = /^(@[^+@]+\+[^@]+|[^@]+)@/;
const LIFECYCLE = ["preinstall", "install", "postinstall"] as const;
const FROM_LINE = /^FROM\s+(\S+)/gm;
const COPY_FROM = /^COPY\s+--from=(\S+)/gm;
const SYNTAX_LINE = /^# syntax=(\S+)/m;
const IMAGE_LINE = /^\s*image:\s*(\S+)/gm;
const LOCAL_IMAGE = /^hype-[a-z-]+:/;
// dependabot-core, docker_compose file fetcher (FILENAME_REGEX): at most one
// dotted part after "compose".
const DEPENDABOT_COMPOSE_NAME =
	/(docker-)?compose(-[\w]+)?(?:\.[\w-]+)?\.ya?ml/i;
const DAY = 86_400;

interface Step {
	env?: Record<string, unknown>;
	run?: string;
	uses?: string;
	with?: Record<string, unknown>;
}
interface Job {
	if?: string;
	needs?: string | string[];
	permissions?: Record<string, string>;
	steps?: Step[];
	uses?: string;
}
interface Workflow {
	jobs: Partial<Record<string, Job>>;
}
const workflow = (file: string) =>
	YAML.parse(read(`.github/workflows/${file}`)) as Workflow;
const usesAction = (step: Step, action: string) =>
	step.uses?.startsWith(`${action}@`) ?? false;

describe("install scripts run only for explicitly trusted packages", () => {
	// Packages whose install scripts are deliberately NOT run (Bun blocks
	// them because they are not in trustedDependencies). Reason required.
	const BLOCKED: Record<string, string> = {
		protobufjs:
			"postinstall only checks/upgrades its own CLI deps; the trade bot uses the runtime library",
	};
	const pkg = JSON.parse(read("package.json")) as {
		trustedDependencies?: string[];
	};

	test("trustedDependencies is an explicit list (replaces Bun's default list)", () => {
		expect(pkg.trustedDependencies).toEqual(["esbuild"]);
	});

	// Reads every package.json in the store: about 40 s on NTFS.
	test("every installed package with install hooks is trusted or knowingly blocked", () => {
		const store = join(ROOT, "node_modules/.bun");
		expect(existsSync(store), "run `bun install` first").toBe(true);
		const withHooks = new Set<string>();
		for (const entry of readdirSync(store)) {
			const match = STORE_ENTRY.exec(entry);
			if (!match?.[1]) {
				continue;
			}
			const name = match[1].startsWith("@")
				? match[1].replace("+", "/")
				: match[1];
			const dir = join(store, entry, "node_modules", name);
			const manifest = join(dir, "package.json");
			if (!existsSync(manifest)) {
				continue;
			}
			const { scripts = {} } = JSON.parse(readFileSync(manifest, "utf8")) as {
				scripts?: Record<string, string>;
			};
			// binding.gyp without an install script means an implicit node-gyp build.
			if (
				LIFECYCLE.some((hook) => scripts[hook]) ||
				existsSync(join(dir, "binding.gyp"))
			) {
				withHooks.add(name);
			}
		}
		const known = new Set([
			...(pkg.trustedDependencies ?? []),
			...Object.keys(BLOCKED),
		]);
		const unreviewed = [...withHooks].filter((name) => !known.has(name));
		expect(
			unreviewed,
			"new install hooks: review them, then add to trustedDependencies or BLOCKED"
		).toEqual([]);
		for (const name of pkg.trustedDependencies ?? []) {
			expect(withHooks.has(name), `${name} no longer needs trust`).toBe(true);
		}
	}, 180_000);
});

describe("release-age cooldown", () => {
	test("bunfig.toml requires 14 days before resolving a new version", () => {
		const config = TOML.parse(read("bunfig.toml")) as {
			install?: { minimumReleaseAge?: number };
		};
		expect(config.install?.minimumReleaseAge).toBeGreaterThanOrEqual(14 * DAY);
	});

	test("every Dependabot ecosystem has a >= 14 day cooldown", () => {
		const { updates } = YAML.parse(read(".github/dependabot.yml")) as {
			updates: {
				"package-ecosystem": string;
				cooldown?: { "default-days"?: number };
			}[];
		};
		for (const update of updates) {
			expect(
				update.cooldown?.["default-days"],
				update["package-ecosystem"]
			).toBeGreaterThanOrEqual(14);
		}
		expect(updates.map((u) => u["package-ecosystem"])).toContain(
			"docker-compose"
		);
	});
});

describe("Rust dependency gate", () => {
	const check = workflow("desktop-check.yml");

	test("cargo-deny checks advisories, bans, licenses and sources on the locked tree", () => {
		const deny = check.jobs["cargo-deny"]?.steps?.find((s) =>
			usesAction(s, "EmbarkStudios/cargo-deny-action")
		);
		expect(deny?.with?.arguments).toBe("--locked");
		expect(deny?.with?.["command-arguments"]).toBe(
			"advisories bans licenses sources"
		);
		const config = TOML.parse(read("apps/desktop/src-tauri/deny.toml")) as {
			advisories: { ignore: { id: string; reason: string }[] };
		};
		for (const entry of config.advisories.ignore) {
			expect(entry.reason, entry.id).toBeTruthy();
		}
	});

	test("cargo clippy/test run with --locked", () => {
		const runs = (check.jobs.test?.steps ?? [])
			.map((s) => s.run ?? "")
			.filter((run) => run.startsWith("cargo "));
		expect(runs.length).toBeGreaterThan(1);
		for (const run of runs) {
			expect(run).toContain("--locked");
		}
	});

	test("the desktop's own zip is on 9.x (RUSTSEC-2026-0367..0369 fixed)", () => {
		const lock = TOML.parse(read("apps/desktop/src-tauri/Cargo.lock")) as {
			package: { name: string; version: string; dependencies?: string[] }[];
		};
		const app = lock.package.find((p) => p.name === "titan-desktop");
		const zip = app?.dependencies?.find((d) => d.startsWith("zip"));
		const version =
			zip?.split(" ")[1] ??
			lock.package.filter((p) => p.name === "zip").map((p) => p.version)[0];
		expect(Number(version?.split(".")[0])).toBeGreaterThanOrEqual(9);
	});
});

describe("container images", () => {
	const dockerfiles = readdirSync(join(ROOT, "apps"))
		.map((app) => `apps/${app}/Dockerfile`)
		.filter((path) => existsSync(join(ROOT, path)));
	const nodeVersion = read(".node-version").trim();
	const bunVersion = (
		JSON.parse(read("package.json")) as { packageManager: string }
	).packageManager.replace("bun@", "");

	test("every base image, COPY --from image and frontend is digest-pinned", () => {
		expect(dockerfiles.length).toBe(5);
		for (const path of dockerfiles) {
			const text = read(path);
			const stages = new Set(
				[...text.matchAll(/^FROM\s+\S+\s+AS\s+(\S+)/gim)].map((m) => m[1])
			);
			const refs = [
				// "scratch" is Docker's empty base, not an image: it has no digest.
				...[...text.matchAll(FROM_LINE)]
					.map((m) => m[1] ?? "")
					.filter((ref) => ref !== "scratch"),
				...[...text.matchAll(COPY_FROM)]
					.map((m) => m[1] ?? "")
					.filter((ref) => !stages.has(ref)),
				SYNTAX_LINE.exec(text)?.[1] ?? "missing # syntax=",
			];
			for (const ref of refs) {
				expect(ref, path).toMatch(DIGEST);
			}
		}
	});

	test("images run the Node and Bun versions CI tests (.node-version, packageManager)", () => {
		for (const path of dockerfiles) {
			const text = read(path);
			for (const [, ref = ""] of text.matchAll(
				/(?:FROM|--from=)\s*(node:\S+|oven\/bun:\S+)/g
			)) {
				const tag = ref.split("@")[0] ?? "";
				if (tag.startsWith("node:")) {
					expect(tag, path).toBe(`node:${nodeVersion}-alpine`);
				} else {
					expect(tag, path).toBe(`oven/bun:${bunVersion}-alpine`);
				}
			}
		}
	});

	test("Dependabot's docker-compose updater finds the compose file by name", () => {
		// docker-compose.prod.example.yml was never matched, so the mongo and
		// caddy pins were never bumped.
		expect(existsSync(join(ROOT, "docker-compose.prod-example.yml"))).toBe(
			true
		);
		expect("docker-compose.prod-example.yml").toMatch(DEPENDABOT_COMPOSE_NAME);
		expect("docker-compose.prod.example.yml").not.toMatch(
			DEPENDABOT_COMPOSE_NAME
		);
		const { updates } = YAML.parse(read(".github/dependabot.yml")) as {
			updates: { "package-ecosystem": string; directory?: string }[];
		};
		expect(
			updates.some(
				(u) =>
					u["package-ecosystem"] === "docker-compose" && u.directory === "/"
			)
		).toBe(true);
	});

	test("compose images are digest-pinned (locally built hype-* excepted)", () => {
		for (const path of ["docker-compose.prod-example.yml"]) {
			for (const [, image = ""] of read(path).matchAll(IMAGE_LINE)) {
				if (!LOCAL_IMAGE.test(image)) {
					expect(image, path).toMatch(DIGEST);
				}
			}
		}
	});

	test("CI builds every Dockerfile, keeps SBOMs and scans every image", () => {
		const job = workflow("ci-full.yml").jobs["docker-images"];
		const text = JSON.stringify(job?.steps);
		// The web image is built from its Dockerfile without the font lines.
		const web = "scripts/ci/web-dockerfile.sh";
		expect(read(web)).toContain("apps/web/Dockerfile");
		for (const path of dockerfiles) {
			expect(text, path).toContain(
				path === "apps/web/Dockerfile"
					? `${web} | docker build -f -`
					: `-f ${path}`
			);
		}
		const tags = [...text.matchAll(/-t (hype-[a-z-]+):ci/g)].map((m) => m[1]);
		const sboms = (job?.steps ?? [])
			.filter((s) => usesAction(s, "anchore/sbom-action"))
			.map((s) => s.with?.image);
		const scans = (job?.steps ?? []).filter((s) =>
			usesAction(s, "anchore/scan-action")
		);
		expect(sboms.sort()).toEqual(tags.map((t) => `${t}:ci`).sort());
		expect(scans.length).toBe(tags.length);
		for (const scan of scans) {
			expect(scan.with?.["severity-cutoff"]).toBe("high");
			expect(scan.with?.["only-fixed"]).toBe(true);
		}
	});
});

test("every CI job that installs packages uses Node from .node-version", () => {
	const missing: string[] = [];
	for (const file of readdirSync(join(ROOT, ".github/workflows"))) {
		for (const [id, job] of Object.entries(workflow(file).jobs)) {
			const steps = job?.steps ?? [];
			if (!steps.some((s) => s.run?.includes("bun install"))) {
				continue;
			}
			const node = steps.find((s) => usesAction(s, "actions/setup-node"));
			if (node?.with?.["node-version-file"] !== ".node-version") {
				missing.push(`${file}:${id}`);
			}
		}
	}
	expect(missing).toEqual([]);
});
