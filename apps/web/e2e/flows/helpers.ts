// Flow helpers: a browser context per seeded account and a same-origin API
// client that sends what the web client sends (Origin + Idempotency-Key).
import { randomUUID } from "node:crypto";

import type { Browser, BrowserContext, Page } from "@playwright/test";
import type { SessionRole } from "../env";
import { BASE_URL, storageStateFor } from "../env";
import type { PageMonitor } from "../fixtures";
import { monitorPage, routeDemoCdn } from "../fixtures";

export interface Session {
	api: Api;
	context: BrowserContext;
	monitor: PageMonitor;
	page: Page;
}

export interface ApiResult<T> {
	body: T;
	headers: Record<string, string>;
	status: number;
}

export interface Api {
	get: <T = Record<string, unknown>>(path: string) => Promise<ApiResult<T>>;
	send: <T = Record<string, unknown>>(
		method: "POST" | "PUT" | "PATCH" | "DELETE",
		path: string,
		body?: unknown,
		opts?: { idempotencyKey?: string }
	) => Promise<ApiResult<T>>;
}

export async function openSession(
	browser: Browser,
	role: SessionRole
): Promise<Session> {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		storageState: storageStateFor(role),
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	const monitor = monitorPage(page);
	const { request } = context;
	const parse = async <T>(res: Awaited<ReturnType<typeof request.get>>) => ({
		body: (await res.json().catch(() => null)) as T,
		headers: res.headers(),
		status: res.status(),
	});
	const api: Api = {
		get: async (path) => parse(await request.get(path)),
		send: async (method, path, body, opts = {}) =>
			parse(
				await request.fetch(path, {
					data: body === undefined ? undefined : JSON.stringify(body),
					headers: {
						"content-type": "application/json",
						"idempotency-key": opts.idempotencyKey ?? randomUUID(),
						origin: BASE_URL,
					},
					method,
				})
			),
	};
	return { api, context, monitor, page };
}

export interface Me {
	balances: {
		credits: number;
		gems: number;
		luckycoins: number;
		tokens: number;
	};
	profile: { steamId: string };
	user: { id: string; name: string; role: string };
}

export async function me(api: Api): Promise<Me> {
	const res = await api.get<Me>("/api/core/me");
	if (res.status !== 200) {
		throw new Error(`/api/core/me → ${res.status}`);
	}
	return res.body;
}

/** Unique suffix so flows can be re-run against the same database. */
export const runId = () => Date.now().toString(36);
