// Runtime checks for the transitive dependencies the root `overrides` swap
// (README "Dependency audit"): steam-user → steam-appticket 2 (protobufjs 7),
// steamcommunity → @cypress/request 4 (tough-cookie 5, form-data 4) and
// cheerio 1, steam-user's CDN unzip on adm-zip 0.6. Each test pins the
// resolved version and exercises the calls the bot's libraries make.
//
// Also the canary for the Bun AES bug that makes the bot use WebSocket CMs
// only (src/steam-options.ts).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import SteamUser from "steam-user";

import { checkDeps } from "../src/deps-check";
import {
	LOGIN_STEAM_USER_OPTIONS,
	STEAM_USER_OPTIONS,
} from "../src/steam-options";

const local = createRequire(import.meta.url);
const steamCommunityEntry = local.resolve("steamcommunity");
const steamUserEntry = local.resolve("steam-user");
const fromSteamCommunity = createRequire(steamCommunityEntry);
const fromSteamUser = createRequire(steamUserEntry);
const fromRequest = createRequire(fromSteamCommunity.resolve("request"));
const appticketEntry = fromSteamUser.resolve("steam-appticket");
const fromAppticket = createRequire(appticketEntry);

const major = (version: string) => Number(version.split(".")[0]);
const ADM_ZIP_FIXED = /^0\.(?:6\.[1-9]|[7-9])/u;

/** The first require of request / steam-user is cold and slow under a parallel `turbo run test`. */
const COLD_REQUIRE_TIMEOUT_MS = 30_000;

describe("overridden runtime dependencies resolve to the fixed versions", () => {
	test(
		"src/deps-check.ts (run inside the Docker image in CI) passes",
		() => {
			expect(checkDeps().problems).toEqual([]);
		},
		COLD_REQUIRE_TIMEOUT_MS
	);

	test(
		"steam-user → steam-appticket 2.x on protobufjs ≥7",
		() => {
			expect(major(fromSteamUser("steam-appticket/package.json").version)).toBe(
				2
			);
			expect(
				major(fromAppticket("protobufjs/package.json").version)
			).toBeGreaterThanOrEqual(7);
		},
		COLD_REQUIRE_TIMEOUT_MS
	);

	test(
		"steamcommunity → @cypress/request ≥4 (tough-cookie ≥5, form-data ≥4) and cheerio ≥1",
		() => {
			const request = fromSteamCommunity("request/package.json") as {
				name: string;
				version: string;
			};
			expect(request.name).toBe("@cypress/request");
			expect(major(request.version)).toBeGreaterThanOrEqual(4);
			expect(
				major(fromRequest("tough-cookie/package.json").version)
			).toBeGreaterThanOrEqual(5);
			expect(
				major(fromRequest("form-data/package.json").version)
			).toBeGreaterThanOrEqual(4);
			expect(
				major(fromSteamCommunity("cheerio/package.json").version)
			).toBeGreaterThanOrEqual(1);
		},
		COLD_REQUIRE_TIMEOUT_MS
	);

	test(
		"steam-user's CDN unzip (adm-zip ≥0.6.1) reads the first entry",
		() => {
			const AdmZip = fromSteamUser("adm-zip");
			expect(fromSteamUser("adm-zip/package.json").version).toMatch(
				ADM_ZIP_FIXED
			);
			const zip = new AdmZip();
			zip.addFile("manifest", Buffer.from("steam"));
			const unzip = new AdmZip(zip.toBuffer());
			expect(unzip.readFile(unzip.getEntries()[0]).toString()).toBe("steam");
		},
		COLD_REQUIRE_TIMEOUT_MS
	);
});

// --- steam-appticket golden vectors -------------------------------------

const STEAM_ID = "76561198000000001";
const APP_ID = 440;
const GENERATED = 1_700_000_000;
const EXPIRES = 4_000_000_000; // far future

