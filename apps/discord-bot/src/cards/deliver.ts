// Sends image cards. A command that has a card answers Discord at once with
// "thinking" (a deferred response), then the card is drawn and put into that
// reply through the interaction webhook, which needs no bot token: the
// interaction's own token (valid 15 minutes) is the credential.
//
// When drawing or uploading fails, the same reply goes out as the embed the
// command made, so the user always gets an answer. When too many cards are
// already on their way, the embed is sent straight away instead.
import type {
	Interaction,
	InteractionHandler,
	InteractionResponse,
} from "../commands";
import { ResponseType, toWire } from "../commands";
import type { Log } from "../server";
import type { CardRenderer } from "./render";

export const DISCORD_API = "https://discord.com/api/v10";
/** Interaction tokens are URL-safe; anything else is not put into a URL. */
const TOKEN_RE = /^[A-Za-z0-9._~-]{16,1000}$/u;
const SNOWFLAKE = /^\d{15,22}$/u;
const MAX_PENDING = 20;
const ATTEMPTS = 4;
/** Discord may not know the deferred reply yet when the edit arrives. */
const NOT_YET_MS = 600;
const MAX_RETRY_AFTER_MS = 5000;
const DRAIN_MS = 10_000;

export interface CardDeliveryDeps {
	apiBase?: string;
	fetch?: typeof fetch;
	log?: Log;
	maxPending?: number;
	renderer: CardRenderer;
	sleep?: (ms: number) => Promise<void>;
}

export interface CardDelivery {
	/** Waits (at most 10 s) for cards still on their way. */
	drain: () => Promise<void>;
	/** The command handler, answering with cards where a command made one. */
	wrap: (inner: InteractionHandler) => InteractionHandler;
}

class DiscordError extends Error {
	constructor(status: number) {
		super(`discord answered ${status}`);
		this.name = "DiscordError";
	}
}

async function retryAfterMs(res: Response): Promise<number> {
	const header = Number(res.headers.get("retry-after"));
	let seconds = Number.isFinite(header) && header > 0 ? header : 1;
	try {
		const body = (await res.json()) as { retry_after?: unknown };
		if (typeof body.retry_after === "number" && body.retry_after > 0) {
			seconds = body.retry_after;
		}
	} catch {
		// The header is enough.
	}
	return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
}

export function createCardDelivery(deps: CardDeliveryDeps): CardDelivery {
	const apiBase = deps.apiBase ?? DISCORD_API;
	const fetchImpl = deps.fetch ?? fetch;
	const log: Log = deps.log ?? (() => undefined);
	const sleep =
		deps.sleep ??
		((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	const maxPending = deps.maxPending ?? MAX_PENDING;
	const jobs = new Set<Promise<void>>();

	/** PATCH the original reply, retrying what Discord says is worth retrying. */
	async function edit(
		url: string,
		body: () => NonNullable<RequestInit["body"]>,
		json: boolean
	) {
		for (let attempt = 1; ; attempt += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each attempt waits for the one before it
			const res = await fetchImpl(url, {
				body: body(),
				headers: json ? { "Content-Type": "application/json" } : {},
				method: "PATCH",
				signal: AbortSignal.timeout(10_000),
			});
			if (res.ok) {
				await res.body?.cancel();
				return;
			}
			const last = attempt >= ATTEMPTS;
			if (res.status === 429 && !last) {
				await sleep(await retryAfterMs(res));
				continue;
			}
			await res.body?.cancel();
			if ((res.status === 404 || res.status >= 500) && !last) {
				await sleep(NOT_YET_MS);
				continue;
			}
			throw new DiscordError(res.status);
		}
	}

	async function deliver(
		i: Interaction & { application_id: string; token: string },
		response: InteractionResponse
	) {
		// The URL holds the interaction token: it is never logged.
		const url = `${apiBase}/webhooks/${i.application_id}/${i.token}/messages/@original`;
		const { data } = response;
		const command = i.data?.name ?? null;
		try {
			if (!response.card) {
				throw new Error("no card");
			}
			const card = await deps.renderer.render(response.card);
			const payload = {
				allowed_mentions: { parse: [] },
				attachments: [
					{ description: card.description, filename: card.filename, id: 0 },
				],
				components: data?.components ?? [],
				content: "",
				embeds: [],
			};
			await edit(
				url,
				() => {
					const form = new FormData();
					form.append("payload_json", JSON.stringify(payload));
					form.append(
						"files[0]",
						new Blob([card.png], { type: "image/png" }),
						card.filename
					);
					return form;
				},
				false
			);
			return;
		} catch (err) {
			log("warn", "card not sent, sending the embed", {
				command,
				error: err instanceof Error ? err.message : "error",
			});
		}
		try {
			const fallback = {
				allowed_mentions: { parse: [] },
				components: data?.components ?? [],
				content: data?.content ?? "",
				embeds: data?.embeds ?? [],
			};
			await edit(url, () => JSON.stringify(fallback), true);
		} catch (err) {
			log("error", "reply not sent", {
				command,
				error: err instanceof Error ? err.message : "error",
			});
		}
	}

	const canDefer = (
		i: Interaction
	): i is Interaction & { application_id: string; token: string } =>
		typeof i.token === "string" &&
		TOKEN_RE.test(i.token) &&
		typeof i.application_id === "string" &&
		SNOWFLAKE.test(i.application_id);

	return {
		async drain() {
			if (jobs.size === 0) {
				return;
			}
			const timeout = new Promise<void>((resolve) => {
				setTimeout(resolve, DRAIN_MS).unref();
			});
			await Promise.race([Promise.allSettled([...jobs]), timeout]);
		},
		wrap: (inner) => async (i, onError) => {
			const response = await inner(i, onError);
			if (!(response.card && canDefer(i)) || jobs.size >= maxPending) {
				return toWire(response);
			}
			const job = deliver(i, response).finally(() => jobs.delete(job));
			jobs.add(job);
			// "Thinking", private when the reply is: a private reply stays private.
			return {
				data: {
					allowed_mentions: { parse: [] },
					...(response.data?.flags ? { flags: response.data.flags } : {}),
				},
				type: ResponseType.DeferredChannelMessage,
			};
		},
	};
}
