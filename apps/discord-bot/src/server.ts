// HTTP surface of the bot: Discord POSTs every interaction here.
//
//   POST /interactions (also /discord/interactions, for a path-routed proxy)
//   GET  /healthz, /livez
//
// A request is trusted only after its Ed25519 signature verifies against the
// application's public key; nothing of the body is used before that. Each
// interaction id is then accepted once (replay.ts).
import type { InteractionHandler, InteractionResponse } from "./commands";
import { interactionSchema, toWire } from "./commands";
import type { ReplayGuard } from "./replay";
import { createReplayGuard } from "./replay";
import { verifyDiscordSignature } from "./verify";

/** Discord interactions are a few KB; anything bigger is not from Discord. */
export const MAX_BODY_BYTES = 64 * 1024;
const INTERACTION_PATHS = new Set(["/interactions", "/discord/interactions"]);

export interface LogFields {
	[key: string]: unknown;
}
export type Log = (
	level: "info" | "warn" | "error",
	msg: string,
	fields?: LogFields
) => void;

export interface ServerDeps {
	handle: InteractionHandler;
	log?: Log;
	now?: () => number;
	publicKeyHex: string;
	/** Remembers accepted interaction ids. Default: one guard per handler. */
	replay?: ReplayGuard;
}

const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		headers: {
			"Cache-Control": "no-store",
			"Content-Type": "application/json",
			"X-Content-Type-Options": "nosniff",
		},
		status,
	});

const error = (status: number, code: string) =>
	json(status, { error: { code } });

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

export function createHandler(
	deps: ServerDeps
): (req: Request) => Promise<Response> {
	const log: Log = deps.log ?? (() => undefined);
	const now = deps.now ?? Date.now;
	const replay = deps.replay ?? createReplayGuard({ now });

	async function interaction(req: Request): Promise<Response> {
		const declared = Number(req.headers.get("content-length") ?? "0");
		if (declared > MAX_BODY_BYTES) {
			return error(413, "PAYLOAD_TOO_LARGE");
		}
		const body = await req.text();
		if (body.length > MAX_BODY_BYTES) {
			return error(413, "PAYLOAD_TOO_LARGE");
		}
		const ok = await verifyDiscordSignature({
			body,
			nowSeconds: Math.floor(now() / 1000),
			publicKeyHex: deps.publicKeyHex,
			signatureHex: req.headers.get("x-signature-ed25519"),
			timestamp: req.headers.get("x-signature-timestamp"),
		});
		if (!ok) {
			return error(401, "BAD_SIGNATURE");
		}
		const parsed = interactionSchema.safeParse(parseJson(body));
		if (!parsed.success) {
			return error(400, "BAD_REQUEST");
		}
		if (!replay.firstUse(parsed.data.id)) {
			// Discord never sends an interaction twice: this is a captured request.
			log("warn", "replayed interaction refused");
			return error(409, "REPLAYED_INTERACTION");
		}
		const started = now();
		const command = parsed.data.data?.name ?? null;
		let failed = false;
		const response: InteractionResponse = await deps.handle(
			parsed.data,
			(err, name) => {
				failed = true;
				log("error", "command failed", {
					command: name,
					// The error's own text only: no ids, names or tokens (backend.ts keeps them out).
					error: err instanceof Error ? err.message : "error",
				});
			}
		);
		if (command) {
			// Which command and how it went; never who ran it or what they typed.
			log("info", "command", { command, failed, ms: now() - started });
		}
		return json(200, toWire(response));
	}

	return async (req) => {
		const { pathname } = new URL(req.url);
		if (pathname === "/healthz" || pathname === "/livez") {
			return req.method === "GET" || req.method === "HEAD"
				? json(200, { ok: true })
				: error(405, "METHOD_NOT_ALLOWED");
		}
		if (INTERACTION_PATHS.has(pathname)) {
			if (req.method !== "POST") {
				return error(405, "METHOD_NOT_ALLOWED");
			}
			try {
				return await interaction(req);
			} catch {
				log("error", "request failed");
				return error(500, "INTERNAL");
			}
		}
		return error(404, "NOT_FOUND");
	};
}
