// Structured JSON logs (pino) with three layers of secret protection:
//  1. path redaction for well-known secret-bearing fields;
//  2. value scrubbing — every registered secret value (password, shared
//     secret, API token, HMAC key, refresh token, web session cookies and
//     access token) and its URL-encoded form is replaced by "[REDACTED]"
//     wherever it appears in messages or fields;
//  3. errors are reduced to name/message/code/eresult/cause + a short stack:
//     library errors carry whole HTTP responses (steam-tradeoffer-manager
//     sets `error.body`), which never reach the logs.

import type { DestinationStream, Logger } from "pino";
import pino from "pino";

const REDACT_PATHS = [
	"password",
	"*.password",
	"token",
	"*.token",
	"refreshToken",
	"*.refreshToken",
	"cookies",
	"*.cookies",
	"cookie",
	"*.cookie",
	"authorization",
	"*.authorization",
	"headers.authorization",
	"sharedSecret",
	"identitySecret",
	"*.sharedSecret",
	"*.identitySecret",
	"twoFactorCode",
	"*.twoFactorCode",
];

export const REDACTED = "[REDACTED]";

export class SecretScrubber {
	private readonly secrets = new Set<string>();

	add(value: string | null | undefined): void {
		// Very short values would shred normal text; secrets here are long.
		if (!value || value.length < 8) {
			return;
		}
		this.secrets.add(value);
		// The same secret inside a URL / form body / cookie header.
		for (const variant of [encodeURIComponent(value), encodeURI(value)]) {
			if (variant !== value) {
				this.secrets.add(variant);
			}
		}
	}

	scrubString(text: string): string {
		let out = text;
		for (const secret of this.secrets) {
			if (out.includes(secret)) {
				out = out.split(secret).join(REDACTED);
			}
		}
		return out;
	}

	scrub<T>(value: T, depth = 0): T {
		if (typeof value === "string") {
			return this.scrubString(value) as T;
		}
		if (depth > 8 || value === null || typeof value !== "object") {
			return value;
		}
		if (value instanceof Error) {
			// never copy enumerable payloads (HTTP bodies) of library errors
			return this.scrub(serializeError(value), depth + 1) as T;
		}
		if (Array.isArray(value)) {
			return value.map((v) => this.scrub(v, depth + 1)) as T;
		}
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			out[k] = this.scrub(v, depth + 1);
		}
		return out as T;
	}
}

const STACK_MAX = 2000;

/**
 * Only the fields worth logging from an error. Drops `body`, `response`,
 * `request`, `options`, headers and any other enumerable payload.
 */
export function serializeError(e: unknown, depth = 0): Record<string, unknown> {
	if (!(e instanceof Error)) {
		return { message: String(e) };
	}
	const extra = e as Error & {
		cause?: unknown;
		code?: unknown;
		eresult?: unknown;
		status?: unknown;
	};
	return {
		message: e.message,
		type: e.name,
		...(extra.code === undefined ? {} : { code: String(extra.code) }),
		...(typeof extra.eresult === "number" ? { eresult: extra.eresult } : {}),
		...(typeof extra.status === "number" ? { status: extra.status } : {}),
		...(extra.cause !== undefined && depth < 2
			? { cause: serializeError(extra.cause, depth + 1) }
			: {}),
		...(e.stack ? { stack: e.stack.slice(0, STACK_MAX) } : {}),
	};
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The `err` field: an Error is serialized; a record that already is a
 * serialized error (the scrubbing hook ran first) is kept.
 */
export function serializeErrorField(e: unknown): Record<string, unknown> {
	if (e instanceof Error) {
		return serializeError(e);
	}
	if (isRecord(e) && typeof e.message === "string") {
		return e;
	}
	return { message: isRecord(e) ? JSON.stringify(e) : String(e) };
}

export interface BotLogger {
	logger: Logger;
	scrubber: SecretScrubber;
}

export function createLogger(options: {
	destination?: DestinationStream;
	level?: string;
	secrets?: string[];
}): BotLogger {
	const scrubber = new SecretScrubber();
	for (const s of options.secrets ?? []) {
		scrubber.add(s);
	}
	const logger = pino(
		{
			base: { service: "hype-trade-bot" },
			formatters: {
				level: (label) => ({ level: label }),
				log: (obj) => scrubber.scrub(obj),
			},
			hooks: {
				logMethod(args, method) {
					method.apply(
						this,
						args.map((a) => scrubber.scrub(a)) as Parameters<typeof method>
					);
				},
			},
			level: options.level ?? "info",
			redact: { censor: REDACTED, paths: REDACT_PATHS },
			serializers: {
				// `hooks.logMethod` has already turned an `err` Error into a
				// serialized record; serializing that again would lose it.
				err: (e: unknown) => scrubber.scrub(serializeErrorField(e)),
			},
			timestamp: pino.stdTimeFunctions.isoTime,
		},
		options.destination
	);
	return { logger, scrubber };
}

/** Audit events: one structured line per business decision (`audit: true`). */
export function audit(
	logger: Logger,
	event: string,
	fields: Record<string, unknown>
): void {
	logger.info({ audit: true, event, ...fields }, event);
}
