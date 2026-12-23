// Web push on the wire (#1532), without a database: the message encryption of
// RFC 8291, the VAPID header of RFC 8292 and the answers of push services.
import { describe, expect, test } from "bun:test";
import {
	createDecipheriv,
	createECDH,
	createPublicKey,
	hkdfSync,
	randomBytes,
	verify,
} from "node:crypto";
import {
	isWebPushEndpoint,
	registerWebPushSchema,
	type WebPushMessage,
} from "@hype/contracts/push";

import { deviceTextFor } from "./content";
import {
	encryptWebPush,
	sendWebPush,
	vapidAuthorization,
	vapidKeys,
	WEB_PUSH_MAX_BYTES,
} from "./web-push";

const VAPID_HEADER = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/u;
const WEB_ADDRESS = /^https?:\/\//u;

const bytes = (value: string) => Buffer.from(value, "base64url");

/** A P-256 pair made for this run. */
function pair() {
	const curve = createECDH("prime256v1");
	curve.generateKeys();
	return {
		curve,
		// Left-padded: a short private value would lose its zero bytes.
		own: Buffer.concat([
			Buffer.alloc(32 - curve.getPrivateKey().length),
			curve.getPrivateKey(),
		]).toString("base64url"),
		shared: curve.getPublicKey("base64url"),
	};
}

const server = pair();
const keys = {
	privateKey: server.own,
	publicKey: server.shared,
	subject: "https://titan.example",
};

/** A browser that can read what it receives. */
function makeBrowser(endpoint = "https://fcm.googleapis.com/fcm/send/abc") {
	const { curve, shared } = pair();
	const nonceKey = randomBytes(16);
	const derive = (from: Buffer, salt: Buffer, info: Buffer, length: number) =>
		Buffer.from(hkdfSync("sha256", from, salt, info, length));
	return {
		read(body: Buffer): string {
			const salt = body.subarray(0, 16);
			const sender = body.subarray(21, 86);
			const sealed = body.subarray(86);
			const ikm = derive(
				curve.computeSecret(sender),
				nonceKey,
				Buffer.concat([
					Buffer.from("WebPush: info\0"),
					curve.getPublicKey(),
					sender,
				]),
				32
			);
			const decipher = createDecipheriv(
				"aes-128-gcm",
				derive(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
				derive(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12)
			);
			decipher.setAuthTag(sealed.subarray(-16));
			const plain = Buffer.concat([
				decipher.update(sealed.subarray(0, -16)),
				decipher.final(),
			]);
			// The last record ends with one 0x02.
			expect(plain.at(-1)).toBe(2);
			return plain.subarray(0, -1).toString();
		},
		target: { auth: nonceKey.toString("base64url"), endpoint, p256dh: shared },
	};
}

const MESSAGE: WebPushMessage = {
	group: "trading",
	groupLabel: "Trading",
	ids: ["65f000000000000000000001"],
	kind: "show",
	single: {
		body: "You received a trade offer.",
		title: "Trade offer",
		url: "/trading",
	},
};

const answering =
	(status: number, calls: [string, RequestInit][] = []) =>
	(url: string, init: RequestInit) => {
		calls.push([url, init]);
		return Promise.resolve({ status });
	};

describe("message encryption", () => {
	test("matches the example of RFC 8291, section 5", () => {
		// In the RFC's order: receiver's shared value and point, sender, salt.
		const [shared = "", point = "", sender = "", salt = ""] = [
			"BTBZMqHH6r4Tts7J_aSIgg",
			"BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
			"yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
			"DGv6ra1nlYgDCS1FRnbzlw",
		];
		const body = encryptWebPush(
			Buffer.from("When I grow up, I want to be a watermelon"),
			{ auth: shared, p256dh: point },
			{ privateKey: bytes(sender), salt: bytes(salt) }
		);
		expect(body.toString("base64url")).toBe(
			[
				"DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml",
				"mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT",
				"pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
			].join("")
		);
	});

	test("only the browser reads it, and no two messages look alike", () => {
		const browser = makeBrowser();
		const once = encryptWebPush(Buffer.from("héllo"), browser.target);
		const twice = encryptWebPush(Buffer.from("héllo"), browser.target);
		expect(browser.read(once)).toBe("héllo");
		expect(browser.read(twice)).toBe("héllo");
		expect(once.equals(twice)).toBe(false);
		expect(() => makeBrowser().read(once)).toThrow();
	});

	test("refuses malformed browser keys", () => {
		expect(() =>
			encryptWebPush(Buffer.from("x"), { auth: "AA", p256dh: "BB" })
		).toThrow("Malformed web push keys");
	});
});

describe("VAPID", () => {
	test("signs who we are for one push service, for at most a day", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		const header = await vapidAuthorization(
			"https://fcm.googleapis.com",
			keys,
			now
		);
		const [, head = "", claims = "", signature = "", key] =
			VAPID_HEADER.exec(header) ?? [];
		expect(key).toBe(keys.publicKey);
		expect(JSON.parse(bytes(head).toString())).toEqual({
			alg: "ES256",
			typ: "JWT",
		});
		const body = JSON.parse(bytes(claims).toString()) as {
			aud: string;
			exp: number;
			sub: string;
		};
		expect(body.aud).toBe("https://fcm.googleapis.com");
		expect(body.sub).toBe(keys.subject);
		expect(body.exp).toBeGreaterThan(now.getTime() / 1000);
		expect(body.exp).toBeLessThanOrEqual(now.getTime() / 1000 + 24 * 3600);
		const point = bytes(keys.publicKey);
		const publicKey = createPublicKey({
			format: "jwk",
			key: {
				crv: "P-256",
				kty: "EC",
				x: point.subarray(1, 33).toString("base64url"),
				y: point.subarray(33).toString("base64url"),
			},
		});
		expect(
			verify(
				"sha256",
				Buffer.from(`${head}.${claims}`),
				{ dsaEncoding: "ieee-p1363", key: publicKey },
				bytes(signature)
			)
		).toBe(true);
	});

	test("missing or malformed keys turn web push off", () => {
		expect(vapidKeys({})).toBeNull();
		expect(vapidKeys({ VAPID_PUBLIC_KEY: keys.publicKey })).toBeNull();
		expect(
			vapidKeys({ VAPID_PRIVATE_KEY: "short", VAPID_PUBLIC_KEY: "short" })
		).toBeNull();
		const read = vapidKeys({
			VAPID_PRIVATE_KEY: ` ${keys.privateKey}\n`,
			VAPID_PUBLIC_KEY: keys.publicKey,
		});
		expect(read?.privateKey).toBe(keys.privateKey);
		// Without VAPID_SUBJECT the site's own address is the contact.
		expect(read?.subject).toMatch(WEB_ADDRESS);
	});
});

