// useSend client (https://docs.usesend.com/api-reference/emails/send-email):
// POST /api/v1/emails with a Bearer key. The outbox row's idempotency key goes
// in the Idempotency-Key header, so a retry after a lost answer does not send
// twice (useSend keeps keys for 24 hours).
import type { EmailSendConfig } from "./config";

export interface OutgoingEmail {
	readonly headers?: Readonly<Record<string, string>>;
	readonly html: string;
	readonly idempotencyKey: string;
	readonly subject: string;
	readonly text: string;
	readonly to: string;
}

export type SendResult =
	| { readonly ok: true; readonly providerId: string | null }
	| {
			readonly ok: false;
			/** false: the same request will fail again (bad address, bad key). */
			readonly retry: boolean;
			readonly error: string;
	  };

const SEND_TIMEOUT_MS = 20_000;
const ERROR_TEXT_MAX = 300;

/** Statuses worth another try: rate limit, in-flight idempotent twin, server side. */
const retryable = (status: number) =>
	status === 408 || status === 409 || status === 429 || status >= 500;

export async function sendWithUseSend(
	config: EmailSendConfig,
	email: OutgoingEmail,
	{
		fetchImpl = fetch,
		signal,
	}: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {}
): Promise<SendResult> {
	const timeout = AbortSignal.timeout(SEND_TIMEOUT_MS);
	let response: Response;
	try {
		response = await fetchImpl(`${config.baseUrl}/api/v1/emails`, {
			body: JSON.stringify({
				from: config.from,
				headers: email.headers,
				html: email.html,
				subject: email.subject,
				text: email.text,
				to: email.to,
				...(config.replyTo ? { replyTo: config.replyTo } : {}),
			}),
			headers: {
				authorization: `Bearer ${config.apiKey}`,
				"content-type": "application/json",
				"idempotency-key": email.idempotencyKey.slice(0, 256),
			},
			method: "POST",
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
		});
	} catch (error) {
		return {
			error:
				`network: ${error instanceof Error ? error.message : String(error)}`.slice(
					0,
					ERROR_TEXT_MAX
				),
			ok: false,
			retry: true,
		};
	}
	const body = await response.text().catch(() => "");
	if (response.ok) {
		let providerId: string | null = null;
		try {
			const parsed = JSON.parse(body) as { emailId?: unknown };
			providerId = typeof parsed.emailId === "string" ? parsed.emailId : null;
		} catch {
			providerId = null;
		}
		return { ok: true, providerId };
	}
	return {
		error: `useSend ${response.status}: ${body}`.slice(0, ERROR_TEXT_MAX),
		ok: false,
		retry: retryable(response.status),
	};
}
