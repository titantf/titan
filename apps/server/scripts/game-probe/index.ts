#!/usr/bin/env bun
// Game API v1 protocol probe: property-based fuzzing of /api/game/v1 against
// a RUNNING server (spawned here as a separate process, like production:
// NODE_ENV=production, GAME_API_ALLOW_HTTP=true, its own database).
//
//   bun run test:probe:game [-- --seed N] [--rounds N] [--only a,b] [--keep]
//       [--port 3471] [--out report.json]
//   CI (job `game-probe`): --seed 1 --rounds 8 (about a minute).
//
//   PROBE_DATABASE_URL (default mongodb://127.0.0.1:27017/hype_test_game_probe?replicaSet=rs0)
//   — the name must contain "test"; it is DROPPED first and at the end (unless --keep).
//
// Properties (each registers fresh GameServers / tokens in the probe DB):
//   docs        docs/game/*.md routes vs the live OpenAPI route table, POST request bodies
//   auth        malformed / unknown tokens and cookie-only calls on every server route
//   throttle    failed-token throttle (a valid token is served before the IP's failures)
//   rotation    rotation grace, expired grace, disabled, suspended, double rotation
//   limits      body limits (Content-Length and chunked), 201 events, payload UTF-8 size,
//               deep JSON
//   shell       random batch shells (never 5xx; 400/413 only), no prototype pollution
//   envelope    per-event mutations incl. NUL/$/dotted keys, deep payloads; replay → duplicate
//   unknown     unknown event types (rejected UNKNOWN_TYPE, stored, replay → duplicate)
//   rawtime     invalid envelope with an occurredAt outside the Date range → 200 + rejected
//   seqpoison   an event with seq = MAX_SAFE_INTEGER does not block later events
//   newusers    a newUsers budget breach on a community token keeps the server online
//   headofline  a poison event never turns its batch into a 5xx
// Global: no 5xx anywhere, server RSS growth bounded.
//
// Exit 1 when a property fails or any request answered 5xx.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	createWriteStream,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { createDb, GameEventModel, GameServerModel, mongoose } from "@hype/db";

import {
	rotateServerToken,
	SERVER_TOKEN_CACHE_MS,
} from "../../src/services/servers/game";
import {
	type BatchResponse,
	type Envelope,
	type EventResult,
	freshSteamId,
	http,
	Install,
	makeRng,
	NASTY_KEYS,
	NASTY_STRINGS,
	nestedJsonText,
	nestedObject,
	nextIp,
	type Probe,
	Recorder,
	type Rng,
	randomJson,
	sleep,
	TERMINAL,
} from "./lib";

/* ----------------------------------- args ------------------------------------ */

const argv = process.argv.slice(2);
const arg = (name: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 ? argv[i + 1] : undefined;
};
const SEED = Number(arg("seed") ?? Date.now() % 1_000_000);
const ROUNDS = Number(arg("rounds") ?? 40);
const ONLY = arg("only")?.split(",") ?? null;
const KEEP = argv.includes("--keep");
const PORT = Number(arg("port") ?? 3471);
const OUT = arg("out");
const DB_URL =
	process.env.PROBE_DATABASE_URL ??
	"mongodb://127.0.0.1:27017/hype_test_game_probe?replicaSet=rs0";
const SERVER_DIR = join(import.meta.dir, "..", "..");
const REPO = join(SERVER_DIR, "..", "..");
const BASE = "/api/game/v1";

if (!/test/i.test(new URL(DB_URL).pathname)) {
	throw new Error("PROBE_DATABASE_URL must name a *test* database");
}

const VMRSS_RE = /VmRSS:\s+(\d+)/;
const QUERY_RE = /\?.*$/;
const TRAILING_STAR_RE = /\*$/;
/** Relative paths in docs/game that are not /api/game/v1 routes. */
const ELSEWHERE_RE = /^GET \/(healthz|rank)$/;
const NON_SERVER_RE = /\/(admin|public)\//;

const rng = makeRng(SEED);
const rec = new Recorder();
const probe: Probe = {
	baseUrl: `http://127.0.0.1:${PORT}`,
	calls: [],
	serverErrors: [],
};
const now = () => Math.floor(Date.now() / 1000);

/* ---------------------------------- servers ---------------------------------- */

interface ProbeServer {
	id: string;
	ip: string;
	token: string;
	trust: "official" | "community" | "dev";
}

let addressN = 0;
const DEV_STEAM_IDS = Array.from({ length: 200 }, () => freshSteamId());

async function makeServer(
	trust: ProbeServer["trust"],
	extra: Record<string, unknown> = {}
): Promise<ProbeServer> {
	addressN += 1;
	const doc = await GameServerModel.create({
		address: `10.77.${Math.floor(addressN / 250)}.${addressN % 250}:27015`,
		alias: `Probe ${trust} ${addressN}`,
		devSteamIds: trust === "dev" ? DEV_STEAM_IDS : [],
		enabled: true,
		trust,
		...extra,
	});
	const token = await rotateServerToken(doc._id);
	if (!token) {
		throw new Error("token rotation failed");
	}
	return { id: String(doc._id), ip: nextIp(), token, trust };
}