/** An unsigned ownership ticket (steam3_appticket.hsl layout). */
function ownershipTicket(): Buffer {
	const body: Buffer[] = [];
	const u32 = (n: number) => {
		const b = Buffer.alloc(4);
		b.writeUInt32LE(n);
		body.push(b);
	};
	const u16 = (n: number) => {
		const b = Buffer.alloc(2);
		b.writeUInt16LE(n);
		body.push(b);
	};
	u32(4); // version
	const sid = Buffer.alloc(8);
	sid.writeBigUInt64LE(BigInt(STEAM_ID));
	body.push(sid);
	u32(APP_ID);
	u32(0x01_02_03_04); // external IP 1.2.3.4
	u32(0x0a_00_00_01); // internal IP 10.0.0.1
	u32(0); // flags
	u32(GENERATED);
	u32(EXPIRES);
	u16(2);
	u32(11);
	u32(22);
	u16(1); // one DLC
	u32(1001);
	u16(1);
	u32(33);
	u16(0); // reserved
	const rest = Buffer.concat(body);
	const length = Buffer.alloc(4);
	length.writeUInt32LE(rest.length + 4);
	return Buffer.concat([length, rest]);
}

/** A full GC app ticket: GC token + session header + the ownership ticket. */
function fullAppTicket(): Buffer {
	const ownership = ownershipTicket();
	const head = Buffer.alloc(4 + 8 + 8 + 4 + 4 + 8 + 4 + 4 + 4 + 4 + 4);
	let o = 0;
	o = head.writeUInt32LE(20, o);
	o = head.writeBigUInt64LE(123_456_789n, o); // GC token
	o = head.writeBigUInt64LE(BigInt(STEAM_ID), o);
	o = head.writeUInt32LE(GENERATED, o);
	o = head.writeUInt32LE(24, o); // session header length
	o += 8; // unknown 1 + 2
	o = head.writeUInt32LE(0x05_06_07_08, o); // session external IP
	o += 4; // filler
	o = head.writeUInt32LE(5000, o); // connection time
	o = head.writeUInt32LE(3, o); // connection count
	head.writeUInt32LE(ownership.length, o);
	return Buffer.concat([head, ownership]);
}