describe("sending", () => {
	test("posts the sealed message to the browser's push service", async () => {
		const browser = makeBrowser();
		const calls: [string, RequestInit][] = [];
		expect(
			await sendWebPush(browser.target, MESSAGE, keys, answering(201, calls))
		).toBe("sent");
		const [[url, init] = ["", {}]] = calls;
		expect(url).toBe(browser.target.endpoint);
		const headers = init.headers as Record<string, string>;
		expect(headers["Content-Encoding"]).toBe("aes128gcm");
		expect(headers.Authorization).toStartWith("vapid t=");
		expect(Number(headers.TTL)).toBeGreaterThan(0);
		const text = browser.read(Buffer.from(init.body as Uint8Array));
		expect(JSON.parse(text)).toEqual(MESSAGE);
	});

	test("404 and 410 end the subscription, other refusals do not", async () => {
		const { target } = makeBrowser();
		const send = (status: number) =>
			sendWebPush(target, MESSAGE, keys, answering(status));
		expect(await send(404)).toBe("gone");
		expect(await send(410)).toBe("gone");
		expect(await send(429)).toBe("failed");
		expect(await send(500)).toBe("failed");
		expect(
			await sendWebPush(target, MESSAGE, keys, () =>
				Promise.reject(new Error("offline"))
			)
		).toBe("failed");
	});

	test("never calls an address that is not a push service", async () => {
		const calls: [string, RequestInit][] = [];
		const { target } = makeBrowser("https://127.0.0.1/x");
		expect(
			await sendWebPush(target, MESSAGE, keys, answering(201, calls))
		).toBe("gone");
		expect(calls).toHaveLength(0);
	});

	test("a message that is too long is not sent", async () => {
		const calls: [string, RequestInit][] = [];
		const ids = Array.from({ length: WEB_PUSH_MAX_BYTES / 20 }, () =>
			"0".repeat(24)
		);
		expect(
			await sendWebPush(
				makeBrowser().target,
				{ ids, kind: "clear" },
				keys,
				answering(201, calls)
			)
		).toBe("failed");
		expect(calls).toHaveLength(0);
	});
});

describe("accepted subscriptions", () => {
	test("only https addresses of the known push services", () => {
		for (const good of [
			"https://fcm.googleapis.com/fcm/send/abc",
			"https://updates.push.services.mozilla.com/wpush/v2/abc",
			"https://web.push.apple.com/abc",
			"https://db5p.notify.windows.com/w/?token=abc",
		]) {
			expect(isWebPushEndpoint(good)).toBe(true);
		}
		for (const bad of [
			"http://fcm.googleapis.com/fcm/send/abc",
			"https://fcm.googleapis.com:8443/abc",
			"https://fcm.googleapis.com.evil.example/abc",
			"https://evilpush.apple.com/abc",
			"https://user@web.push.apple.com/abc",
			"https://169.254.169.254/latest",
			"not a url",
		]) {
			expect(isWebPushEndpoint(bad)).toBe(false);
		}
	});

	test("the body needs well-formed browser keys", () => {
		const { target } = makeBrowser();
		const body = (auth: string) => ({
			endpoint: target.endpoint,
			keys: { auth, p256dh: target.p256dh },
			phone: false,
		});
		expect(registerWebPushSchema.safeParse(body(target.auth)).success).toBe(
			true
		);
		expect(registerWebPushSchema.safeParse(body("x")).success).toBe(false);
	});
});

describe("what a lock screen shows", () => {
	const row = {
		message: 'Mallory commented on your profile: "come to \n my "place""',
		title: "New profile comment",
	};

	test("nothing somebody wrote, unless the player turned that on", () => {
		expect(deviceTextFor(row, false)).toEqual({
			body: "Mallory commented on your profile.",
			title: "New profile comment",
		});
		expect(deviceTextFor(row, true).body).toBe(row.message);
	});

	test("long text is cut", () => {
		const { body } = deviceTextFor({ message: "a".repeat(900) }, true);
		expect(body.length).toBeLessThanOrEqual(240);
		expect(body.endsWith("…")).toBe(true);
	});
});
