/**
 * The crawl itself: expand each route's dynamic segments with real values,
 * fetch it (pages as HTML, API routes as JSON), time it and flag it. Pages
 * also get their main API call fetched and timed. The perf pass samples each
 * distinct API URL `tries` times, one round over all URLs at a time with at
 * least `spacingMs` between rounds, and reports p50 / p95.
 */
import { setTimeout as sleep } from "node:timers/promises";

import { type ApiRoute, paramsOf } from "./api-routes";
import { classifyApi, classifyPage, digestsOf } from "./classify";
import { type Evidence, evidenceOf, linksOf } from "./evidence";
import { Pacer, type Timed, timedGet } from "./http";
import type { PageRoute } from "./pages";
import {
	apiParamKind,
	fillPattern,
	findValue,
	KIND_SOURCES,
	PAGE_PARAM_KINDS,
} from "./seeds";
import { percentile, round } from "./stats";

export interface CrawlConfig {
	apiPerSecond: number;
	base: string;
	/** Session cookie header (signed-in run); never written anywhere. */
	cookie?: string;
	/** Fixed values per kind, over the ones read from the API. */
	seeds: Record<string, string>;
	timeoutMs: number;
	webPerSecond: number;
}

export interface PageTarget extends PageRoute {
	mainApi: string | null;
}

export interface PageResult {
	/** Request id, error code and body head of a failing main API answer. */
	api?: Evidence;
	apiFlags: string[];
	apiMs: number | null;
	apiStatus: number | null;
	/** Next error digests in the HTML (the `ref` the error page shows). */
	digests: string[];
	/** Request id, error code and text head of a failing page answer. */
	evidence?: Evidence;
	flags: string[];
	/** Pages (or sitemap.xml) linking to this one, for a 404 or switched-off page. */
	linkedFrom?: string[];
	mainApi: string | null;
	/** Why the route was not fetched (a segment without a value). */
	notTested?: string;
	route: string;
	status: number | null;
	ttfbMs: number | null;
	url: string | null;
}

/** 404s and switched-off pages that no live page may link to. */
const DEAD_ENDS = new Set([
	"404",
	"feature-off",
	"gated-404",
	"query-404",
	"staff-404",
]);
const isDeadEnd = (flag: string) => DEAD_ENDS.has(flag);

/** The flag a live link into a dead end adds (`linked-from:<n>` notes a plain 404). */
function linkedFlag(flags: string[], from: number): string {
	if (flags.includes("feature-off")) {
		return "linked-off-feature";
	}
	return flags.includes("404") ? `linked-from:${from}` : "linked-gated-page";
}

export interface ApiResult {
	/** Request id, error code and body head of a failing answer. */
	evidence?: Evidence;
	flags: string[];
	notTested?: string;
	p50: number | null;
	p95: number | null;
	path: string;
	samples: number[];
	status: number | null;
	url: string | null;
}

const BASE_SLASH = /\/$/;
/** Fills a param of a signed-in route crawled signed out (an ObjectId shape). */
export const AUTH_PLACEHOLDER = "000000000000000000000000";

export class Crawler {
	readonly #api: Pacer;
	readonly #web: Pacer;
	readonly #config: CrawlConfig;
	readonly #base: string;
	readonly #values = new Map<string, Promise<string | undefined>>();
	/** Why a kind has no value (no list source, signed in only, ...). */
	readonly missing = new Map<string, string>();
	/** Site path → the crawled pages whose HTML links to it. */
	readonly linkedFrom = new Map<string, Set<string>>();
	readonly #get: typeof timedGet;

	constructor(config: CrawlConfig, get: typeof timedGet = timedGet) {
		this.#config = config;
		this.#base = config.base.replace(BASE_SLASH, "");
		this.#api = new Pacer(config.apiPerSecond);
		this.#web = new Pacer(config.webPerSecond);
		this.#get = get;
	}

