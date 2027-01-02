/// <reference types="bun" />

// "Close vote" stayed open over the old page until the new one was loaded
// (#7090): a dialog closes at the answer, whatever loads after it.
import { describe, expect, test } from "bun:test";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { useDialogAnswer } from "./use-dialog-answer";
import { useReloadAfterAnswer } from "./use-reload-after-answer";

/** One request whose answer the test gives. */
function request() {
	const { promise, reject, resolve } = Promise.withResolvers<void>();
	return { fail: () => reject(new Error("No")), ok: resolve, promise };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A dialog that sends one request; the page then loads its new state. */
function sendFromDialog() {
	const sent = request();
	const page = request();
	const seen = { closed: 0, loads: 0 };
	const press: (() => void)[] = [];
	const client = new QueryClient();
	const Dialog = () => {
		const { wait } = useDialogAnswer();
		const { reload } = useReloadAfterAnswer(() => {
			seen.loads += 1;
			return page.promise;
		});
		const mutation = new MutationObserver(client, {
			mutationFn: () => sent.promise,
			onSuccess: () => reload(),
		});
		press.push(() =>
			wait(mutation.mutate(), () => {
				seen.closed += 1;
			})
		);
		return null;
	};
	renderToStaticMarkup(<Dialog />);
	press[0]?.();
	return { page, seen, sent };
}

describe("a dialog whose page loads again after the answer", () => {
	test("closes at the answer, before a slow load ends", async () => {
		const { page, seen, sent } = sendFromDialog();
		await settled();
		expect(seen).toEqual({ closed: 0, loads: 0 });
		sent.ok();
		await settled();
		expect(seen).toEqual({ closed: 1, loads: 1 });
		page.ok();
		await settled();
		expect(seen).toEqual({ closed: 1, loads: 1 });
	});

	test("closes also when the load fails", async () => {
		const { page, seen, sent } = sendFromDialog();
		sent.ok();
		await settled();
		page.fail();
		await settled();
		expect(seen).toEqual({ closed: 1, loads: 1 });
	});

	test("stays open after an error, and loads nothing", async () => {
		const { seen, sent } = sendFromDialog();
		sent.fail();
		await settled();
		expect(seen).toEqual({ closed: 0, loads: 0 });
	});
});
