/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Suspense } from "react";
import { renderToString } from "react-dom/server";

import { pageFirst } from "./page-first";

const Card = pageFirst(({ name }: { name: string }) => <p>{name}</p>, "wait");

// What it does after a tap is in e2e/flows/nav-progress.spec.ts.
test("the server writes the part itself, without a boundary (#1459)", () => {
	expect(renderToString(<Card name="Medals" />)).toBe("<p>Medals</p>");
	expect(
		renderToString(
			<Suspense>
				<p>Medals</p>
			</Suspense>
		)
	).not.toBe("<p>Medals</p>");
});
