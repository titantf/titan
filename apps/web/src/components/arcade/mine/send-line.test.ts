import { expect, test } from "bun:test";

import { sendLine } from "./send-line";

/** A request that is answered by hand. */
function request() {
	let answer: () => void = () => undefined;
	const done = new Promise<void>((resolve) => {
		answer = resolve;
	});
	return { answer: () => answer(), done };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("the last hits go out while a request is under way", async () => {
	const line = sendLine();
	const dig = request();
	const last = request();
	const log: string[] = [];
	const sent = line.after(() => {
		log.push("dig");
		return dig.done;
	});
	await settle();
	const leaving = line.now(() => {
		log.push("last");
		return last.done;
	});
	expect(log).toEqual(["dig", "last"]);

	// What comes next waits for both.
	const read = line.after(() => {
		log.push("read");
		return Promise.resolve();
	});
	dig.answer();
	await sent;
	await settle();
	expect(log).toEqual(["dig", "last"]);
	last.answer();
	await leaving;
	await read;
	expect(log).toEqual(["dig", "last", "read"]);
});

test("a failed request does not stop the line", async () => {
	const line = sendLine();
	const fail = () => Promise.reject(new Error("no"));
	await expect(line.after(fail)).rejects.toThrow("no");
	await expect(line.now(fail)).rejects.toThrow("no");
	expect(await line.after(() => Promise.resolve(1))).toBe(1);
});
