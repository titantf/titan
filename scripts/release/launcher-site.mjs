// titan.tf with faults, for launcher-network.ps1: passes every read on to
// titan.tf and counts it, answers nothing while it is told to be slow, signs a
// made-up player in and gives them a long chat. A write never reaches titan.tf.
// For launcher-account.ps1 it also keeps that player's settings and live stream.
//
//   node scripts/release/launcher-site.mjs <port>
import { createServer } from "node:http";
import { request } from "node:https";

const SITE = "titan.tf";
const PLAYER = {
	balances: {},
	unreadNotifications: 0,
	user: {
		id: "check",
		image: null,
		name: "Check",
		role: "user",
		steamId: null,
	},
};
const LINES = 400;
const SAY_EVERY_MS = 500;
const readers = new Set();
const lives = new Set();
const PING_EVERY_MS = 15_000;
let said = 0;
let slow = false;
/** The player's settings, and whether they are still signed in; only for launcher-account.ps1. */
let account = null;
let signIn = null;
let seen = {};

function count(path, encoding) {
	seen[path] ??= { bytes: 0, encoding, hints: 0, ms: 0, requests: 0 };
	seen[path].requests += 1;
	return seen[path];
}

const json = (response, value, headers = {}) => {
	response.writeHead(200, { "content-type": "application/json", ...headers });
	response.end(JSON.stringify(value));
};

/** A line of the made-up chat; each has another author, so none share a group. */
function line() {
	said += 1;
	const steamId = String(76_561_190_000_000_000n + BigInt(said));
	return {
		author: {
			avatar: "",
			badge: null,
			level: 1,
			levelBucket: 0,
			name: `Player ${said}`,
			nameColor: "",
			steamId,
			userId: null,
		},
		channel: "global",
		createdAt: new Date().toISOString(),
		id: said.toString(16).padStart(24, "0"),
		map: "",
		message: `Check line ${said}`,
		mine: false,
		serverName: "Check",
		web: true,
	};
}

const tell = (response, event, data) =>
	response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

function say(left) {
	if (left > 0) {
		const item = line();
		for (const reader of readers) {
			tell(reader, "message", { emotes: {}, item });
		}
		setTimeout(say, SAY_EVERY_MS, left - 1);
	}
}

/** The chat's reads; false for what it does not know. */
function chat(url, response) {
	if (url.pathname === "/api/chat/channels") {
		const channel = {
			connecting: 0,
			countryId: "",
			flagId: "",
			id: "global",
			joinable: true,
			kind: "global",
			last: null,
			map: "",
			name: "Global",
			online: true,
			players: 0,
			slots: 0,
		};
		json(response, {
			channels: [channel],
			emotes: {},
			global: { players: 0, slots: 0 },
			live: "check.0",
		});
	} else if (url.pathname === "/api/chat/channels/global") {
		const items = Array.from({ length: LINES }, line);
		json(response, {
			channel: { id: "global", map: "", name: "Global" },
			cursor: {
				after: items.at(-1).id,
				before: null,
				eventsAfter: null,
				live: "check.0",
			},
			emotes: {},
			hasMore: false,
			items,
			players: [],
		});
	} else if (url.pathname === "/api/chat/stream") {
		response.writeHead(200, { "content-type": "text/event-stream" });
		tell(response, "ready", { live: "check.0", resumed: true });
		if (!url.searchParams.has("list")) {
			readers.add(response);
			response.on("close", () => readers.delete(response));
		}
	} else {
		return false;
	}
	return true;
}

/** The live stream of titan.tf: `resumed` for a launcher that was here before. */
function stream(incoming, response) {
	count("/api/live", "none");
	const last = incoming.headers["last-event-id"] ?? "";
	const own = account.signedIn && incoming.headers.cookie;
	response.writeHead(200, { "content-type": "text/event-stream" });
	response.write("id: check.1\n");
	tell(response, "ready", {
		live: "check.1",
		resumed: last.startsWith("check."),
		scopes: own ? ["public", "own"] : ["public"],
	});
	const ping = setInterval(tell, PING_EVERY_MS, response, "ping", {});
	lives.add(response);
	response.on("close", () => {
		clearInterval(ping);
		lives.delete(response);
	});
}

