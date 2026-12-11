// Test-only: an in-memory Cloudflare Email Routing API (the calls
// ./cloudflare.ts makes), plugged in with `setEmailRoutingConfigForTests`.
import type { CfAddress, CfRule } from "./cloudflare";
import type { EmailRoutingConfig } from "./config";

export const TEST_ACCOUNT = "a".repeat(32);
export const TEST_ZONE = "b".repeat(32);
export const TEST_DOMAIN = "titan.tf";

const RULES = new RegExp(
	`^/zones/${TEST_ZONE}/email/routing/rules(?:/(\\w+))?$`,
	"u"
);
const ADDRESSES = new RegExp(
	`^/accounts/${TEST_ACCOUNT}/email/routing/addresses(?:/(\\w+))?$`,
	"u"
);

export interface FakeCall {
	body: unknown;
	method: string;
	path: string;
}

interface RuleBody {
	actions: CfRule["actions"];
	enabled?: boolean;
	matchers: CfRule["matchers"];
	name: string;
	priority?: number;
}

const ok = (result: unknown, info?: Record<string, number>) =>
	Response.json({
		errors: [],
		messages: [],
		result,
		success: true,
		...(info ? { result_info: info } : {}),
	});

const fail = (status: number, code: number, message: string) =>
	Response.json(
		{ errors: [{ code, message }], messages: [], result: null, success: false },
		{ status }
	);

/** A fake Cloudflare: its rules and addresses are plain arrays tests can seed and read. */
export class FakeCloudflare {
	addresses: CfAddress[] = [];
	calls: FakeCall[] = [];
	/** Fail every request with this status (token refused, outage). */
	failWith: number | null = null;
	rules: CfRule[] = [];
	private seq = 0;

	nextId(): string {
		this.seq += 1;
		return this.seq.toString(16).padStart(32, "0");
	}

	/** A destination address; `verified` true stamps it as clicked. */
	addAddress(email: string, verified: boolean): CfAddress {
		const address = {
			email,
			id: this.nextId(),
			verified: verified ? new Date().toISOString() : null,
		};
		this.addresses.push(address);
		return address;
	}

	/** A forward rule for `address` (set up "by hand" unless the name says otherwise). */
	addRule(address: string, forwardTo: string, name = "hand made"): CfRule {
		const rule: CfRule = {
			actions: [{ type: "forward", value: [forwardTo] }],
			enabled: true,
			id: this.nextId(),
			matchers: [{ field: "to", type: "literal", value: address }],
			name,
			priority: 0,
		};
		this.rules.push(rule);
		return rule;
	}

	/** The owner clicked Cloudflare's link. */
	verify(email: string) {
		for (const a of this.addresses) {
			if (a.email === email) {
				a.verified = new Date().toISOString();
			}
		}
	}

	writes(): FakeCall[] {
		return this.calls.filter((c) => c.method !== "GET");
	}

	config(): Partial<EmailRoutingConfig> {
		return {
			accountId: TEST_ACCOUNT,
			baseUrl: "https://cf.test",
			domain: TEST_DOMAIN,
			fetch: (input, init) => Promise.resolve(this.handle(input, init)),
			token: "test-token",
			zoneId: TEST_ZONE,
		};
	}

	private handle(input: string, init: RequestInit): Response {
		const url = new URL(input);
		const method = init.method ?? "GET";
		const body = init.body ? JSON.parse(String(init.body)) : undefined;
		this.calls.push({ body, method, path: url.pathname });
		if (this.failWith) {
			return fail(this.failWith, 10_000, "Authentication error");
		}
		const auth = new Headers(init.headers).get("authorization");
		if (auth !== "Bearer test-token") {
			return fail(403, 10_000, "Authentication error");
		}
		const rule = RULES.exec(url.pathname);
		if (rule) {
			return this.handleRules(method, rule[1], body, url);
		}
		const address = ADDRESSES.exec(url.pathname);
		if (address) {
			return this.handleAddresses(method, address[1], body, url);
		}
		return fail(404, 7003, "Could not route");
	}

	private page<T>(items: T[], url: URL): Response {
		const perPage = Number(url.searchParams.get("per_page") ?? 20);
		const page = Number(url.searchParams.get("page") ?? 1);
		return ok(items.slice((page - 1) * perPage, page * perPage), {
			count: Math.min(
				perPage,
				Math.max(0, items.length - (page - 1) * perPage)
			),
			page,
			per_page: perPage,
			total_count: items.length,
		});
	}

	private handleRules(
		method: string,
		id: string | undefined,
		body: RuleBody | undefined,
		url: URL
	): Response {
		if (method === "GET" && !id) {
			return this.page(this.rules, url);
		}
		if (method === "POST" && !id && body) {
			const forward = body.actions[0]?.value?.[0];
			const target = this.addresses.find((a) => a.email === forward);
			if (!target?.verified) {
				return fail(400, 2020, "Destination address not verified");
			}
			const rule: CfRule = {
				actions: body.actions,
				enabled: body.enabled !== false,
				id: this.nextId(),
				matchers: body.matchers,
				name: body.name,
				priority: body.priority ?? 0,
			};
			this.rules.push(rule);
			return ok({ ...rule, tag: rule.id });
		}
		const index = this.rules.findIndex((r) => r.id === id);
		if (index < 0) {
			return fail(404, 2020, "Rule not found");
		}
		if (method === "PUT" && body) {
			const rule: CfRule = {
				actions: body.actions,
				enabled: body.enabled !== false,
				id: id ?? "",
				matchers: body.matchers,
				name: body.name,
				priority: body.priority ?? 0,
			};
			this.rules[index] = rule;
			return ok(rule);
		}
		if (method === "DELETE") {
			const [gone] = this.rules.splice(index, 1);
			return ok(gone);
		}
		return fail(405, 10_405, "Method not allowed");
	}

	private handleAddresses(
		method: string,
		id: string | undefined,
		body: { email?: string } | undefined,
		url: URL
	): Response {
		if (method === "GET" && !id) {
			return this.page(this.addresses, url);
		}
		if (method === "POST" && !id && body?.email) {
			if (this.addresses.some((a) => a.email === body.email)) {
				return fail(409, 2032, "Destination address already exists");
			}
			return ok({ ...this.addAddress(body.email, false), tag: "x" });
		}
		const index = this.addresses.findIndex((a) => a.id === id);
		if (method === "DELETE" && index >= 0) {
			const [gone] = this.addresses.splice(index, 1);
			return ok(gone);
		}
		return fail(404, 2020, "Address not found");
	}
}
