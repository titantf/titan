#!/usr/bin/env bun
/**
 * Posts a commit status to GitHub (docs/ops/ci.md "Commit statuses"):
 *   POST /repos/{owner}/{repo}/statuses/{sha}
 *
 *   bun scripts/ci/commit-status.ts --state success --context ci/light \
 *     --description "16/16 steps passed" [--sha <sha>] [--target-url <url>] [--dry-run]
 *
 * The token comes from GITHUB_TOKEN, else from `gh auth token` when the
 * GitHub CLI is installed; the repository from GITHUB_REPOSITORY (owner/repo),
 * else from the `origin` remote. The token is never printed, not even in a
 * dry run. `bun run ci --report` uses this module (scripts/ci/check.ts).
 * Tested by scripts/ci/commit-status.test.ts with a fake fetch.
 */
import { spawnSync } from "bun";

export const STATES = ["error", "failure", "pending", "success"] as const;
export type StatusState = (typeof STATES)[number];

export interface StatusRequest {
	context: string;
	description: string;
	repo: string;
	sha: string;
	state: StatusState;
	targetUrl?: string;
}

export type FetchLike = (
	url: string,
	init: { body: string; headers: Record<string, string>; method: string }
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

const API = "https://api.github.com";
const SHA = /^[0-9a-f]{40}$/u;
const REPO = /^[\w.-]+\/[\w.-]+$/u;
const REMOTE =
	/github\.com[:/](?<owner>[\w.-]+)\/(?<repo>[\w.-]+?)(?:\.git)?\/?$/u;
/** GitHub rejects longer descriptions. */
export const MAX_DESCRIPTION = 140;

/** `owner/repo` from a GitHub remote URL (https, ssh or scp style), else null. */
export function parseRemote(url: string): string | null {
	const match = REMOTE.exec(url.trim());
	return match ? `${match[1]}/${match[2]}` : null;
}

/** GITHUB_REPOSITORY, else the `origin` remote. */
export function resolveRepo(
	env: Record<string, string | undefined>,
	originUrl: () => string | null
): string | null {
	const fromEnv = env.GITHUB_REPOSITORY?.trim();
	if (fromEnv) {
		return REPO.test(fromEnv) ? fromEnv : null;
	}
	const url = originUrl();
	return url ? parseRemote(url) : null;
}

/** GITHUB_TOKEN, else `gh auth token`. */
export function resolveToken(
	env: Record<string, string | undefined>,
	readGhToken: () => string | null
): string | null {
	const fromEnv = env.GITHUB_TOKEN?.trim();
	if (fromEnv) {
		return fromEnv;
	}
	return readGhToken()?.trim() || null;
}

export function validate(request: StatusRequest): string[] {
	const errors: string[] = [];
	if (!REPO.test(request.repo)) {
		errors.push(`repository "${request.repo}" is not owner/repo`);
	}
	if (!SHA.test(request.sha)) {
		errors.push(`"${request.sha}" is not a full 40-character commit sha`);
	}
	if (!STATES.includes(request.state)) {
		errors.push(`state must be one of ${STATES.join(", ")}`);
	}
	if (!request.context) {
		errors.push("context is required");
	}
	if (request.targetUrl && !request.targetUrl.startsWith("https://")) {
		errors.push("target URL must be https");
	}
	return errors;
}

export function statusUrl(request: StatusRequest): string {
	return `${API}/repos/${request.repo}/statuses/${request.sha}`;
}

export function statusBody(request: StatusRequest): Record<string, string> {
	const description =
		request.description.length > MAX_DESCRIPTION
			? `${request.description.slice(0, MAX_DESCRIPTION - 3)}...`
			: request.description;
	return {
		context: request.context,
		description,
		state: request.state,
		...(request.targetUrl ? { target_url: request.targetUrl } : {}),
	};
}

export interface PostOptions {
	dryRun?: boolean;
	fetch?: FetchLike;
	log?: (line: string) => void;
	token: string | null;
}

/**
 * Sends the status (or prints it with `dryRun`). Throws with a message that
 * never contains the token.
 */
export async function postStatus(
	request: StatusRequest,
	options: PostOptions
): Promise<void> {
	const log = options.log ?? console.log;
	const errors = validate(request);
	if (errors.length > 0) {
		throw new Error(`commit status: ${errors.join("; ")}`);
	}
	const url = statusUrl(request);
	const body = JSON.stringify(statusBody(request));
	if (options.dryRun) {
		log(`[dry run] POST ${url}`);
		log(
			`[dry run] Authorization: ${options.token ? "Bearer <hidden>" : "(no token found)"}`
		);
		log(`[dry run] ${body}`);
		return;
	}
	if (!options.token) {
		throw new Error(
			"commit status: no token (set GITHUB_TOKEN or sign in with `gh auth login`)"
		);
	}
	const send = options.fetch ?? (fetch as unknown as FetchLike);
	const response = await send(url, {
		body,
		headers: {
			Accept: "application/vnd.github+json",
			Authorization: `Bearer ${options.token}`,
			"Content-Type": "application/json",
			"X-GitHub-Api-Version": "2022-11-28",
		},
		method: "POST",
	});
	if (!response.ok) {
		const text = (await response.text()).split(options.token).join("<hidden>");
		throw new Error(
			`commit status: GitHub answered ${response.status} for ${request.context}: ${text.slice(0, 300)}`
		);
	}
	log(
		`commit status ${request.context}=${request.state} on ${request.sha.slice(0, 12)}`
	);
}

function run(cmd: string[]): string | null {
	try {
		const out = spawnSync(cmd, { stderr: "ignore", stdout: "pipe" });
		return out.exitCode === 0 ? out.stdout.toString().trim() : null;
	} catch {
		// Command not installed.
		return null;
	}
}

export const gitOrigin = () => run(["git", "remote", "get-url", "origin"]);
export const ghToken = () => run(["gh", "auth", "token"]);
export const gitHead = () => run(["git", "rev-parse", "HEAD"]);

function flag(args: string[], name: string): string | undefined {
	const index = args.indexOf(name);
	if (index !== -1) {
		return args[index + 1];
	}
	const inline = args.find((arg) => arg.startsWith(`${name}=`));
	return inline?.slice(name.length + 1);
}

async function main(args: string[]): Promise<number> {
	const repo = resolveRepo(process.env, gitOrigin);
	if (!repo) {
		console.error(
			"commit status: no repository (set GITHUB_REPOSITORY=owner/repo or add a GitHub `origin` remote)"
		);
		return 2;
	}
	const request: StatusRequest = {
		context: flag(args, "--context") ?? "",
		description: flag(args, "--description") ?? "",
		repo,
		sha: flag(args, "--sha") ?? gitHead() ?? "",
		state: (flag(args, "--state") ?? "") as StatusState,
		targetUrl: flag(args, "--target-url"),
	};
	try {
		await postStatus(request, {
			dryRun: args.includes("--dry-run"),
			token: resolveToken(process.env, ghToken),
		});
		return 0;
	} catch (error) {
		console.error((error as Error).message);
		return 1;
	}
}

if (import.meta.main) {
	process.exit(await main(process.argv.slice(2)));
}
