// Stands between the emulator and the internet for check.mjs (#3077): under the
// name titan.tf it shows this run's own copy of the site, and under
// steamcommunity.com a pretend login that signs a demo player in. The copy asks
// the same pretend Steam whether that login is real. Everything else goes out
// as it is. Runs on GitHub's runner only; no real account is involved.
import { existsSync, readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import {
	createServer as createSecureServer,
	request as secureRequest,
} from "node:https";
import { connect } from "node:net";
import { join } from "node:path";

const STAGE = process.env.STAGE ?? "";
const SEED_IDS = "apps/web/e2e/.auth/seed-ids.json";
/** The demo player of the browser suites (Pyrolysis). */
const PLAYER = "u06";
const PROXY_PORT = 8090;
const SECURE_PORT = 443;
const SITE_PORT = 3101;
const OURS = new Set(["titan.tf", "steamcommunity.com"]);
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const LOGIN = "https://steamcommunity.com/openid/login";
const SIGNED =
	"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle";

function playerId() {
	const { people } = JSON.parse(readFileSync(SEED_IDS, "utf8"));
	return people.find(({ key }) => key === PLAYER).steamId;
}

/** Steam's answer after a login, as the site reads it. */
function loggedIn(returnTo) {
	const id = `https://steamcommunity.com/openid/id/${playerId()}`;
	const url = new URL(returnTo);
	for (const [key, value] of Object.entries({
		assoc_handle: "1234567890",
		claimed_id: id,
		identity: id,
		mode: "id_res",
		ns: OPENID_NS,
		op_endpoint: LOGIN,
		response_nonce: `${new Date().toISOString().slice(0, 19)}Z${Date.now()}`,
		return_to: returnTo,
		sig: Buffer.from("test run").toString("base64"),
		signed: SIGNED,
	})) {
		url.searchParams.set(`openid.${key}`, value);
	}
	return url.toString();
}

function steam(req, res) {
	const url = new URL(req.url, LOGIN);
	if (url.pathname !== "/openid/login") {
		res.writeHead(404).end();
	} else if (req.method === "POST") {
		req.resume();
		res.writeHead(200, { "content-type": "text/plain" });
		res.end(`ns:${OPENID_NS}\nis_valid:true\n`);
	} else {
		const location = loggedIn(url.searchParams.get("openid.return_to"));
		res.writeHead(302, { location }).end();
	}
}

/** Sends a request on and its answer back, as both come in. */
function pass(req, res, ask, options) {
	const onward = ask(
		{ headers: req.headers, method: req.method, path: req.url, ...options },
		(answer) => {
			res.writeHead(answer.statusCode, answer.headers);
			answer.pipe(res);
		}
	);
	onward.on("error", (error) => {
		console.error(`${req.method} ${req.url}: ${error.message}`);
		res.destroy();
	});
	res.on("close", () => onward.destroy());
	req.pipe(onward);
}

function site(req, res) {
	if (req.url.startsWith("/assets/")) {
		// The item pictures are not in the repository: the live site's.
		pass(req, res, secureRequest, { host: "titan.tf", port: SECURE_PORT });
		return;
	}
	console.log(`${req.method} ${req.url.split("?")[0]}`);
	pass(req, res, request, {
		headers: {
			...req.headers,
			"x-forwarded-for": "198.51.100.7",
			"x-forwarded-proto": "https",
		},
		host: "127.0.0.1",
		port: SITE_PORT,
	});
}

if (!existsSync(join(STAGE, "host.pem"))) {
	console.error("STAGE must hold the certificate of stage.sh");
	process.exit(64);
}

createSecureServer(
	{
		cert: readFileSync(join(STAGE, "host.pem")),
		key: readFileSync(join(STAGE, "host.key")),
	},
	(req, res) =>
		req.headers.host === "steamcommunity.com" ? steam(req, res) : site(req, res)
).listen(SECURE_PORT, "127.0.0.1");

// The emulator's proxy: Android asks it for every connection.
createServer((req, res) => {
	// Android's own "is there internet" question.
	res.writeHead(req.url.endsWith("/generate_204") ? 204 : 502).end();
})
	.on("connect", (req, socket) => {
		const [host, port] = req.url.split(":");
		const ours = OURS.has(host);
		const onward = connect(
			ours ? SECURE_PORT : Number(port),
			ours ? "127.0.0.1" : host,
			() => {
				socket.write("HTTP/1.1 200 Connection established\r\n\r\n");
				onward.pipe(socket);
				socket.pipe(onward);
			}
		);
		onward.on("error", () => socket.destroy());
		socket.on("error", () => onward.destroy());
	})
	.listen(PROXY_PORT, "127.0.0.1");
