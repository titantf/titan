// GitHub's REST API as the bug ticket filer uses it (#972, ./github-issues.ts):
// one repo, one token, JSON in and out, every failure an error without secrets.
import { ENV } from "../../env.server";

const API = "https://api.github.com";
export const ISSUES_REPO = "titantf/titan";
const FETCH_TIMEOUT_MS = 15_000;

export interface IssueDeps {
	fetch?: typeof fetch;
	now?: Date;
	/** owner/name (tests); ISSUES_REPO by default. */
	repo?: string;
	signal?: AbortSignal;
	/** GITHUB_ISSUES_TOKEN by default; unset = filing is off. */
	token?: string;
}

const tokenOf = (deps: IssueDeps) => deps.token ?? ENV.GITHUB_ISSUES_TOKEN;
const repoOf = (deps: IssueDeps) => deps.repo ?? ISSUES_REPO;

export const issueFilingEnabled = (deps: IssueDeps = {}): boolean =>
	Boolean(tokenOf(deps));

/** GitHub answered with an error (it did not take the post when 4xx). */
export class GithubError extends Error {
	readonly status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

/** POST with a body, GET without one. */
export async function github<T>(
	deps: IssueDeps,
	path: string,
	body?: Record<string, unknown>
): Promise<T> {
	const doFetch = deps.fetch ?? fetch;
	const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
	const res = await doFetch(`${API}/repos/${repoOf(deps)}${path}`, {
		body: body ? JSON.stringify(body) : undefined,
		headers: {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${tokenOf(deps)}`,
			"content-type": "application/json",
			"user-agent": "titan.tf",
			"x-github-api-version": "2022-11-28",
		},
		method: body ? "POST" : "GET",
		signal: deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout,
	});
	if (!res.ok) {
		// GitHub's message only (never the request, which holds the token).
		const detail = await res
			.json()
			.then((j) => (j as { message?: string } | null)?.message ?? "")
			.catch(() => "");
		const [where] = path.split("?");
		throw new GithubError(
			res.status,
			`GitHub ${res.status} on ${where} ${detail}`.trim()
		);
	}
	return (await res.json()) as T;
}
