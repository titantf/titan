#!/usr/bin/env bun
/**
 * The product and the webhook of one `polar-sandbox.yml` run (#1566), always
 * on Polar's sandbox: the address below is fixed, so a live token is refused.
 *
 *   bun scripts/ci/polar-sandbox.ts up     # product + webhook → GITHUB_ENV
 *   bun scripts/ci/polar-sandbox.ts down   # removes what `up` and the run made
 *
 * The sandbox organization is shared: `down` only touches the customers of this
 * run's product, its webhook and the product itself.
 */
import { appendFileSync } from "node:fs";

const API = "https://sandbox-api.polar.sh/v1";
const EVENTS = [
	"order.paid",
	"order.refunded",
	"subscription.active",
	"subscription.canceled",
	"subscription.updated",
	"subscription.revoked",
];
/** $2.39, the price Titan+ had by card before. */
const PRICE_CENTS = 239;

function need(name: string): string {
	const value = process.env[name];
	if (!value) {
		throw new Error(`${name} is not set`);
	}
	return value;
}

async function polar<T>(
	method: string,
	path: string,
	body?: unknown
): Promise<T> {
	const res = await fetch(`${API}${path}`, {
		body: body === undefined ? null : JSON.stringify(body),
		headers: {
			authorization: `Bearer ${need("POLAR_ACCESS_TOKEN")}`,
			"content-type": "application/json",
		},
		method,
	});
	const text = await res.text();
	if (!res.ok) {
		throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 500)}`);
	}
	return (text ? JSON.parse(text) : null) as T;
}

async function up() {
	const origin = need("POLAR_E2E_ORIGIN");
	const out = need("GITHUB_ENV");
	const save = (name: string, value: string) =>
		appendFileSync(out, `${name}=${value}\n`);
	const product = await polar<{ id: string }>("POST", "/products/", {
		description:
			"A monthly subscription for perks in game and on the website. Cancel any time.",
		metadata: { titan_e2e: "true" },
		name: "Titan+",
		prices: [
			{
				amount_type: "fixed",
				price_amount: PRICE_CENTS,
				price_currency: "usd",
			},
		],
		recurring_interval: "month",
	});
	save("POLAR_PRODUCT_TITAN_PLUS", product.id);
	const endpoint = await polar<{ id: string; secret: string }>(
		"POST",
		"/webhooks/endpoints",
		{
			api_version: "2026-10",
			events: EVENTS,
			format: "raw",
			name: "titan e2e",
			url: `${origin}/api/auth/polar/webhooks`,
		}
	);
	console.log(`::add-mask::${endpoint.secret}`);
	save("POLAR_E2E_ENDPOINT", endpoint.id);
	save("POLAR_WEBHOOK_SECRET", endpoint.secret);
	console.log(`Product ${product.id}, webhook ${endpoint.id}`);
}

/** One step of the clean-up: a failure is told, and the rest still runs. */
async function remove(what: string, work: () => Promise<unknown>) {
	try {
		await work();
		console.log(`removed: ${what}`);
	} catch (error) {
		process.exitCode = 1;
		console.error(`NOT removed: ${what}: ${(error as Error).message}`);
	}
}

async function down() {
	const product = process.env.POLAR_PRODUCT_TITAN_PLUS;
	const endpoint = process.env.POLAR_E2E_ENDPOINT;
	if (endpoint) {
		await remove(`webhook ${endpoint}`, () =>
			polar("DELETE", `/webhooks/endpoints/${endpoint}`)
		);
	}
	if (!product) {
		return;
	}
	// Deleting a customer also ends the subscription.
	const { items } = await polar<{ items: { customer_id: string }[] }>(
		"GET",
		`/subscriptions/?product_id=${product}&limit=100`
	);
	const customers = [...new Set(items.map((item) => item.customer_id))];
	await Promise.all(
		customers.map((id) =>
			remove(`customer ${id}`, () => polar("DELETE", `/customers/${id}`))
		)
	);
	await remove(`product ${product}`, () =>
		polar("PATCH", `/products/${product}`, { is_archived: true })
	);
}

const [, , command] = process.argv;
if (command === "up") {
	await up();
} else if (command === "down") {
	await down();
} else {
	throw new Error("usage: polar-sandbox.ts up | down");
}
