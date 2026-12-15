/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { ApiError, parseApiResponse } from "@hype/contracts/http-client";

import {
	API_DOWN_CODE,
	API_DOWN_DIGEST,
	ApiUnavailableError,
	asApiDown,
	isApiDownError,
	isApiUnreachable,
	isGatewayFailure,
	networkFailure,
} from "./api-down";

/** What undici's fetch throws when the API host does not resolve (the 8 Dec import). */
const eaiAgain = () =>
	new TypeError("fetch failed", {
		cause: Object.assign(new Error("getaddrinfo EAI_AGAIN api"), {
			code: "EAI_AGAIN",
		}),
	});

const responseError = async (
	status: number,
	body: string,
	contentType = "text/html"
): Promise<unknown> => {
	try {
		await parseApiResponse(
			new Response(body, { headers: { "content-type": contentType }, status })
		);
	} catch (error) {
		return error;
	}
	throw new Error("expected a throw");
};

/** undici's fetch failure with a system error code as its cause. */
const undiciFailure = (code: string) =>
	new TypeError("fetch failed", {
		cause: Object.assign(new Error(`connect ${code}`), { code }),
	});

describe("networkFailure", () => {
	test.each([
		"EAI_AGAIN",
		"ECONNREFUSED",
		"ENOTFOUND",
		"ECONNRESET",
		"ETIMEDOUT",
		"UND_ERR_CONNECT_TIMEOUT",
	])("%s from undici's fetch", (code) => {
		expect(networkFailure(undiciFailure(code))).toBe(code);
		expect(isApiUnreachable(undiciFailure(code))).toBe(true);
	});

	test("the 8 Dec import's DNS failure", () => {
		expect(networkFailure(eaiAgain())).toBe("EAI_AGAIN");
	});

	test("Bun's fetch and a bare fetch failure", () => {
		expect(
			networkFailure(
				Object.assign(new Error("Unable to connect."), {
					code: "ConnectionRefused",
				})
			)
		).toBe("ConnectionRefused");
		expect(networkFailure(new TypeError("fetch failed"))).toBe("fetch failed");
		expect(networkFailure(new TypeError("Failed to fetch"))).toBe(
			"fetch failed"
		);
		expect(
			networkFailure(
				new TypeError("NetworkError when attempting to fetch resource.")
			)
		).toBe("fetch failed");
		expect(networkFailure(new TypeError("Load failed"))).toBe("fetch failed");
	});

	test("a fetch timeout or abort", () => {
		expect(networkFailure(new DOMException("timed out", "TimeoutError"))).toBe(
			"TimeoutError"
		);
		expect(networkFailure(new DOMException("aborted", "AbortError"))).toBe(
			"AbortError"
		);
		const timedOut = new TypeError("fetch failed", {
			cause: new DOMException("timed out", "TimeoutError"),
		});
		expect(networkFailure(timedOut)).toBe("TimeoutError");
		const clientTimeout = Object.assign(new Error("Request timed out"), {
			name: "RequestTimeoutError",
		});
		expect(networkFailure(clientTimeout)).toBe("RequestTimeoutError");
	});

	test("bugs are not network failures", () => {
		expect(
			networkFailure(new TypeError("x.createdAt is undefined"))
		).toBeNull();
		expect(networkFailure(new Error("boom"))).toBeNull();
		expect(networkFailure("fetch failed")).toBeNull();
		expect(networkFailure(null)).toBeNull();
	});
});

describe("isGatewayFailure", () => {
	test("a gateway's own 502/503/504/52x page", () => {
		for (const status of [502, 503, 504, 520, 521, 522, 523, 524]) {
			expect(isGatewayFailure(status, `HTTP_${status}`)).toBe(true);
		}
	});

	test("the API's own 503s are answers of a running API", () => {
		for (const code of [
			"BOT_API_DISABLED",
			"OUTCOME_UNKNOWN",
			"TRANSACTION_CONFLICT",
			"BOT_OFFLINE",
		]) {
			expect(isGatewayFailure(503, code)).toBe(false);
		}
		expect(isGatewayFailure(500, "INTERNAL_ERROR")).toBe(false);
		expect(isGatewayFailure(404, "HTTP_404")).toBe(false);
	});

	test("Next's /api rewrite answers a plain 500 when the API is unreachable", () => {
		expect(isGatewayFailure(500, "HTTP_500")).toBe(true);
	});

	test("the web's maintenance and API-down answers", () => {
		expect(isGatewayFailure(503, "MAINTENANCE")).toBe(true);
		expect(isGatewayFailure(503, API_DOWN_CODE)).toBe(true);
	});
});

