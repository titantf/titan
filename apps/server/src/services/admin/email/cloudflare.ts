// Cloudflare Email Routing REST calls the staff email feature makes
// (https://developers.cloudflare.com/api/resources/email_routing/):
//   GET    /accounts/{account}/email/routing/addresses        destination addresses
//   POST   /accounts/{account}/email/routing/addresses        add one (Cloudflare mails a link)
//   DELETE /accounts/{account}/email/routing/addresses/{id}
//   GET    /zones/{zone}/email/routing/rules                  routing rules
//   POST   /zones/{zone}/email/routing/rules                  add one
//   PUT    /zones/{zone}/email/routing/rules/{id}             replace one
//   DELETE /zones/{zone}/email/routing/rules/{id}
// Nothing else: no zone settings, no catch-all, no sending.
import { DomainError, HttpError } from "../../../lib/errors";
import type { EmailRoutingContext } from "./config";

const REQUEST_TIMEOUT_MS = 15_000;
/** Cloudflare's largest page for both lists. */
const PER_PAGE = 50;
/** 50 × 20 = 1000 rules or addresses; far above what one domain holds. */
const MAX_PAGES = 20;

export interface CfMatcher {
	field?: string;
	type: string;
	value?: string;
}

export interface CfAction {
	type: string;
	value?: string[];
}

export interface CfRule {
	actions: CfAction[];
	enabled: boolean;
	id: string;
	matchers: CfMatcher[];
	name: string;
	priority: number;
}

export interface CfAddress {
	email: string;
	id: string;
	/** When the owner clicked Cloudflare's link; null = not yet. */
	verified: string | null;
}

export interface RuleInput {
	/** Full address, handle@domain. */
	address: string;
	destination: string;
	name: string;
}

interface Envelope<T> {
	errors?: { code?: number; message?: string }[];
	result?: T;
	result_info?: { total_count?: number; total_pages?: number };
	success?: boolean;
}

interface RawRule {
	actions?: CfAction[];
	enabled?: boolean;
	id?: string;
	matchers?: CfMatcher[];
	name?: string;
	priority?: number;
	tag?: string;
}

interface RawAddress {
	email?: string;
	id?: string;
	tag?: string;
	verified?: string | null;
}

function cloudflareFailure(
	what: string,
	status: number,
	body: Envelope<unknown> | null
): HttpError {
	const first = body?.errors?.[0];
	const detail = first?.message
		? `${first.message}${first.code ? ` (${first.code})` : ""}`
		: `HTTP ${status}`;
	if (status === 401 || status === 403) {
		return new HttpError(
			502,
			"CLOUDFLARE_FORBIDDEN",
			`Cloudflare refused the website's token while trying to ${what}: ${detail}. The token needs Email Routing Addresses: Edit on the account and Email Routing Rules: Edit on the zone.`
		);
	}
	return new HttpError(
		502,
		"CLOUDFLARE_ERROR",
		`Cloudflare could not ${what}: ${detail}`
	);
}

