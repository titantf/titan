// scripts/ci/commit-status.ts with a fake fetch: nothing is sent to GitHub.
import { describe, expect, test } from "bun:test";
import type { FetchLike, StatusRequest } from "./commit-status";
import {
	MAX_DESCRIPTION,
	parseRemote,
	postStatus,
	resolveRepo,
	resolveToken,
} from "./commit-status";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const TOKEN = "fake-fake-fake-fake";
const REQUEST: StatusRequest = {
	context: "ci/light",
	description: "17/17 steps passed in 4m02s",
	repo: "owner/repo",
	sha: SHA,
	state: "success",
};

function recorder(status = 201, answer = "{}") {
	const calls: { init: Parameters<FetchLike>[1]; url: string }[] = [];
	const fetch: FetchLike = (url, init) => {
		calls.push({ init, url });
		return Promise.resolve({
			ok: status < 300,
			status,
			text: () => Promise.resolve(answer),
		});
	};
	return { calls, fetch };
}

describe("repository and token", () => {
	test("parses https, ssh and scp style GitHub remotes", () => {
		for (const url of [
			"https://github.com/owner/repo.git",
			"https://github.com/owner/repo",
			"git@github.com:owner/repo.git",
			"ssh://git@github.com/owner/repo.git\n",
		]) {
			expect(parseRemote(url), url).toBe("owner/repo");
		}
		expect(parseRemote("https://gitlab.com/owner/repo.git")).toBeNull();
	});

	test("GITHUB_REPOSITORY wins over the origin remote", () => {
		const origin = () => "git@github.com:other/remote.git";
		expect(resolveRepo({ GITHUB_REPOSITORY: "owner/repo" }, origin)).toBe(
			"owner/repo"
		);
		expect(resolveRepo({}, origin)).toBe("other/remote");
		expect(resolveRepo({}, () => null)).toBeNull();
		expect(resolveRepo({ GITHUB_REPOSITORY: "not a repo" }, origin)).toBeNull();
	});

	test("GITHUB_TOKEN wins over `gh auth token`", () => {
		let asked = false;
		const gh = () => {
			asked = true;
			return "from-gh\n";
		};
		expect(resolveToken({ GITHUB_TOKEN: "from-env" }, gh)).toBe("from-env");
		expect(asked).toBe(false);
		expect(resolveToken({}, gh)).toBe("from-gh");
		expect(resolveToken({ GITHUB_TOKEN: " " }, () => null)).toBeNull();
	});
});

describe("postStatus", () => {
	test("POSTs state, context, description and target URL to the statuses API", async () => {
		const { calls, fetch } = recorder();
		const lines: string[] = [];
		await postStatus(
			{ ...REQUEST, targetUrl: "https://example.test/run/1" },
			{ fetch, log: (line) => lines.push(line), token: TOKEN }
		);
		expect(calls).toHaveLength(1);
		const [call] = calls;
		expect(call?.url).toBe(
			`https://api.github.com/repos/owner/repo/statuses/${SHA}`
		);
		expect(call?.init.method).toBe("POST");
		expect(call?.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
		expect(JSON.parse(call?.init.body ?? "")).toEqual({
			context: "ci/light",
			description: "17/17 steps passed in 4m02s",
			state: "success",
			target_url: "https://example.test/run/1",
		});
		expect(lines.join("\n")).not.toContain(TOKEN);
	});

	test("the dry run prints the request, sends nothing and hides the token", async () => {
		const { calls, fetch } = recorder();
		const lines: string[] = [];
		await postStatus(REQUEST, {
			dryRun: true,
			fetch,
			log: (line) => lines.push(line),
			token: TOKEN,
		});
		expect(calls).toHaveLength(0);
		const out = lines.join("\n");
		expect(out).toContain(
			`POST https://api.github.com/repos/owner/repo/statuses/${SHA}`
		);
		expect(out).toContain('"state":"success"');
		expect(out).toContain("Bearer <hidden>");
		expect(out).not.toContain(TOKEN);
	});

	test("a GitHub error is thrown without the token, even if echoed back", async () => {
		const { fetch } = recorder(401, `bad credentials ${TOKEN}`);
		const error = await postStatus(REQUEST, {
			fetch,
			log: () => undefined,
			token: TOKEN,
		}).catch((e: Error) => e);
		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toContain("401");
		expect((error as Error).message).not.toContain(TOKEN);
	});

	test("refuses a missing token, a short sha, a bad state or an http target", async () => {
		const { calls, fetch } = recorder();
		const opts = { fetch, log: () => undefined, token: TOKEN };
		await expect(postStatus(REQUEST, { ...opts, token: null })).rejects.toThrow(
			"no token"
		);
		await expect(
			postStatus({ ...REQUEST, sha: "abc123" }, opts)
		).rejects.toThrow("commit sha");
		await expect(
			postStatus({ ...REQUEST, state: "green" as never }, opts)
		).rejects.toThrow("state must be one of");
		await expect(
			postStatus({ ...REQUEST, targetUrl: "http://example.test" }, opts)
		).rejects.toThrow("https");
		expect(calls).toHaveLength(0);
	});

	test("long descriptions are cut to GitHub's limit", async () => {
		const { calls, fetch } = recorder();
		await postStatus(
			{ ...REQUEST, description: "x".repeat(300) },
			{ fetch, log: () => undefined, token: TOKEN }
		);
		const body = JSON.parse(calls[0]?.init.body ?? "");
		expect(body.description).toHaveLength(MAX_DESCRIPTION);
		expect(body.description.endsWith("...")).toBe(true);
	});
});
