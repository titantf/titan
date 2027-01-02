/// <reference types="bun" />

// The window of "Close vote", a ban and every other answer with a reason (#7090).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Button } from "@hype/ui/components/button";
import {
	Children,
	isValidElement,
	type ReactElement,
	type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ReasonDialog } from "./reason-dialog";

interface PartProps {
	children?: ReactNode;
	onClick?: (event: unknown) => void;
	onSubmit?: (event: unknown) => void;
}

/** The form and the buttons the window draws: a closed portal has no markup. */
const partsIn = (node: ReactNode): ReactElement<PartProps>[] =>
	Children.toArray(node).flatMap((child) => {
		if (!isValidElement<PartProps>(child)) {
			return [];
		}
		const inside = partsIn(child.props.children);
		return child.type === Button || child.type === "form"
			? [child, ...inside]
			: inside;
	});

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A form without controls: these tests type nothing. */
const FORM = {
	elements: [],
	ownerDocument: { getElementById: () => null },
	querySelectorAll: () => [],
};

/** Opens the window; `press` a button of it and give the request its answer. */
function openWindow(optional = true) {
	const { promise, reject, resolve } = Promise.withResolvers<void>();
	const changes: boolean[] = [];
	const sent: string[] = [];
	const parts: ReactElement<PartProps>[] = [];
	const answer = (what: string) => () => {
		sent.push(what);
		return promise;
	};
	const Page = () => {
		const view = ReasonDialog({
			confirmLabel: "Close vote",
			extraAction: { label: "Delete all", onConfirm: answer("Delete all") },
			onConfirm: answer("Close vote"),
			onOpenChange: (open) => changes.push(open),
			open: true,
			optional,
			title: "Close vote",
		});
		parts.push(...partsIn(view));
		return null;
	};
	renderToStaticMarkup(<Page />);
	const press = (label: string) => {
		const event = {
			currentTarget: FORM,
			preventDefault: () => undefined,
			stopPropagation: () => undefined,
		};
		if (label === "Close vote") {
			parts.find(({ type }) => type === "form")?.props.onSubmit?.(event);
			return;
		}
		const button = parts.find(({ props }) => props.children === label);
		button?.props.onClick?.({ currentTarget: { form: FORM } });
	};
	return {
		changes,
		fail: () => reject(new Error("No")),
		ok: resolve,
		press,
		sent,
	};
}

describe("the window that asks for a reason", () => {
	const before = Object.getOwnPropertyDescriptor(globalThis, "document");
	beforeAll(() => {
		Object.defineProperty(globalThis, "document", {
			configurable: true,
			value: { activeElement: null },
		});
	});
	afterAll(() => {
		if (before) {
			Object.defineProperty(globalThis, "document", before);
		} else {
			Reflect.deleteProperty(globalThis, "document");
		}
	});

	for (const label of ["Close vote", "Delete all"]) {
		test(`"${label}" closes it once the answer is here`, async () => {
			const { changes, ok, press, sent } = openWindow();
			press(label);
			await settled();
			expect(sent).toEqual([label]);
			expect(changes).toEqual([]);
			ok();
			await settled();
			expect(changes).toEqual([false]);
		});

		test(`"${label}" leaves it open when it was refused`, async () => {
			const { changes, fail, press, sent } = openWindow();
			press(label);
			fail();
			await settled();
			expect(sent).toEqual([label]);
			expect(changes).toEqual([]);
		});

		test(`"${label}" sends nothing without a reason that is needed`, () => {
			const { changes, press, sent } = openWindow(false);
			press(label);
			expect(sent).toEqual([]);
			expect(changes).toEqual([]);
		});
	}

	test("Cancel closes it, and a late answer does nothing more", async () => {
		const { changes, ok, press } = openWindow();
		press("Close vote");
		press("Cancel");
		ok();
		await settled();
		expect(changes).toEqual([false]);
	});
});