describe("asApiDown (the server fetch helper)", () => {
	test("a DNS failure becomes an ApiUnavailableError with the fixed digest", () => {
		const down = asApiDown(eaiAgain(), "/api/forum/categories");
		expect(down).toBeInstanceOf(ApiUnavailableError);
		expect(down).toBeInstanceOf(ApiError);
		const error = down as ApiUnavailableError;
		expect(error.digest).toBe(API_DOWN_DIGEST);
		expect(error.status).toBe(503);
		expect(error.code).toBe(API_DOWN_CODE);
		expect(error.message).toBe(
			"API unavailable for /api/forum/categories (EAI_AGAIN)"
		);
	});

	test("a gateway 502 page becomes one, keeping its status", async () => {
		const down = asApiDown(
			await responseError(502, "<html>Bad gateway</html>"),
			"/api/market/browse"
		) as ApiUnavailableError;
		expect(down).toBeInstanceOf(ApiUnavailableError);
		expect(down.status).toBe(502);
		expect(down.digest).toBe(API_DOWN_DIGEST);
	});

	test("real API errors and bugs pass unchanged", async () => {
		const gated = await responseError(
			503,
			JSON.stringify({ error: { code: "BOT_API_DISABLED", message: "off" } }),
			"application/json"
		);
		expect(asApiDown(gated)).toBe(gated);
		const internal = await responseError(
			500,
			JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "x" } }),
			"application/json"
		);
		expect(asApiDown(internal)).toBe(internal);
		const bug = new TypeError("x.createdAt is undefined");
		expect(asApiDown(bug)).toBe(bug);
	});
});

describe("isApiDownError (the error boundary)", () => {
	test("the server's digest, as Next hands it to the client in production", () => {
		const masked = Object.assign(
			new Error("An error occurred in the Server Components render."),
			{ digest: API_DOWN_DIGEST }
		);
		expect(isApiDownError(masked)).toBe(true);
	});

	test("a browser call answered by a gateway or the proxy's 503", async () => {
		expect(isApiDownError(await responseError(504, "timeout"))).toBe(true);
		expect(
			isApiDownError(
				await responseError(
					503,
					JSON.stringify({ error: { code: API_DOWN_CODE, message: "x" } }),
					"application/json"
				)
			)
		).toBe(true);
	});

	test("a real bug keeps the generic screen with its ref", () => {
		expect(
			isApiDownError(Object.assign(new Error("x"), { digest: "1181199166" }))
		).toBe(false);
		expect(isApiDownError(new ApiError(500, "INTERNAL_ERROR", "x"))).toBe(
			false
		);
		expect(isApiDownError(new ApiError(503, "BOT_API_DISABLED", "x"))).toBe(
			false
		);
		expect(isApiDownError(null)).toBe(false);
	});
});

describe("isApiUnreachable (the one detector)", () => {
	test("gateway 502, 503 and 504 pages that are not the API's JSON", async () => {
		const errors = await Promise.all(
			[502, 503, 504].map((status) =>
				responseError(status, "<html>gateway</html>")
			)
		);
		for (const error of errors) {
			expect(isApiUnreachable(error)).toBe(true);
		}
	});

	test("a real 500 from the API (its JSON error) stays a real error", async () => {
		const internal = await responseError(
			500,
			JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "x" } }),
			"application/json"
		);
		expect(isApiUnreachable(internal)).toBe(false);
		expect(asApiDown(internal)).toBe(internal);
	});

	test("the boundaries' name is the same function", () => {
		expect(isApiDownError).toBe(isApiUnreachable);
	});

	test("every detected kind becomes an ApiUnavailableError on the server", () => {
		for (const error of [
			undiciFailure("ECONNRESET"),
			new DOMException("aborted", "AbortError"),
			new DOMException("timed out", "TimeoutError"),
		]) {
			const down = asApiDown(error, "/api/x") as ApiUnavailableError;
			expect(down).toBeInstanceOf(ApiUnavailableError);
			expect(down.digest).toBe(API_DOWN_DIGEST);
		}
	});
});