	/** GET an API path (paced at the API rate). */
	async api(path: string): Promise<Timed> {
		await this.#api.wait();
		return this.#get(`${this.#base}${path}`, {
			accept: "json",
			cookie: this.#config.cookie,
			timeoutMs: this.#config.timeoutMs,
		});
	}

	/** GET a page (paced at the web rate). */
	async page(path: string): Promise<Timed> {
		await this.#web.wait();
		return this.#get(`${this.#base}${path}`, {
			accept: "html",
			cookie: this.#config.cookie,
			timeoutMs: this.#config.timeoutMs,
		});
	}

	/** A real value of one kind, read once per run. */
	value(kind: string): Promise<string | undefined> {
		const fixed = this.#config.seeds[kind];
		if (fixed !== undefined) {
			return Promise.resolve(fixed);
		}
		let pending = this.#values.get(kind);
		if (!pending) {
			pending = this.#readValue(kind);
			this.#values.set(kind, pending);
		}
		return pending;
	}

	async #readValue(kind: string): Promise<string | undefined> {
		const source = KIND_SOURCES[kind];
		if (!source) {
			this.missing.set(kind, "no public list endpoint");
			return;
		}
		if (source.signedIn && !this.#config.cookie) {
			this.missing.set(kind, `signed in only (${source.from})`);
			return;
		}
		const from = await this.#fillFrom(source.from);
		if (!from) {
			this.missing.set(kind, `${source.from}: a value it needs is missing`);
			return;
		}
		const answer = await this.api(from);
		if (answer.status !== 200) {
			this.missing.set(kind, `${from} answered ${answer.status}`);
			return;
		}
		let value: string | undefined;
		try {
			value = findValue(JSON.parse(answer.body), source.keys);
		} catch {
			// not JSON: the kind stays without a value
		}
		if (value === undefined) {
			this.missing.set(
				kind,
				`${from} has no ${source.keys.join("/")} (empty list?)`
			);
		}
		return value;
	}

	/** A source path with `{kind}` holes filled (null when one has no value). */
	async #fillFrom(from: string): Promise<string | null> {
		const values = new Map<string, string>();
		for (const kind of paramsOf(from)) {
			const value = await this.value(kind);
			if (value !== undefined) {
				values.set(kind, value);
			}
		}
		return fillPattern(from, (kind) => values.get(kind));
	}

	/** Values for a list of (param, kind) pairs; missing kinds stay out. */
	async #valuesFor(
		kinds: [param: string, kind: string | undefined][]
	): Promise<Map<string, string>> {
		const values = new Map<string, string>();
		for (const [param, kind] of kinds) {
			if (!kind) {
				this.missing.set(`(unmapped) ${param}`, "no kind for this param");
			}
			const value = kind ? await this.value(kind) : undefined;
			if (value !== undefined) {
				values.set(param, value);
			}
		}
		return values;
	}

	async expandPage(target: PageTarget) {
		const kinds = PAGE_PARAM_KINDS[target.route] ?? {};
		const values = await this.#valuesFor(
			target.params.map((param) => [param, kinds[param]])
		);
		const url = fillPattern(target.route, (param) => values.get(param));
		const api = target.mainApi
			? fillPattern(target.mainApi, (param) => values.get(param))
			: null;
		return { api, url };
	}

	/**
	 * The URL of an API route: real values first, then the first value of a
	 * param's OpenAPI enum. A route that needs a session, crawled signed out,
	 * gets a placeholder for the rest: its 401 is the answer under test.
	 */
	async expandApi(route: ApiRoute): Promise<string | null> {
		const signedOutAuth = route.auth.length > 0 && !this.#config.cookie;
		const values = signedOutAuth
			? new Map<string, string>()
			: await this.#valuesFor(
					route.params
						.filter((param) => !route.enums[param])
						.map((param) => [param, apiParamKind(route.path, param)])
				);
		return fillPattern(
			route.path,
			(param) =>
				values.get(param) ??
				route.enums[param]?.[0] ??
				(signedOutAuth ? AUTH_PLACEHOLDER : undefined)
		);
	}

	async crawlPage(target: PageTarget): Promise<PageResult> {
		const { api, url } = await this.expandPage(target);
		const result: PageResult = {
			apiFlags: [],
			apiMs: null,
			apiStatus: null,
			digests: [],
			flags: [],
			mainApi: target.mainApi,
			route: target.route,
			status: null,
			ttfbMs: null,
			url,
		};
		if (!url) {
			result.notTested = `no value for ${target.params.join(", ")}`;
			return result;
		}
		const page = await this.page(url);
		result.status = page.status;
		result.ttfbMs = round(page.ttfbMs);
		result.flags = classifyPage({
			...page,
			gate: target.gate?.kind,
			prodGated: target.prodGated,
			route: target.route,
			signedIn: Boolean(this.#config.cookie),
		});
		result.digests = digestsOf(page.body);
		result.evidence = evidenceOf(page, result.flags);
		for (const link of linksOf(page.body)) {
			this.#linked(link, target.route);
		}
		if (api && !target.prodGated) {
			const answer = await this.api(api);
			result.apiStatus = answer.status;
			result.apiMs = round(answer.totalMs);
			result.apiFlags = classifyApi({ ...answer, ms: answer.totalMs });
			result.api = evidenceOf(answer, result.apiFlags);
		}
		// A page whose own read is a feature switched off answers 404 on purpose.
		if (
			result.flags.includes("404") &&
			result.apiFlags.some((flag) => flag.startsWith("gated:"))
		) {
			result.flags = result.flags.map((flag) =>
				flag === "404" ? "feature-off" : flag
			);
		}
		return result;
	}

	async crawlApi(route: ApiRoute): Promise<ApiResult> {
		const url = await this.expandApi(route);
		if (!url) {
			return {
				flags: [],
				notTested: `no value for ${route.params.join(", ")}`,
				p50: null,
				p95: null,
				path: route.path,
				samples: [],
				status: null,
				url,
			};
		}
		const answer = await this.api(url);
		const flags = classifyApi({ ...answer, ms: answer.totalMs });
		return {
			evidence: evidenceOf(answer, flags),
			flags,
			p50: round(answer.totalMs),
			p95: round(answer.totalMs),
			path: route.path,
			samples: [round(answer.totalMs)],
			status: answer.status,
			url,
		};
	}

	#linked(path: string, from: string) {
		let set = this.linkedFrom.get(path);
		if (!set) {
			set = new Set();
			this.linkedFrom.set(path, set);
		}
		set.add(from);
	}

	/** Record the site's sitemap as a linker ("sitemap.xml"). */
	async readSitemap(): Promise<void> {
		const answer = await this.page("/sitemap.xml");
		if (answer.status !== 200) {
			return;
		}
		for (const path of linksOf(answer.body, this.#base)) {
			this.#linked(path, "sitemap.xml");
		}
	}

	/**
	 * Pages answering 404, `feature-off` or a 404 by design that a crawled
	 * page or the sitemap links to: a live link into a dead, switched-off or
	 * gated page. Adds the failure flag `linked-off-feature` /
	 * `linked-gated-page`, or the note `linked-from:<n>` (the plain 404
	 * already fails).
	 */
	markLinkedDeadEnds(results: PageResult[]): void {
		for (const result of results) {
			if (!(result.url && result.flags.some(isDeadEnd))) {
				continue;
			}
			const from = [...(this.linkedFrom.get(result.url) ?? [])].filter(
				(route) => route !== result.route
			);
			if (from.length === 0) {
				continue;
			}
			result.linkedFrom = from.sort();
			result.flags.push(linkedFlag(result.flags, from.length));
		}
	}

	/** p50 / p95 of each URL over `tries` rounds, rounds `spacingMs` apart. */
	async perf(
		urls: string[],
		tries: number,
		spacingMs: number,
		onRound?: (round: number) => void
	): Promise<Map<string, { samples: number[]; statuses: number[] }>> {
		const byUrl = new Map(
			urls.map((url) => [
				url,
				{ samples: [] as number[], statuses: [] as number[] },
			])
		);
		for (let pass = 0; pass < tries; pass += 1) {
			const started = Date.now();
			for (const [url, entry] of byUrl) {
				const answer = await this.api(url);
				entry.samples.push(round(answer.totalMs));
				entry.statuses.push(answer.status);
			}
			onRound?.(pass + 1);
			const wait = spacingMs - (Date.now() - started);
			if (wait > 0 && pass < tries - 1) {
				await sleep(wait);
			}
		}
		return byUrl;
	}
}

export const summarise = (samples: number[]) => ({
	p50: round(percentile(samples, 50)),
	p95: round(percentile(samples, 95)),
});