async function request<T>(
	ctx: EmailRoutingContext,
	what: string,
	method: string,
	path: string,
	body?: unknown
): Promise<Envelope<T>> {
	let res: Response;
	try {
		res = await ctx.fetch(`${ctx.baseUrl}${path}`, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: {
				authorization: `Bearer ${ctx.token}`,
				...(body === undefined ? {} : { "content-type": "application/json" }),
			},
			method,
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
	} catch (error) {
		// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
		throw new DomainError(
			504,
			"CLOUDFLARE_UNREACHABLE",
			`Cloudflare did not answer while trying to ${what}. Try again in a minute.`,
			undefined,
			{ cause: error }
		);
	}
	const parsed = (await res.json().catch(() => null)) as Envelope<T> | null;
	if (!res.ok || parsed?.success === false || !parsed) {
		throw cloudflareFailure(what, res.status, parsed);
	}
	return parsed;
}

async function listAll<T>(
	ctx: EmailRoutingContext,
	what: string,
	path: string
): Promise<T[]> {
	const page = (n: number) =>
		request<T[]>(ctx, what, "GET", `${path}?page=${n}&per_page=${PER_PAGE}`);
	const first = await page(1);
	const info = first.result_info;
	const total =
		info?.total_pages ?? Math.ceil((info?.total_count ?? 0) / PER_PAGE);
	const pages = Math.min(Math.max(total, 1), MAX_PAGES);
	const rest = await Promise.all(
		Array.from({ length: pages - 1 }, (_, i) => page(i + 2))
	);
	return [first, ...rest].flatMap((p) => p.result ?? []);
}

const toRule = (raw: RawRule): CfRule => ({
	actions: raw.actions ?? [],
	enabled: raw.enabled !== false,
	id: raw.id ?? raw.tag ?? "",
	matchers: raw.matchers ?? [],
	name: raw.name ?? "",
	priority: raw.priority ?? 0,
});

const toAddress = (raw: RawAddress): CfAddress => ({
	email: (raw.email ?? "").toLowerCase(),
	id: raw.id ?? raw.tag ?? "",
	verified: raw.verified ?? null,
});

const rulesPath = (ctx: EmailRoutingContext) =>
	`/zones/${ctx.zoneId}/email/routing/rules`;
const addressesPath = (ctx: EmailRoutingContext) =>
	`/accounts/${ctx.accountId}/email/routing/addresses`;

/** Every routing rule of the zone (the catch-all included). */
export async function listRules(ctx: EmailRoutingContext): Promise<CfRule[]> {
	const raw = await listAll<RawRule>(
		ctx,
		"list the routing rules",
		rulesPath(ctx)
	);
	return raw.map(toRule).filter((r) => r.id);
}

/** Every destination address of the account. */
export async function listAddresses(
	ctx: EmailRoutingContext
): Promise<CfAddress[]> {
	const raw = await listAll<RawAddress>(
		ctx,
		"list the destination addresses",
		addressesPath(ctx)
	);
	return raw.map(toAddress).filter((a) => a.id && a.email);
}

/** Add a destination; Cloudflare mails it a verification link. */
export async function createAddress(
	ctx: EmailRoutingContext,
	email: string
): Promise<CfAddress> {
	const res = await request<RawAddress>(
		ctx,
		"add the destination address",
		"POST",
		addressesPath(ctx),
		{ email }
	);
	return toAddress(res.result ?? { email });
}

export async function deleteAddress(
	ctx: EmailRoutingContext,
	id: string
): Promise<void> {
	await request(
		ctx,
		"remove the destination address",
		"DELETE",
		`${addressesPath(ctx)}/${encodeURIComponent(id)}`
	);
}

const ruleBody = (input: RuleInput) => ({
	actions: [{ type: "forward", value: [input.destination] }],
	enabled: true,
	matchers: [{ field: "to", type: "literal", value: input.address }],
	name: input.name,
});

export async function createRule(
	ctx: EmailRoutingContext,
	input: RuleInput
): Promise<CfRule> {
	const res = await request<RawRule>(
		ctx,
		"create the routing rule",
		"POST",
		rulesPath(ctx),
		ruleBody(input)
	);
	return toRule(res.result ?? {});
}

/** Replace a rule; `priority` is kept as it was. */
export async function updateRule(
	ctx: EmailRoutingContext,
	id: string,
	input: RuleInput & { priority?: number }
): Promise<CfRule> {
	const res = await request<RawRule>(
		ctx,
		"update the routing rule",
		"PUT",
		`${rulesPath(ctx)}/${encodeURIComponent(id)}`,
		{
			...ruleBody(input),
			...(input.priority === undefined ? {} : { priority: input.priority }),
		}
	);
	return toRule(res.result ?? { id });
}

export async function deleteRule(
	ctx: EmailRoutingContext,
	id: string
): Promise<void> {
	await request(
		ctx,
		"delete the routing rule",
		"DELETE",
		`${rulesPath(ctx)}/${encodeURIComponent(id)}`
	);
}

/** The address a rule matches (`to` literal), lower case; null for the catch-all and others. */
export function ruleAddress(rule: CfRule): string | null {
	if (rule.matchers.length !== 1) {
		return null;
	}
	const [m] = rule.matchers;
	if (m?.type !== "literal" || m.field !== "to" || !m.value) {
		return null;
	}
	return m.value.trim().toLowerCase();
}

/** Forward target of a rule (first action), lower case; null when it is not a forward. */
export function ruleForwardTo(rule: CfRule): string | null {
	const [action] = rule.actions;
	if (action?.type !== "forward") {
		return null;
	}
	return action.value?.[0]?.trim().toLowerCase() ?? null;
}
