// Shared contract between the email pipeline (core) and the templates (content).

export const EMAIL_CATEGORIES = ["account", "recap", "news"] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export type EmailKind =
	| "verify-address"
	| "receipt"
	| "gift-received"
	| "trade-completed"
	| "market-sold"
	| "ban-notice"
	| "appeal-result"
	| "ticket-reply"
	| "monthly-recap"
	| "season-result"
	| "birthday"
	| "news";

export interface RenderedEmail {
	readonly html: string;
	readonly subject: string;
	readonly text: string;
}

export interface EnqueueEmailInput {
	readonly data: Record<string, unknown>;
	/** Same key twice = one email. Example: `monthly-recap:<userId>:2026-11`. */
	readonly idempotencyKey: string;
	readonly kind: EmailKind;
	readonly userId: string;
}

export type EnqueueEmailResult =
	| { readonly status: "queued" }
	| { readonly status: "duplicate" }
	| {
			readonly status: "skipped";
			readonly reason: "no-address" | "opted-out" | "suppressed" | "disabled";
	  };

export const KIND_CATEGORY: Record<EmailKind, EmailCategory | "required"> = {
	"verify-address": "required",
	receipt: "required",
	"gift-received": "account",
	"trade-completed": "account",
	"market-sold": "account",
	"ban-notice": "required",
	"appeal-result": "required",
	"ticket-reply": "account",
	"monthly-recap": "recap",
	"season-result": "recap",
	birthday: "recap",
	news: "news",
};
