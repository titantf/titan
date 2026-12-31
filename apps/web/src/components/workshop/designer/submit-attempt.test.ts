import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import { createAttemptKeys } from "@/lib/attempt-keys";
import { attemptFor } from "@/lib/kept-attempt";

import { INITIAL_DESIGN } from "./designer-state";
import {
	alreadySubmittedId,
	attemptPayload,
	createLastUpload,
	sendSubmission,
} from "./submit-attempt";

const TRY = "try-1";
const refused = (status: number, code: string, details?: unknown) =>
	new ApiError(status, code, code, details);

/** A server that answers `answers` in turn and keeps what it was sent. */
function server(...answers: (Error | { id: string })[]) {
	const sent: { attemptId: string; key: string; title: string }[] = [];
	const post = (body: unknown, key: string) => {
		const { attemptId, title } = body as { attemptId: string; title: string };
		sent.push({ attemptId, key, title });
		const answer = answers[sent.length - 1];
		return answer instanceof Error || !answer
			? Promise.reject(answer ?? new Error("not expected"))
			: Promise.resolve(answer);
	};
	return { post, sent };
}

function keys() {
	let n = 0;
	return createAttemptKeys(() => {
		n += 1;
		return `key-${n}`;
	});
}

describe("sendSubmission", () => {
	test("a retry after a network error is the same request", async () => {
		const store = keys();
		const { post, sent } = server(new TypeError("fetch failed"), { id: "a" });
		const send = () => sendSubmission(store, TRY, { title: "One" }, post);
		await expect(send()).rejects.toThrow("fetch failed");
		expect(await send()).toEqual({ already: false, id: "a" });
		expect(sent[1]).toEqual(sent[0] as (typeof sent)[number]);
	});

	test("a corrected title keeps the attempt and finds the first try", async () => {
		const store = keys();
		const { post, sent } = server(
			new TypeError("fetch failed"),
			refused(409, "ALREADY_SUBMITTED", { id: "a" })
		);
		await expect(
			sendSubmission(store, TRY, { title: "One" }, post)
		).rejects.toThrow("fetch failed");
		expect(await sendSubmission(store, TRY, { title: "Two" }, post)).toEqual({
			already: true,
			id: "a",
		});
		expect(sent[1]?.attemptId).toBe(sent[0]?.attemptId as string);
		expect(sent[1]?.key).not.toBe(sent[0]?.key as string);
	});

	test("a refusal keeps the attempt: an earlier try may have been saved", async () => {
		const store = keys();
		const { post, sent } = server(refused(422, "VALIDATION_ERROR"), {
			id: "a",
		});
		const send = () => sendSubmission(store, TRY, { title: "One" }, post);
		await expect(send()).rejects.toThrow("VALIDATION_ERROR");
		await send();
		expect(sent[1]?.attemptId).toBe(sent[0]?.attemptId as string);
		expect(sent[1]?.key).not.toBe(sent[0]?.key as string);
	});

	test("an answer the server did not keep is asked for once more", async () => {
		const { post, sent } = server(
			refused(409, "IDEMPOTENT_REPLAY_UNAVAILABLE"),
			refused(409, "ALREADY_SUBMITTED", { id: "a" })
		);
		expect(await sendSubmission(keys(), TRY, { title: "One" }, post)).toEqual({
			already: true,
			id: "a",
		});
		expect(sent).toHaveLength(2);
	});

	test("after a refresh the kept attempt finds the first try", async () => {
		const { post, sent } = server(
			new TypeError("fetch failed"),
			refused(409, "ALREADY_SUBMITTED", { id: "a" })
		);
		await expect(sendSubmission(keys(), TRY, {}, post)).rejects.toThrow();
		expect(await sendSubmission(keys(), TRY, {}, post)).toEqual({
			already: true,
			id: "a",
		});
		expect(sent.map((one) => one.attemptId)).toEqual([TRY, TRY]);
	});
});

test("alreadySubmittedId reads only that refusal", () => {
	expect(
		alreadySubmittedId(refused(409, "ALREADY_SUBMITTED", { id: "a" }))
	).toBe("a");
	expect(alreadySubmittedId(refused(409, "ALREADY_SUBMITTED"))).toBeNull();
	expect(alreadySubmittedId(refused(409, "CONFLICT", { id: "a" }))).toBeNull();
	expect(alreadySubmittedId(new Error("ALREADY_SUBMITTED"))).toBeNull();
});

describe("attemptPayload", () => {
	const state = { ...INITIAL_DESIGN, kindId: "death-cry" as const };
	const first = { id: "upload-1", sha256: "aa" };
	const sent = attemptFor(null, attemptPayload(state, "Quack", first));

	test("the same sound sent up again after a refresh is the same attempt", () => {
		const again = { id: "upload-2", sha256: "aa" };
		expect(attemptFor(sent, attemptPayload(state, "Quack", again)).key).toBe(
			sent.key
		);
	});

	test("another sound or another name is another attempt", () => {
		const other = { id: "upload-1", sha256: "bb" };
		for (const next of [
			attemptPayload(state, "Quack", other),
			attemptPayload(state, "Honk", first),
		]) {
			expect(attemptFor(sent, next).key).not.toBe(sent.key);
		}
	});
});

describe("createLastUpload", () => {
	const bytes = (...values: number[]) => new Uint8Array(values);

	test("the same file is sent once, another file or scope again", async () => {
		const last = createLastUpload<number>();
		let sent = 0;
		const upload = () => {
			sent += 1;
			return Promise.resolve(sent);
		};
		expect(await last.send("kill", bytes(1, 2), upload)).toBe(1);
		expect(await last.send("kill", bytes(1, 2), upload)).toBe(1);
		expect(await last.send("kill", bytes(1, 3), upload)).toBe(2);
		expect(await last.send("join", bytes(1, 3), upload)).toBe(3);
		last.forget();
		expect(await last.send("join", bytes(1, 3), upload)).toBe(4);
	});

	test("a failed upload is not remembered", async () => {
		const last = createLastUpload<number>();
		await expect(
			last.send("kill", bytes(1), () => Promise.reject(new Error("offline")))
		).rejects.toThrow("offline");
		expect(await last.send("kill", bytes(1), () => Promise.resolve(7))).toBe(7);
	});
});
