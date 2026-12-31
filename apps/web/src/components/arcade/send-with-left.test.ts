/// <reference types="bun" />
// A run the server takes also sends the runs that still wait in the browser.
import { expect, mock, test } from "bun:test";

import { sendWithLeft } from "./send-with-left";

const answer = (kind: string) => () => Promise.resolve({ kind });

test("a saved run sends the ones that wait", async () => {
	const sendLeft = mock(() => undefined);
	expect(await sendWithLeft(answer("saved"), sendLeft)).toEqual({
		kind: "saved",
	});
	await sendWithLeft(answer("stored"), sendLeft);
	expect(sendLeft).toHaveBeenCalledTimes(2);
});

test("without an answer the others keep waiting", async () => {
	const sendLeft = mock(() => undefined);
	await sendWithLeft(answer("waiting"), sendLeft);
	await sendWithLeft(answer("refused"), sendLeft);
	expect(sendLeft).not.toHaveBeenCalled();
});