function endLives() {
	for (const response of lives) {
		response.end();
	}
}

async function settings(incoming, response) {
	if (incoming.method === "PATCH") {
		let body = "";
		for await (const part of incoming) {
			body += part;
		}
		Object.assign(account.values, JSON.parse(body));
	}
	json(response, {
		saved: Object.keys(account.values),
		values: { appearance: "system", ...account.values },
	});
}

/** What titan.tf answers about the account; false for the rest. */
function ofAccount(path, incoming, response) {
	if (path === "/api/live") {
		stream(incoming, response);
	} else if (!incoming.headers.cookie) {
		return false;
	} else if (!account.signedIn && path.startsWith("/api/core/")) {
		count(path, "none");
		response.writeHead(401, { "content-type": "application/json" });
		response.end("{}");
	} else if (path === "/api/core/player-settings") {
		settings(incoming, response);
	} else {
		return false;
	}
	return true;
}

/** The script's own questions, never the launcher's. */
function control(url, response) {
	const step = url.pathname.slice("/check/".length);
	if (step === "slow") {
		slow = url.searchParams.get("on") === "1";
	} else if (step === "say") {
		say(Number(url.searchParams.get("lines")));
	} else if (step === "clear") {
		seen = {};
	} else if (step === "account") {
		account = { signedIn: true, values: {} };
	} else if (step === "theme") {
		account.values.appearance = url.searchParams.get("is");
	} else if (step === "drop") {
		endLives();
	} else if (step === "sign-out") {
		account.signedIn = false;
		endLives();
	}
	json(response, { account, seen, signIn, slow });
}

function pass(incoming, response, path) {
	const { cookie: _, connection: __, host: ___, ...headers } = incoming.headers;
	const live = path === "/api/live";
	if (live) {
		// Plain, so the hints in it can be counted.
		headers["accept-encoding"] = "identity";
	}
	const asked = Date.now();
	const call = request(
		{ headers: { ...headers, host: SITE }, host: SITE, path: incoming.url },
		(answer) => {
			const entry = count(path, answer.headers["content-encoding"] ?? "none");
			entry.ms += Date.now() - asked;
			answer.on("data", (part) => {
				entry.bytes += part.length;
				if (live) {
					entry.hints += part.toString().split('"servers"').length - 1;
				}
			});
			response.writeHead(answer.statusCode, answer.headers);
			answer.pipe(response);
		}
	);
	call.on("error", () => response.destroy());
	response.on("close", () => call.destroy());
	call.end();
}

createServer((incoming, response) => {
	const url = new URL(incoming.url, "http://localhost");
	const path = url.pathname;
	if (path.startsWith("/check/")) {
		control(url, response);
	} else if (slow) {
		count(path, "never answered");
	} else if (account && ofAccount(path, incoming, response)) {
		// Answered.
	} else if (path === "/api/auth/steam/sign-in") {
		const back = new URL(url.searchParams.get("callbackURL"));
		signIn = back.searchParams.get("state");
		response.end("The check goes on in the launcher.");
	} else if (path === "/api/auth/steam/desktop/exchange") {
		json(response, {}, { "set-cookie": "check.session_token=check" });
	} else if (path === "/api/core/me" && incoming.headers.cookie) {
		json(response, PLAYER);
	} else if (path.startsWith("/api/chat/") && chat(url, response)) {
		// Answered.
	} else if (incoming.method === "GET") {
		pass(incoming, response, path);
	} else {
		json(response, {});
	}
}).listen(Number(process.argv[2]), "127.0.0.1");
