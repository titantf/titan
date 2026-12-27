/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { useSteadyHandler } from "./use-steady-handler";

const RENDERS = 3;

describe("useSteadyHandler", () => {
	test("hands out the same function on every render of the page", () => {
		const given: unknown[] = [];
		const steady: ((row: string) => string)[] = [];
		// Setting state while rendering renders again at once, on the server too.
		function Page() {
			const [render, setRender] = useState(1);
			const handler = (row: string) => `${row} ${render}`;
			given.push(handler);
			steady.push(useSteadyHandler(handler));
			if (render < RENDERS) {
				setRender(render + 1);
			}
			return null;
		}
		renderToStaticMarkup(<Page />);
		expect(new Set(given).size).toBe(RENDERS);
		expect(steady).toHaveLength(RENDERS);
		expect(new Set(steady).size).toBe(1);
		expect(steady[0]?.("hat")).toStartWith("hat ");
	});
});