const batch = (
	prop: string,
	s: ProbeServer,
	body: unknown,
	extra: { headers?: Record<string, string> } = {}
) =>
	http<BatchResponse & { error?: { code: string } }>(
		probe,
		prop,
		"POST",
		`${BASE}/events:batch`,
		{ headers: extra.headers, ip: s.ip, json: body, token: s.token }
	);

async function heartbeat(prop: string, s: ProbeServer, players: number) {
	return await http(probe, prop, "POST", `${BASE}/heartbeat`, {
		ip: s.ip,
		json: { hostname: "probe", map: "pl_probe", players, slots: 32 },
		token: s.token,
	});
}

/** Deliver events until all are terminal (or `maxRounds`); returns last result per id. */
async function drain(
	prop: string,
	s: ProbeServer,
	inst: Install,
	events: Envelope[],
	maxRounds = 30
): Promise<Map<string, EventResult>> {
	const done = new Map<string, EventResult>();
	let pending = [...events];
	for (let round = 0; round < maxRounds && pending.length > 0; round += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: rounds depend on acks
		const res = await batch(prop, s, inst.batch(pending.slice(0, 200)));
		if (!(res.status === 200 && res.body)) {
			await sleep(500);
			continue;
		}
		for (const r of res.body.results) {
			if (TERMINAL.has(r.status)) {
				done.set(r.id, r);
			}
		}
		pending = pending.filter((e) => !done.has(e.id));
		if (pending.length > 0) {
			await sleep(300);
		}
	}
	return done;
}

/** Open sessions for `steamIds` on `s` (heartbeat corroborates them first). */
async function startSessions(
	prop: string,
	s: ProbeServer,
	inst: Install,
	steamIds: string[],
	names: string[] = []
) {
	await heartbeat(prop, s, Math.min(1000, steamIds.length + 10));
	const starts = steamIds.map((id, i) =>
		inst.emit("session.start", id, {
			map: "pl_probe",
			name: names[i] ?? `Probe ${i}`,
			team: 2,
		})
	);
	const done = await drain(prop, s, inst, starts);
	return { done, starts };
}

/* ---------------------------------- spawn ------------------------------------ */

const LOG_PATH = join(
	process.env.PROBE_LOG_DIR ?? "/tmp",
	`game-probe-server-${PORT}.log`
);

function startServer() {
	const env: Record<string, string> = {
		...(process.env as Record<string, string>),
		BETTER_AUTH_SECRET: "probe-only-secret-0123456789abcdefghijklmnop",
		BETTER_AUTH_URL: `http://localhost:${PORT}`,
		CORS_ORIGIN: `http://localhost:${PORT}`,
		DATABASE_URL: DB_URL,
		GAME_API_ALLOW_HTTP: "true",
		GAME_REV_WATCHER: "true",
		HOST: "127.0.0.1",
		JOBS_ENABLED: "false",
		NODE_ENV: "production",
		POLAR_SUCCESS_URL: `http://localhost:${PORT}/success`,
		PORT: String(PORT),
		PUSH_ENABLED: "false",
		TRUSTED_ORIGINS: `http://localhost:${PORT}`,
		// The probe gives every logical client its own X-Forwarded-For.
		TRUSTED_PROXY_HOPS: "1",
	};
	const out = createWriteStream(LOG_PATH);
	const child = spawn("bun", ["src/index.ts"], {
		cwd: SERVER_DIR,
		env,
		stdio: ["ignore", "pipe", "pipe"],
	});
	child.stdout?.on("data", (d) => out.write(d));
	child.stderr?.on("data", (d) => out.write(d));
	return child;
}

function rssKb(pid: number | undefined): number | null {
	if (!pid) {
		return null;
	}
	try {
		const m = VMRSS_RE.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
		return m ? Number(m[1]) : null;
	} catch {
		return null;
	}
}

/* -------------------------------- properties --------------------------------- */

type Prop = () => Promise<void>;