describe("steam-appticket parses golden tickets", () => {
	const { parseAppTicket } = fromSteamUser("steam-appticket") as {
		parseAppTicket: (
			ticket: Buffer,
			allowInvalidSignature?: boolean
		) => Record<string, unknown> | null;
	};

	test("ownership ticket: fields, and refused without a signature in strict mode", () => {
		expect(parseAppTicket(ownershipTicket())).toBeNull();
		const t = parseAppTicket(ownershipTicket(), true);
		expect(t).not.toBeNull();
		expect(String(t?.steamID)).toBe(STEAM_ID);
		expect(t?.appID).toBe(APP_ID);
		expect(t?.version).toBe(4);
		expect(t?.ownershipTicketExternalIP).toBe("1.2.3.4");
		expect(t?.ownershipTicketInternalIP).toBe("10.0.0.1");
		expect(t?.licenses).toEqual([11, 22]);
		expect(t?.dlc).toEqual([{ appID: 1001, licenses: [33] }]);
		expect(t?.hasValidSignature).toBe(false);
		expect(t?.isExpired).toBe(false);
	});

	test("a bad 128-byte signature is detected", () => {
		const signed = Buffer.concat([ownershipTicket(), Buffer.alloc(128, 7)]);
		expect(parseAppTicket(signed)).toBeNull();
		const t = parseAppTicket(signed, true);
		expect(t?.hasValidSignature).toBe(false);
		expect((t?.signature as Buffer | undefined)?.length).toBe(128);
	});

	test("full GC app ticket: token, session header and the static SteamUser.parseAppTicket", () => {
		const t = parseAppTicket(fullAppTicket(), true);
		expect(t?.gcToken).toBe("123456789");
		expect(t?.sessionExternalIP).toBe("5.6.7.8");
		expect(t?.clientConnectionTime).toBe(5000);
		expect(t?.clientConnectionCount).toBe(3);
		expect(String(t?.steamID)).toBe(STEAM_ID);
		expect((t?.authTicket as Buffer | undefined)?.length).toBe(52);
		const viaSteamUser = (
			SteamUser as unknown as {
				parseAppTicket: (
					b: Buffer,
					allow?: boolean
				) => { appID: number } | null;
			}
		).parseAppTicket(fullAppTicket(), true);
		expect(viaSteamUser?.appID).toBe(APP_ID);
	});

	test("garbage never throws", () => {
		for (let i = 0; i < 500; i += 1) {
			const junk = randomBytes(i % 200);
			expect(() => parseAppTicket(junk, true)).not.toThrow();
		}
	});

	// Encrypted tickets go through steam-crypto's AES, which is broken on Bun
	// (see the canary below), so this vector runs under Node.
	const node = spawnSync("node", ["--version"], { encoding: "utf8" });
	test.skipIf(node.status !== 0)(
		"encrypted ticket (v2) round-trips under Node",
		() => {
			const script = `
const { createRequire } = require("node:module");
const fromAppticket = createRequire(${JSON.stringify(appticketEntry)});
const { parseEncryptedAppTicket } = fromAppticket(".");
const protos = fromAppticket("./protobuf-generated/load").default;
const steamCrypto = fromAppticket("@doctormckay/steam-crypto");
const { crc32 } = fromAppticket("@doctormckay/stdlib/hashing");
const ownership = Buffer.from(process.argv[1], "hex");
const userData = Buffer.from("hype-user-data");
const tail = Buffer.alloc(20);
tail.writeBigUInt64LE(1n, 0); tail.writeBigUInt64LE(2n, 8); tail.writeUInt32LE(3, 16);
const plain = Buffer.concat([userData, ownership, tail]);
const key = Buffer.alloc(32, 9);
const encrypted = steamCrypto.symmetricEncrypt(plain, key);
const encode = (crc) => Buffer.from(protos.EncryptedAppTicket.encode({
  ticket_version_no: 2, crc_encryptedticket: crc,
  cb_encrypteduserdata: userData.length, cb_encrypted_appownershipticket: ownership.length,
  encrypted_ticket: encrypted,
}).finish());
const t = parseEncryptedAppTicket(encode(crc32(plain)), key);
// A tampered checksum is refused (a wrong key would also fail, but steam-crypto
// then throws asynchronously from the decipher stream, even on Node).
const wrong = parseEncryptedAppTicket(encode((crc32(plain) + 1) >>> 0), key);
console.log(JSON.stringify({ appID: t && t.appID, steamID: t && String(t.steamID),
  userData: t && t.userData.toString(), licenses: t && t.licenses, wrong }));
`;
			const run = spawnSync(
				"node",
				["-e", script, ownershipTicket().toString("hex")],
				{ cwd: dirname(appticketEntry), encoding: "utf8" }
			);
			expect(run.stderr).toBe("");
			expect(JSON.parse(run.stdout)).toEqual({
				appID: APP_ID,
				licenses: [11, 22],
				steamID: STEAM_ID,
				userData: "hype-user-data",
				wrong: null,
			});
		},
		COLD_REQUIRE_TIMEOUT_MS
	);
});

// --- steamcommunity over @cypress/request, against a local server ------

