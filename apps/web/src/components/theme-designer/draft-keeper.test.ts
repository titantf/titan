/// <reference types="bun" />
// Keeping a draft on the server (#1783): one request at a time, the newest
// look last, tried again after a failure.
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import { SITE_COLORS } from "./design-model";
import {
	type DraftBody,
	DraftKeeper,
	type DraftState,
	KEEP_AFTER_MS,
	RETRY_AFTER_MS,
} from "./draft-keeper";

const body = (name: string): DraftBody => ({
	look: {
		...SITE_COLORS,
		motion: "none",
		pieces: {},
		scene: { id: "2fort", kind: "ready" },
	},
	name,
});

/** Lets the answers under way arrive. */
async function settled() {
	for (let i = 0; i < 10; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one turn after another.
		await Promise.resolve();
	}
}

/** A server that writes down what it was sent. */
function server({ retry = true } = {}) {
	const sent: string[] = [];
	const states: DraftState[] = [];
	const refused: unknown[] = [];
	const failures: Error[] = [];
	const answer = (line: string, id: string) => {
		sent.push(line);
		const failure = failures.shift();
		return failure ? Promise.reject(failure) : Promise.resolve({ id });
	};
	const port = {
		create: ({ name }: DraftBody, last: boolean) =>
			answer(`create ${name}${last ? " last" : ""}`, "new"),
		keep: (id: string, { name }: DraftBody, last: boolean) =>
			answer(`keep ${id} ${name}${last ? " last" : ""}`, id),
		onKept: () => undefined,
		onRefused: (error: unknown) => refused.push(error),
		onState: (state: DraftState) => states.push(state),
		retry: () => retry,
	};
	return { failures, port, refused, sent, states };
}

beforeEach(() => {
	jest.useFakeTimers();
});
afterEach(() => {
	jest.useRealTimers();
});

describe("the draft keeper", () => {
	test("sends only the newest look, a second after the last change", async () => {
		const { port, sent, states } = server();
		const keeper = new DraftKeeper("a", port);
		keeper.change(body("one"));
		jest.advanceTimersByTime(KEEP_AFTER_MS - 1);
		keeper.change(body("two"));
		jest.advanceTimersByTime(KEEP_AFTER_MS - 1);
		expect(sent).toEqual([]);
		jest.advanceTimersByTime(1);
		await settled();
		expect(sent).toEqual(["keep a two"]);
		expect(states.at(-1)).toBe("kept");
	});

	test("a new design is made once, then kept under its id", async () => {
		const { port, sent } = server();
		const keeper = new DraftKeeper(null, port);
		keeper.change(body("one"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		// Changed while the first request is under way.
		keeper.change(body("two"));
		await settled();
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		expect(sent).toEqual(["create one", "keep new two"]);
	});

	test("tries again after a failure", async () => {
		const { failures, port, sent, states } = server();
		failures.push(new Error("offline"));
		const keeper = new DraftKeeper("a", port);
		keeper.change(body("one"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		expect(states.at(-1)).toBe("failed");
		jest.advanceTimersByTime(RETRY_AFTER_MS);
		await settled();
		expect(sent).toEqual(["keep a one", "keep a one"]);
		expect(states.at(-1)).toBe("kept");
	});

	test("a lost first answer does not make a second design (#6749)", async () => {
		const { failures, port, sent, states } = server();
		failures.push(new Error("offline"));
		const keeper = new DraftKeeper(null, port);
		keeper.change(body("one"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		keeper.change(body("two"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		// The same request again, which the server knows, then the newest look.
		expect(sent).toEqual(["create one", "create one"]);
		expect(states.at(-1)).toBe("waiting");
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		expect(sent).toEqual(["create one", "create one", "keep new two"]);
		expect(states.at(-1)).toBe("kept");
	});

	test("a save after a lost first answer makes the same design", async () => {
		const { failures, port, sent } = server();
		failures.push(new Error("offline"));
		const keeper = new DraftKeeper(null, port);
		keeper.change(body("one"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		expect(await keeper.settle()).toBeNull();
		expect((await keeper.make(body("two"))).id).toBe("new");
		expect(sent).toEqual(["create one", "create one"]);
	});

	test("a refused first look is not sent again", async () => {
		const { failures, port, sent } = server({ retry: false });
		failures.push(new Error("that name is not allowed"));
		const keeper = new DraftKeeper(null, port);
		keeper.change(body("one"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		keeper.change(body("two"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		expect(sent).toEqual(["create one", "create two"]);
	});

	test("does not send a refused draft twice", async () => {
		const { failures, port, refused, sent, states } = server({ retry: false });
		failures.push(new Error("no Titan+"));
		const keeper = new DraftKeeper("a", port);
		keeper.change(body("one"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		await settled();
		jest.advanceTimersByTime(RETRY_AFTER_MS * 2);
		await settled();
		expect(sent).toHaveLength(1);
		expect(refused).toHaveLength(1);
		expect(states.at(-1)).toBe("refused");
	});

	test("closing sends what is left at once", async () => {
		const { port, sent } = server();
		const keeper = new DraftKeeper("a", port);
		keeper.change(body("one"));
		keeper.close();
		await settled();
		expect(sent).toEqual(["keep a one last"]);
	});

	test("a save waits for the request under way and gets the id", async () => {
		const { port, sent } = server();
		const keeper = new DraftKeeper(null, port);
		keeper.change(body("one"));
		jest.advanceTimersByTime(KEEP_AFTER_MS);
		keeper.change(body("two"));
		expect(await keeper.settle()).toBe("new");
		jest.advanceTimersByTime(RETRY_AFTER_MS);
		await settled();
		// The save itself carries the second look.
		expect(sent).toEqual(["create one"]);
	});
});
