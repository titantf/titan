/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { useDialogAnswer } from "./use-dialog-answer";

type Answer = ReturnType<typeof useDialogAnswer>;

/** The hook as a dialog on a page gets it. */
function openDialog(): Answer {
	const got: Answer[] = [];
	const Dialog = () => {
		got.push(useDialogAnswer());
		return null;
	};
	renderToStaticMarkup(<Dialog />);
	return got[0] as Answer;
}

/** One request whose answer the test gives. */
function request() {
	const { promise, reject, resolve } = Promise.withResolvers<void>();
	return { fail: () => reject(new Error("No")), ok: resolve, promise };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a dialog that sends a text", () => {
	test("stays open until the request went through", async () => {
		const { wait } = openDialog();
		const sent = request();
		let closed = 0;
		wait(sent.promise, () => {
			closed += 1;
		});
		await settled();
		expect(closed).toBe(0);
		sent.ok();
		await settled();
		expect(closed).toBe(1);
	});

	test("keeps the text when the request failed, and can send it again", async () => {
		const { wait } = openDialog();
		const first = request();
		const second = request();
		let closed = 0;
		const close = () => {
			closed += 1;
		};
		wait(first.promise, close);
		first.fail();
		await settled();
		expect(closed).toBe(0);
		wait(second.promise, close);
		second.ok();
		await settled();
		expect(closed).toBe(1);
	});

	test("a late answer leaves a dialog alone that was closed meanwhile", async () => {
		const { forget, wait } = openDialog();
		const sent = request();
		let closed = 0;
		wait(sent.promise, () => {
			closed += 1;
		});
		forget();
		sent.ok();
		await settled();
		expect(closed).toBe(0);
	});

	test("closes at once when there is nothing to wait for", () => {
		let closed = 0;
		openDialog().wait(undefined, () => {
			closed += 1;
		});
		expect(closed).toBe(1);
	});
});