describe("steamcommunity HTTP on @cypress/request", () => {
	let server: Server;
	let base = "";
	beforeAll(async () => {
		server = createServer((req, res) => {
			const chunks: Buffer[] = [];
			req.on("data", (c: Buffer) => chunks.push(c));
			req.on("end", () => {
				const url = req.url ?? "/";
				if (url === "/redirect-login") {
					res.writeHead(302, { location: "/login/home" });
					res.end();
					return;
				}
				if (url === "/boom") {
					res.writeHead(500);
					res.end("nope");
					return;
				}
				res.writeHead(200, { "content-type": "application/json" });
				res.end(
					JSON.stringify({
						body: Buffer.concat(chunks).toString(),
						contentType: req.headers["content-type"] ?? null,
						method: req.method,
						origin: req.headers.origin ?? null,
					})
				);
			});
		});
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve)
		);
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});
	afterAll(() => {
		server.close();
	});

	const SteamCommunity = fromSteamCommunity(".") as new () => {
		_jar: { getCookieString: (url: string) => string };
		getSessionID: () => string;
		httpRequestGet: (
			o: Record<string, unknown>,
			cb: (err: Error | null, res: unknown, body: unknown) => void
		) => void;
		httpRequestPost: SteamCommunityInstance["httpRequestGet"];
		setCookies: (cookies: string[]) => void;
		steamID: { getSteamID64: () => string } | null;
	};
	type SteamCommunityInstance = InstanceType<typeof SteamCommunity>;
	const call = (
		community: SteamCommunityInstance,
		method: "httpRequestGet" | "httpRequestPost",
		options: Record<string, unknown>
	) =>
		new Promise<{ body: unknown; err: Error | null }>((resolve) => {
			community[method](options, (err, _res, body) => resolve({ body, err }));
		});

	test(
		"setCookies keeps the Steam session (steamID, sessionid, secure cookie scoping)",
		() => {
			const community = new SteamCommunity();
			community.setCookies([
				`steamLoginSecure=${STEAM_ID}%7C%7Ctoken`,
				"sessionid=abc123",
			]);
			expect(community.steamID?.getSteamID64()).toBe(STEAM_ID);
			expect(community.getSessionID()).toBe("abc123");
			const secure = community._jar.getCookieString(
				"https://steamcommunity.com/tradeoffer/1"
			);
			expect(secure).toContain("steamLoginSecure=");
			expect(secure).toContain("sessionid=abc123");
			expect(
				community._jar.getCookieString("http://steamcommunity.com/")
			).not.toContain("steamLoginSecure=");
		},
		COLD_REQUIRE_TIMEOUT_MS
	);

	test("form POST (with Origin), JSON GET, login redirect and HTTP errors", async () => {
		const community = new SteamCommunity();
		const form = await call(community, "httpRequestPost", {
			form: { partner: "1", sessionid: "abc" },
			json: true,
			uri: `${base}/form`,
		});
		expect(form.err).toBeNull();
		expect(form.body).toMatchObject({
			body: "partner=1&sessionid=abc",
			contentType: "application/x-www-form-urlencoded",
			method: "POST",
			origin: base,
		});

		const multipart = await call(community, "httpRequestPost", {
			formData: { sessionid: "abc" },
			json: true,
			uri: `${base}/multipart`,
		});
		expect(multipart.err).toBeNull();
		const echoed = multipart.body as { body: string; contentType: string };
		expect(echoed.contentType).toStartWith("multipart/form-data; boundary=");
		expect(echoed.body).toContain('name="sessionid"');

		const get = await call(community, "httpRequestGet", {
			gzip: true,
			json: true,
			uri: `${base}/json`,
		});
		expect(get.err).toBeNull();
		expect(get.body).toMatchObject({ method: "GET", origin: null });

		const login = await call(community, "httpRequestGet", {
			followRedirect: false,
			uri: `${base}/redirect-login`,
		});
		expect(login.err?.message).toBe("Not Logged In");

		const boom = await call(community, "httpRequestGet", {
			uri: `${base}/boom`,
		});
		expect(boom.err?.message).toBe("HTTP error 500");
	});
});

// --- Steam CM protocol + the Bun AES canary ------------------------------

describe("steam-user connection protocol", () => {
	test("both SteamUser configurations use WebSocket CMs (never TCP)", () => {
		const { WebSocket } = SteamUser.EConnectionProtocol;
		expect(STEAM_USER_OPTIONS.protocol).toBe(WebSocket);
		expect(LOGIN_STEAM_USER_OPTIONS.protocol).toBe(WebSocket);
	});

	const steamCrypto = fromSteamUser("@doctormckay/steam-crypto") as {
		symmetricDecrypt: (
			data: Buffer,
			key: Buffer,
			checkHmac?: boolean
		) => Buffer;
		symmetricEncryptWithHmacIv: (data: Buffer, key: Buffer) => Buffer;
	};
	const roundTrip = () => {
		const key = randomBytes(32);
		const plain = randomBytes(64);
		const encrypted = steamCrypto.symmetricEncryptWithHmacIv(plain, key);
		// IV block + 64 bytes padded to 80 = 96
		expect(encrypted.length).toBe(96);
		expect(steamCrypto.symmetricDecrypt(encrypted, key, true)).toEqual(plain);
	};
	const isBun = Boolean(process.versions.bun);
	// Canary: on Bun (1.4.2) steam-crypto's synchronous `cipher.end(); read()`
	// drops the last AES block, so the TCP channel cannot work. When this test
	// starts passing, Bun has fixed it: the `test.failing` marker then fails
	// CI, which is the cue to drop it (TCP may be considered again).
	(isBun ? test.failing : test)(
		"steam-crypto TCP channel cipher round-trips (known broken on Bun)",
		roundTrip
	);
});
