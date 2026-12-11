// The requests and the verdicts of scripts/check-assets.ts: HEAD every file
// (GET when an origin refuses HEAD), several at a time, and hold each answer
// to 200 and the content type of its extension.

/** The content type each kind of asset file must be served with. */
export const ASSET_TYPES: Readonly<Record<string, string>> = {
	glb: "model/gltf-binary",
	json: "application/json",
	png: "image/png",
	webp: "image/webp",
};

export interface CheckResult {
	path: string;
	status: number;
	/** The Content-Type the origin sent, without parameters. */
	type: string;
}

const EXTENSION = /\.(?<ext>[a-z0-9]+)$/iu;
const ATTEMPTS = 3;

export const kindOf = (path: string) =>
	EXTENSION.exec(path)?.[1]?.toLowerCase() ?? "";

/** True when the answer is 200 with the type the file's extension needs. */
export function passes(result: CheckResult): boolean {
	const want = ASSET_TYPES[kindOf(result.path)];
	return result.status === 200 && want !== undefined && result.type === want;
}

const pause = (ms: number) =>
	new Promise<void>((done) => {
		setTimeout(done, ms);
	});

/** One answer for `path`, or null when it should be asked again. */
async function ask(
	origin: string,
	path: string,
	fetchImpl: typeof fetch
): Promise<CheckResult | null> {
	let answer = await fetchImpl(`${origin}${path}`, { method: "HEAD" });
	if (answer.status === 405) {
		answer = await fetchImpl(`${origin}${path}`);
		await answer.body?.cancel();
	}
	// A rate limit or a gateway hiccup is asked again, not counted.
	if (answer.status === 429 || answer.status >= 502) {
		return null;
	}
	const type = (answer.headers.get("content-type") ?? "").split(";")[0] ?? "";
	return { path, status: answer.status, type: type.trim().toLowerCase() };
}

async function check(
	origin: string,
	path: string,
	fetchImpl: typeof fetch,
	attempt = 1
): Promise<CheckResult> {
	const result = await ask(origin, path, fetchImpl).catch(() => null);
	if (result) {
		return result;
	}
	if (attempt >= ATTEMPTS) {
		return { path, status: 0, type: "" };
	}
	await pause(1000 * attempt);
	return check(origin, path, fetchImpl, attempt + 1);
}

/**
 * `fetchImpl` with its calls started at most `perSecond` a second (the live
 * site's edge blocks bursts: AGENTS.md keeps live checks near 5 a second).
 * Calls wait their turn in the order they were made.
 */
export function rateLimited(
	fetchImpl: typeof fetch,
	perSecond: number
): typeof fetch {
	const gap = 1000 / Math.max(perSecond, 0.001);
	let nextStart = 0;
	const limited = async (...args: Parameters<typeof fetch>) => {
		const now = Date.now();
		const start = Math.max(now, nextStart);
		nextStart = start + gap;
		if (start > now) {
			await pause(start - now);
		}
		return fetchImpl(...args);
	};
	return limited as typeof fetch;
}

/** Check every path, `concurrency` at a time, in the order given. */
export async function checkFiles(
	origin: string,
	paths: readonly string[],
	concurrency: number,
	fetchImpl: typeof fetch = fetch
): Promise<CheckResult[]> {
	const results: CheckResult[] = new Array(paths.length);
	let next = 0;
	const worker = async (): Promise<void> => {
		if (next >= paths.length) {
			return;
		}
		const at = next;
		next += 1;
		results[at] = await check(origin, paths[at] as string, fetchImpl);
		return worker();
	};
	await Promise.all(
		Array.from({ length: Math.max(1, concurrency) }, () => worker())
	);
	return results;
}

export interface AssetSummary {
	byKind: Record<string, { failed: number; ok: number }>;
	failures: CheckResult[];
	ok: number;
}

export function assetChecks(results: readonly CheckResult[]): AssetSummary {
	const byKind: AssetSummary["byKind"] = {};
	const failures: CheckResult[] = [];
	for (const result of results) {
		const kind = kindOf(result.path) || "other";
		byKind[kind] ??= { failed: 0, ok: 0 };
		if (passes(result)) {
			byKind[kind].ok += 1;
		} else {
			byKind[kind].failed += 1;
			failures.push(result);
		}
	}
	return { byKind, failures, ok: results.length - failures.length };
}
