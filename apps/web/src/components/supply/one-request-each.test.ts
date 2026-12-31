/// <reference types="bun" />
import { expect, test } from "bun:test";

import { oneRequestEach } from "./one-request-each";

test("a second press sends nothing, another offer does not wait", async () => {
	const sent: string[] = [];
	const seen: string[][] = [];
	const send = oneRequestEach((out) => seen.push([...out]));
	const first = Promise.withResolvers<void>();
	const request = (id: string, answer: Promise<unknown>) => () => {
		sent.push(id);
		return answer;
	};

	const one = send("a", request("a", first.promise));
	await send("a", request("a", Promise.resolve()));
	expect(sent).toEqual(["a"]);

	await send("b", request("b", Promise.resolve()));
	expect(sent).toEqual(["a", "b"]);
	expect(seen.at(-1)).toEqual(["a"]);

	first.resolve();
	await one;
	expect(seen.at(-1)).toEqual([]);
});

test("a refused request can be sent again", async () => {
	let sent = 0;
	const send = oneRequestEach(() => undefined);
	const request = () => {
		sent += 1;
		return Promise.reject(new Error("refused"));
	};
	await send("a", request);
	await send("a", request);
	expect(sent).toBe(2);
});