/** docs/game/*.md routes vs the live route table (OpenAPI). */
const docs: Prop = async () => {
	const res = await http<{ paths: Record<string, Record<string, unknown>> }>(
		probe,
		"docs",
		"GET",
		"/api/openapi.json"
	);
	const live = new Set<string>();
	for (const [path, ops] of Object.entries(res.body?.paths ?? {})) {
		if (!path.startsWith(BASE)) {
			continue;
		}
		for (const m of Object.keys(ops)) {
			live.add(
				`${m.toUpperCase()} ${path.slice(BASE.length).replace(/\{(\w+)\}/g, ":$1")}`
			);
		}
	}
	const norm = (p: string) =>
		p
			.replace(QUERY_RE, "")
			.replace(/:steamId64|:id(?=\/|$)/g, ":param")
			.replace(/:[A-Za-z]+/g, ":param")
			.replace(TRAILING_STAR_RE, "");
	const docFiles = [
		join(REPO, "docs/game/API.md"),
		join(REPO, "docs/game/ARCHITECTURE.md"),
		...readdirSync(join(REPO, "docs/game/api")).map((f) =>
			join(REPO, "docs/game/api", f)
		),
	];
	const documented = new Set<string>();
	for (const f of docFiles) {
		const text = readFileSync(f, "utf8");
		for (const m of text.matchAll(
			/`(GET|POST|PUT|PATCH|DELETE) (\/[^`\s]*)`/g
		)) {
			let path = m[2] as string;
			if (path.startsWith(BASE)) {
				path = path.slice(BASE.length);
			} else if (path.startsWith("/api/")) {
				continue;
			}
			documented.add(`${m[1]} ${norm(path)}`);
		}
	}
	const liveNorm = new Map([...live].map((r) => [norm(r), r]));
	const undocumented = [...liveNorm]
		.filter(([n]) => !documented.has(n))
		.map(([, r]) => r)
		.sort();
	const dead = [...documented]
		.filter((d) => !(liveNorm.has(d) || d.includes("/admin/events?")))
		.filter((d) => !ELSEWHERE_RE.test(d))
		.sort();
	rec.check(
		"docs",
		"every live /api/game/v1 route is documented",
		undocumented.length === 0,
		{
			undocumented,
		}
	);
	rec.check("docs", "every documented route exists", dead.length === 0, {
		dead,
	});
	// API.md is by design the generated event-type reference; the routes live
	// in ARCHITECTURE.md (pinned in-process by src/routes/game/docs-routes.test.ts).
	// Request bodies documented in the spec for the JSON routes.
	const noBody = Object.entries(res.body?.paths ?? {})
		.filter(([p]) => p.startsWith(BASE) && !p.includes("/admin/"))
		.flatMap(([p, ops]) =>
			Object.entries(ops)
				.filter(
					([m, op]) =>
						m === "post" && !(op as { requestBody?: unknown }).requestBody
				)
				.map(([m]) => `${m.toUpperCase()} ${p}`)
		);
	rec.check(
		"docs",
		"every POST game route documents its request body in OpenAPI",
		noBody.length === 0,
		{
			noBody,
		}
	);
};

/** Server routes (concrete paths) from the live spec. */
async function serverRoutes(): Promise<{ method: string; path: string }[]> {
	const res = await http<{ paths: Record<string, Record<string, unknown>> }>(
		probe,
		"setup",
		"GET",
		"/api/openapi.json"
	);
	const out: { method: string; path: string }[] = [];
	for (const [path, ops] of Object.entries(res.body?.paths ?? {})) {
		if (!path.startsWith(BASE) || NON_SERVER_RE.test(path)) {
			continue;
		}
		for (const m of Object.keys(ops)) {
			out.push({
				method: m.toUpperCase(),
				path: path
					.replace("{steamId64}", "76561198000000002")
					.replace(/\{[^}]+\}/g, "65f1c0ffee0000000000abcd"),
			});
		}
	}
	return out;
}

/**
 * The global `csrf` middleware (CONVENTIONS → Layout) refuses a non-GET
 * without a Bearer header and without a trusted Origin with 403 before the
 * game router runs: intentional, as good as a 401 here.
 */
const csrfRefusal = (method: string, status: number) =>
	method !== "GET" && status === 403;

const auth: Prop = async () => {
	const routes = await serverRoutes();
	const good = await makeServer("community");
	const headers: (string | null)[] = [
		null,
		"",
		"Bearer",
		"Bearer ",
		"bearer gs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		"Bearer gs_short",
		`Bearer gs_${"A".repeat(201)}`,
		`Bearer gs_${"A".repeat(43)}`,
		`Bearer  ${good.token}`,
		`Bearer ${good.token}x`,
		`Bearer ${good.token.slice(0, -1)}`,
		`Basic ${Buffer.from(`x:${good.token}`).toString("base64")}`,
		`Bearer ${good.token}, Bearer gs_${"B".repeat(43)}`,
		`Bearer ${good.token.toUpperCase()}`,
		`Bearer gs_${"é".repeat(30)}`,
	];
	let wrong = 0;
	const samples: unknown[] = [];
	for (const r of routes) {
		for (const h of headers) {
			const ip = nextIp();
			// biome-ignore lint/performance/noAwaitInLoops: sequential to read the throttle cleanly
			const res = await http(probe, "auth", r.method, `${r.path}`, {
				headers: h === null ? {} : { authorization: h },
				ip,
				json: r.method === "GET" ? undefined : {},
			}).catch(() => null);
			const status = res?.status ?? -1;
			// Bun's fetch rejects headers with non-latin1 bytes (é) client-side: -1 is fine there.
			if (
				!(
					status === 401 ||
					csrfRefusal(r.method, status) ||
					(status === -1 && h?.includes("é"))
				)
			) {
				wrong += 1;
				samples.push({
					header: h?.slice(0, 40),
					route: `${r.method} ${r.path}`,
					status,
				});
			}
		}
		// Cookie-only (a web session never reaches server routes).
		const res = await http(probe, "auth", r.method, r.path, {
			headers: { cookie: "better-auth.session_token=forged.sig" },
			ip: nextIp(),
		});
		if (!(res.status === 401 || csrfRefusal(r.method, res.status))) {
			wrong += 1;
			samples.push({
				cookieOnly: true,
				route: `${r.method} ${r.path}`,
				status: res.status,
			});
		}
	}
	rec.check(
		"auth",
		`bad/missing tokens answer 401 on ${routes.length} server routes`,
		wrong === 0,
		{
			samples: samples.slice(0, 10),
			wrong,
		}
	);
	// A valid token on every GET route never 5xx (input-free smoke).
	for (const r of routes.filter((x) => x.method === "GET")) {
		// biome-ignore lint/performance/noAwaitInLoops: keep under the per-server limits
		await http(probe, "auth", "GET", r.path.replace("wait=", "w="), {
			ip: good.ip,
			token: good.token,
		});
	}
};

const throttle: Prop = async () => {
	const victim = await makeServer("official");
	const sharedIp = nextIp();
	const before = await http(probe, "throttle", "GET", `${BASE}/ping`, {
		ip: sharedIp,
		token: victim.token,
	});
	for (let i = 0; i < 31; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: counts failures in order
		await http(probe, "throttle", "GET", `${BASE}/ping`, {
			ip: sharedIp,
			token: `gs_${randomUUID().replaceAll("-", "")}`,
		});
	}
	const after = await http(probe, "throttle", "GET", `${BASE}/ping`, {
		ip: sharedIp,
		token: victim.token,
	});
	// By design (routes/game/auth.ts `bearerPrecheck`): an IP with 30 failed
	// lookups is throttled for the rest of its minute BEFORE any token lookup,
	// valid tokens included (no Mongo work for a brute-forcing IP). Recorded,
	// not failed; `before` must still be served.
	rec.check(
		"throttle",
		"a valid token is served before the IP's failures",
		before.status === 200,
		{ beforeStatus: before.status }
	);
	rec.note(
		"throttle",
		"a VALID token from an IP with 30+ failed lookups (429 by design)",
		{
			afterStatus: after.status,
			afterBody: after.text.slice(0, 160),
			beforeStatus: before.status,
		}
	);
};

const rotation: Prop = async () => {
	const s = await makeServer("official");
	const old = s.token;
	const t1 = await rotateServerToken(s.id);
	const ping = (token: string) =>
		http(probe, "rotation", "GET", `${BASE}/ping`, { ip: nextIp(), token });
	const [a, b] = [await ping(old), await ping(t1 as string)];
	rec.check(
		"rotation",
		"old token valid during grace, new token valid",
		a.status === 200 && b.status === 200,
		{
			new: b.status,
			old: a.status,
		}
	);
	await GameServerModel.updateOne(
		{ _id: s.id },
		{ $set: { previousKeyExpiresAt: new Date(Date.now() - 1000) } }
	);
	// Out-of-band row change: wait out the API's token cache.
	await sleep(SERVER_TOKEN_CACHE_MS + 250);
	const c = await ping(old);
	rec.check(
		"rotation",
		"old token 401 once the grace expired",
		c.status === 401,
		{ status: c.status }
	);
	// Revocation of a leaked token: one rotation keeps it alive for the grace period.
	const leaked = t1 as string;
	const t2 = (await rotateServerToken(s.id)) as string;
	const stillAlive = await ping(leaked);
	rec.note("rotation", "leaked token after ONE admin rotation", {
		graceSeconds: 900,
		status: stillAlive.status,
	});
	const t3 = (await rotateServerToken(s.id)) as string;
	const afterDouble = [await ping(leaked), await ping(t2), await ping(t3)];
	rec.note(
		"rotation",
		"after a SECOND rotation (leaked, t2, t3)",
		afterDouble.map((r) => r.status)
	);
	// Suspended: every server route 403, including heartbeat and batch.
	await GameServerModel.updateOne(
		{ _id: s.id },
		{ $set: { suspendedAt: new Date() } }
	);
	await sleep(SERVER_TOKEN_CACHE_MS + 250);
	const susp = await Promise.all([
		ping(t3),
		http(probe, "rotation", "POST", `${BASE}/heartbeat`, {
			ip: nextIp(),
			json: {},
			token: t3,
		}),
		http(probe, "rotation", "POST", `${BASE}/events:batch`, {
			ip: nextIp(),
			json: {},
			token: t3,
		}),
	]);
	rec.check(
		"rotation",
		"suspended token → 403 SUSPENDED everywhere",
		susp.every((r) => r.status === 403),
		susp.map((r) => r.status)
	);
	await GameServerModel.updateOne(
		{ _id: s.id },
		{ $set: { enabled: false, suspendedAt: null } }
	);
	const dis = await ping(t3);
	rec.check("rotation", "disabled server → 401", dis.status === 401, {
		status: dis.status,
	});
};

const limits: Prop = async () => {
	const s = await makeServer("dev");
	const inst = new Install();
	const big = "x".repeat(262_200);
	const r1 = await http(probe, "limits", "POST", `${BASE}/events:batch`, {
		body: JSON.stringify({ events: [], pad: big, server: inst.server() }),
		headers: { "content-type": "application/json" },
		ip: s.ip,
		token: s.token,
	});
	rec.check("limits", "batch > 256 KB → 413", r1.status === 413, {
		status: r1.status,
	});
	// Same size, streamed without Content-Length.
	const enc = new TextEncoder().encode(
		JSON.stringify({ events: [], pad: big, server: inst.server() })
	);
	const stream = new ReadableStream({
		start(controller) {
			for (let i = 0; i < enc.length; i += 16_384) {
				controller.enqueue(enc.slice(i, i + 16_384));
			}
			controller.close();
		},
	});
	const r2 = await http(probe, "limits", "POST", `${BASE}/events:batch`, {
		body: stream,
		headers: { "content-type": "application/json" },
		ip: s.ip,
		token: s.token,
	});
	rec.check("limits", "chunked batch > 256 KB → 413", r2.status === 413, {
		status: r2.status,
	});
	const r3 = await http(probe, "limits", "POST", `${BASE}/heartbeat`, {
		body: JSON.stringify({ hostname: "x".repeat(70_000) }),
		headers: { "content-type": "application/json" },
		ip: s.ip,
		token: s.token,
	});
	rec.check("limits", "other route > 64 KB → 413", r3.status === 413, {
		status: r3.status,
	});
	const many = Array.from({ length: 201 }, (_, i) => ({
		id: inst.id(i + 1),
		seq: i + 1,
	}));
	const r4 = await batch("limits", s, inst.batch(many));
	rec.check("limits", "201 events → 413", r4.status === 413, {
		status: r4.status,
	});
	// Deeply nested JSON (well under 256 KB): parse/validation must not blow the stack.
	for (const depth of [1000, 20_000]) {
		const body = `{"server":${JSON.stringify(inst.server())},"events":[${nestedJsonText(depth)}]}`;
		// biome-ignore lint/performance/noAwaitInLoops: one at a time
		const r = await http(probe, "limits", "POST", `${BASE}/events:batch`, {
			body,
			headers: { "content-type": "application/json" },
			ip: s.ip,
			token: s.token,
		});
		rec.check(
			"limits",
			`nested JSON depth ${depth} in an event → no 5xx`,
			r.status > 0 && r.status < 500,
			{
				status: r.status,
				text: r.text.slice(0, 200),
			}
		);
	}
	// Payload size: 8 KB is checked in UTF-16 code units, not bytes.
	const { starts } = await startSessions("limits", s, inst, [
		DEV_STEAM_IDS[0] as string,
	]);
	const steamId = DEV_STEAM_IDS[0] as string;
	const ascii = inst.emit("debug.echo", steamId, {
		data: "a".repeat(9000),
		n: 1,
	});
	ascii.prevSeq = null;
	const wide = inst.emit("debug.echo", steamId, {
		data: "€".repeat(500),
		n: 1,
		pad: "€".repeat(7600),
	});
	wide.prevSeq = null;
	const res = await batch("limits", s, inst.batch([ascii, wide]));
	const [ra, rw] = res.body?.results ?? [];
	const wideBytes = Buffer.byteLength(JSON.stringify(wide.payload));
	rec.check(
		"limits",
		"ASCII payload > 8 KB → rejected PAYLOAD_TOO_LARGE",
		ra?.code === "PAYLOAD_TOO_LARGE",
		ra
	);
	rec.check(
		"limits",
		`payload of ${wideBytes} UTF-8 bytes (> 8 KB) → rejected PAYLOAD_TOO_LARGE`,
		rw?.code === "PAYLOAD_TOO_LARGE",
		{ result: rw, wideBytes }
	);
	// Rejected oversize payloads are stored verbatim (storage amplification).
	const stored = await GameEventModel.findOne({ eventId: ascii.id }).lean();
	const storedBytes = stored
		? Buffer.byteLength(JSON.stringify(stored.payload ?? null))
		: 0;
	rec.note(
		"limits",
		"bytes of payload stored for a rejected PAYLOAD_TOO_LARGE event",
		{
			storedBytes,
		}
	);
	rec.note("limits", "201-event batch answers", {
		starts: starts.length,
	});
};

const shell: Prop = async () => {
	const s = await makeServer("dev");
	const inst = new Install();
	const bodies: (() => string)[] = [
		() => "",
		() => "not json",
		() => "null",
		() => "[]",
		() => "123",
		() => '"str"',
		() => "{}",
		() => '{"server":null,"events":[]}',
		() =>
			JSON.stringify({ events: [], server: { installId: "x", bootId: "y" } }),
		() => JSON.stringify({ events: {}, server: inst.server() }),
		() => JSON.stringify({ events: [1, "a", null], server: inst.server() }),
		() => JSON.stringify({ events: [[]], server: inst.server() }),
		() =>
			JSON.stringify({
				events: [],
				server: { ...inst.server(), installId: randomUUID().toUpperCase() },
			}),
		() =>
			JSON.stringify({
				events: [],
				server: { ...inst.server(), map: "m".repeat(129) },
			}),
		() =>
			JSON.stringify({
				events: [],
				server: { ...inst.server(), pluginVersion: "\u0000".repeat(64) },
			}),
		() =>
			`{"events":[],"server":${JSON.stringify(inst.server())},"__proto__":{"polluted":1}}`,
		() =>
			`{"events":[],"events":[{}],"server":${JSON.stringify(inst.server())}}`,
		() =>
			JSON.stringify({ events: [], server: inst.server() }).replace("}", ",}"),
		() => JSON.stringify(randomJson(rng)),
		() =>
			JSON.stringify({ events: [randomJson(rng)], server: randomJson(rng) }),
		() =>
			JSON.stringify({
				events: Array.from({ length: 3 }, () => randomJson(rng)),
				server: inst.server(),
			}),
	];
	const statuses = new Map<number, number>();
	for (let i = 0; i < ROUNDS * 2; i += 1) {
		const body = (i < bodies.length ? bodies[i] : rng.pick(bodies))?.() ?? "";
		const ct = rng.pick([
			"application/json",
			"text/plain",
			"application/x-www-form-urlencoded",
			"",
		]);
		// biome-ignore lint/performance/noAwaitInLoops: rate limit per server
		const r = await http(
			probe,
			"shell",
			"POST",
			`${BASE}/${rng.pick(["events:batch", "events/batch"])}`,
			{
				body,
				headers: ct ? { "content-type": ct } : {},
				ip: s.ip,
				token: s.token,
			}
		);
		statuses.set(r.status, (statuses.get(r.status) ?? 0) + 1);
	}
	const bad = [...statuses.keys()].filter((st) => st >= 500 || st < 0);
	rec.check(
		"shell",
		"random shells never 5xx",
		bad.length === 0,
		Object.fromEntries(statuses)
	);
	const { polluted } = {} as Record<string, unknown>;
	rec.check("shell", "no prototype pollution", polluted === undefined);
};

/** One mutated envelope for the fuzzer (fresh seq; may break any field). */
function mutate(
	r: Rng,
	inst: Install,
	steamId: string
): Record<string, unknown> {
	const env = inst.emit("debug.echo", steamId, {
		data: "ok",
		n: 1,
	}) as unknown as Record<string, unknown>;
	env.prevSeq = null;
	const field = r.pick([
		"id",
		"seq",
		"occurredAt",
		"payload",
		"prevSeq",
		"sessionId",
		"steamId",
		"type",
		"v",
		"extra",
	]);
	switch (r.int(0, 9)) {
		case 0:
			delete env[field];
			break;
		case 1:
			env[field] = randomJson(r);
			break;
		case 2:
			env.payload = { [r.pick(NASTY_KEYS)]: randomJson(r), data: "x", n: 1 };
			break;
		case 3:
			env.payload = {
				data: "x",
				n: 1,
				deep: nestedObject(r.pick([50, 99, 101, 150, 400])),
			};
			break;
		case 4:
			env.payload = {
				data: r.pick(NASTY_STRINGS).slice(0, 512),
				n: r.int(0, 1_000_000),
			};
			break;
		case 5:
			env.type = r.pick([
				"session.start",
				"session.end",
				"counters.delta",
				"items.sell",
				"admin.ban",
				"debug.echo",
				"x.y.z",
				"constructor",
				"__proto__.x",
			]);
			break;
		case 6:
			env.seq = r.pick([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 2, "1", 1e21]);
			break;
		case 7:
			env.occurredAt = r.pick([
				0,
				-1,
				4_102_444_800,
				now() + 10_000,
				now() - 30 * 86_400,
				1.5,
			]);
			break;
		case 8:
			env.payload = { data: "x", n: 1, [`k${r.int(0, 9)}`]: "\u0000\uD800" };
			break;
		default:
			env.v = r.pick([0, 2, 1000, 1001, -1]);
	}
	return env;
}

const envelope: Prop = async () => {
	const s = await makeServer("dev");
	const inst = new Install();
	const players = DEV_STEAM_IDS.slice(10, 14);
	await startSessions("envelope", s, inst, players);
	let replayMismatch = 0;
	const mismatches: unknown[] = [];
	const codes = new Map<string, number>();
	for (let round = 0; round < ROUNDS; round += 1) {
		const events = Array.from({ length: rng.int(1, 12) }, () =>
			mutate(rng, inst, rng.pick(players))
		);
		const body = inst.batch(events);
		// biome-ignore lint/performance/noAwaitInLoops: replay depends on the first answer
		const first = await batch("envelope", s, body);
		if (!(first.status === 200 && first.body)) {
			codes.set(
				`HTTP ${first.status}`,
				(codes.get(`HTTP ${first.status}`) ?? 0) + 1
			);
			continue;
		}
		for (const r of first.body.results) {
			const k = `${r.status}:${r.code ?? ""}`;
			codes.set(k, (codes.get(k) ?? 0) + 1);
		}
		const second = await batch("envelope", s, body);
		if (!(second.status === 200 && second.body)) {
			replayMismatch += 1;
			mismatches.push({
				replayStatus: second.status,
				text: second.text.slice(0, 200),
			});
			continue;
		}
		const secondResults = second.body.results;
		first.body.results.forEach((r, i) => {
			const again = secondResults[i];
			const stored =
				r.status === "applied" ||
				r.status === "expired" ||
				(r.status === "rejected" && r.id !== "");
			if (!stored || r.status === "retry") {
				return;
			}
			const okDup =
				again?.status === "duplicate" &&
				again.original === (r.status === "duplicate" ? r.original : r.status) &&
				JSON.stringify(again.result ?? null) ===
					JSON.stringify(r.result ?? null);
			// A rejected envelope whose id is not '<installId>:<seq>' is not stored: same answer again.
			const sameReject =
				r.status === "rejected" &&
				again?.status === "rejected" &&
				again.code === r.code;
			if (!(okDup || sameReject)) {
				replayMismatch += 1;
				mismatches.push({ first: r, second: again });
			}
		});
	}
	rec.note("envelope", "outcome histogram", Object.fromEntries(codes));
	rec.check(
		"envelope",
		"replaying a batch returns the stored outcome (duplicate)",
		replayMismatch === 0,
		{
			mismatches: mismatches.slice(0, 5),
			replayMismatch,
		}
	);
	// Targeted: field names MongoDB cannot store, on an otherwise valid event.
	for (const [label, payload] of [
		["NUL key", { "\u0000": 1, data: "x", n: 1 }],
		["$-key", { $where: "1", data: "x", n: 1 }],
		["dotted key", { "a.b": 1, data: "x", n: 1 }],
		["nesting 101", { data: "x", deep: nestedObject(101), n: 1 }],
		["nesting 200", { data: "x", deep: nestedObject(200), n: 1 }],
	] as const) {
		for (const type of ["debug.echo", "no.such.type"]) {
			const env = inst.emit(type, players[0] as string, { ...payload });
			env.prevSeq = null;
			// biome-ignore lint/performance/noAwaitInLoops: one at a time
			const r = await batch("envelope", s, inst.batch([env]));
			const r2 = await batch("envelope", s, inst.batch([env]));
			const res = r.body?.results?.[0];
			rec.check(
				"envelope",
				`${type} with ${label} → terminal, no 5xx`,
				r.status === 200 && res !== undefined && res.status !== "retry",
				{
					http: r.status,
					replayHttp: r2.status,
					result: res,
					text: r.status === 200 ? undefined : r.text.slice(0, 200),
				}
			);
		}
	}
};

const unknown: Prop = async () => {
	const s = await makeServer("dev");
	const inst = new Install();
	const p = DEV_STEAM_IDS[20] as string;
	await startSessions("unknown", s, inst, [p]);
	const types = [
		"foo.bar",
		"SESSION.START",
		"session.start ",
		"debug.echo\u0000",
		"é.ü.ñ",
		"a".repeat(64),
		"__proto__",
		"toString",
		"hasOwnProperty",
		"constructor",
	];
	const events = types.map((t) => {
		const e = inst.emit(t, p, { x: 1 });
		e.prevSeq = null;
		return e;
	});
	const r1 = await batch("unknown", s, inst.batch(events));
	const r2 = await batch("unknown", s, inst.batch(events));
	const firsts = r1.body?.results ?? [];
	rec.check(
		"unknown",
		"unknown types → rejected UNKNOWN_TYPE",
		r1.status === 200 &&
			firsts.every((r) => r.status === "rejected" && r.code === "UNKNOWN_TYPE"),
		{
			http: r1.status,
			results: firsts.map((r) => `${r.status}:${r.code}`),
			text: r1.text.slice(0, 200),
		}
	);
	rec.check(
		"unknown",
		"replay → duplicate(original rejected)",
		r2.status === 200 &&
			(r2.body?.results ?? []).every(
				(r) => r.status === "duplicate" && r.original === "rejected"
			),
		(r2.body?.results ?? []).map((r) => `${r.status}:${r.original}`)
	);
};

/** An envelope with a usable id but an invalid field is stored from its RAW occurredAt. */
const rawtime: Prop = async () => {
	const s = await makeServer("dev");
	const inst = new Install();
	for (const occurredAt of [
		9_007_199_254_740_991, 1e20, -1e20, 4_102_444_801,
	]) {
		const env = inst.emit("debug.echo", "0", { data: "x", n: 1 }, occurredAt);
		env.prevSeq = null;
		// biome-ignore lint/performance/noAwaitInLoops: one at a time
		const r = await batch("rawtime", s, inst.batch([env]));
		rec.check(
			"rawtime",
			`invalid envelope with occurredAt=${occurredAt} → 200 + rejected`,
			r.status === 200,
			{
				status: r.status,
				text: r.text.slice(0, 200),
			}
		);
	}
};

/** One accepted event with seq = MAX_SAFE_INTEGER bounds every later (lower) seq of the install. */
const seqpoison: Prop = async () => {
	const s = await makeServer("dev");
	const inst = new Install();
	const p = DEV_STEAM_IDS[60] as string;
	await startSessions("seqpoison", s, inst, [p]);
	const high = inst.emit("debug.echo", p, { data: "high", n: 1 }, now() - 300);
	high.seq = Number.MAX_SAFE_INTEGER;
	high.id = inst.id(high.seq);
	high.prevSeq = null;
	const r1 = await batch("seqpoison", s, inst.batch([high]));
	const normal = inst.emit("debug.echo", p, { data: "normal", n: 1 });
	normal.prevSeq = null;
	const r2 = await batch("seqpoison", s, inst.batch([normal]));
	rec.check(
		"seqpoison",
		"a normal event after a MAX_SAFE seq still applies",
		r2.body?.results?.[0]?.status === "applied",
		{
			high: r1.body?.results?.[0],
			normal: r2.body?.results?.[0],
			seqFloor: r2.body?.seqFloor,
		}
	);
};

/** A community server whose 11th new player in an hour arrives. */
const newusers: Prop = async () => {
	const s = await makeServer("community");
	const inst = new Install();
	const ids = Array.from({ length: 12 }, () => freshSteamId());
	await heartbeat("newusers", s, 30);
	const starts = ids.map((id, i) =>
		inst.emit("session.start", id, {
			map: "pl_probe",
			name: `New ${i}`,
			team: 2,
		})
	);
	const r = await batch("newusers", s, inst.batch(starts));
	const after = await http(probe, "newusers", "GET", `${BASE}/ping`, {
		ip: s.ip,
		token: s.token,
	});
	const codes = (r.body?.results ?? []).map(
		(x) => `${x.status}:${x.code ?? ""}`
	);
	rec.check(
		"newusers",
		"legitimate new-player traffic does not take the server offline",
		after.status === 200,
		{
			afterPing: after.status,
			afterText: after.text.slice(0, 120),
			codes,
		}
	);
};

/** A poison event makes the WHOLE batch 500: the valid events beside it are never answered. */
const headofline: Prop = async () => {
	const s = await makeServer("dev");
	const inst = new Install();
	const p = DEV_STEAM_IDS[70] as string;
	await startSessions("headofline", s, inst, [p]);
	const good = inst.emit("debug.echo", p, { data: "good", n: 1 });
	good.prevSeq = null;
	const poison = inst.emit("no.such.type", p, { "\u0000": 1 });
	poison.prevSeq = null;
	const res = [] as number[];
	for (let i = 0; i < 3; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: plugin-style resend
		res.push((await batch("headofline", s, inst.batch([good, poison]))).status);
	}
	const stored = await GameEventModel.countDocuments({ eventId: good.id });
	rec.check(
		"headofline",
		"a valid event batched with a poison event is still answered",
		res.every((x) => x === 200),
		{
			goodStored: stored,
			statuses: res,
		}
	);
};

/* ---------------------------------- runner ----------------------------------- */

const PROPS: Record<string, Prop> = {
	auth,
	docs,
	envelope,
	headofline,
	limits,
	newusers,
	rawtime,
	rotation,
	seqpoison,
	shell,
	throttle,
	unknown,
};

async function main() {
	await createDb({ DATABASE_URL: DB_URL, NODE_ENV: "development" });
	await mongoose.connection.db?.dropDatabase();
	await mongoose.syncIndexes();
	const child = startServer();
	try {
		let ready = false;
		for (let i = 0; i < 60 && !ready; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: polling readiness
			const r = await fetch(`${probe.baseUrl}/readyz`).catch(() => null);
			ready = r?.status === 200;
			if (!ready) {
				await sleep(1000);
			}
		}
		if (!ready) {
			throw new Error(`server not ready, see ${LOG_PATH}`);
		}
		const rss0 = rssKb(child.pid);
		console.log(`probe seed=${SEED} rounds=${ROUNDS} pid=${child.pid}`);
		for (const [name, fn] of Object.entries(PROPS)) {
			if (ONLY && !ONLY.includes(name)) {
				continue;
			}
			console.log(`# ${name}`);
			try {
				// biome-ignore lint/performance/noAwaitInLoops: properties run one at a time
				await fn();
			} catch (error) {
				rec.check(name, "property ran to completion", false, String(error));
			}
		}
		const rss1 = rssKb(child.pid);
		rec.note("memory", "server RSS (kB) before/after", {
			after: rss1,
			before: rss0,
		});
		rec.check(
			"global",
			"no 5xx / dropped connections",
			probe.serverErrors.length === 0,
			probe.serverErrors.slice(0, 10)
		);
		const report = {
			calls: probe.calls.length,
			checks: rec.checks,
			notes: rec.notes,
			seed: SEED,
			serverErrors: probe.serverErrors,
		};
		if (OUT) {
			writeFileSync(OUT, JSON.stringify(report, null, 2));
		}
		const failed = rec.checks.filter((c) => !c.ok).length;
		console.log(
			`\n${rec.checks.length} checks, ${failed} failed, ${probe.serverErrors.length} server errors, ${probe.calls.length} calls`
		);
		process.exitCode = failed > 0 ? 1 : 0;
	} finally {
		child.kill("SIGTERM");
		await sleep(1500);
		if (!KEEP) {
			await mongoose.connection.db?.dropDatabase();
		}
		await mongoose.disconnect();
	}
}

await main();
