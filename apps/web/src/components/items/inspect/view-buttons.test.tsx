/// <reference types="bun" />
// The turn buttons of a 3D figure (#7002): each press turns it one step, to
// the side its name says, and they wait until the figure is drawn.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { TurnButtons } from "./view-buttons";

const buttons = (turnBy: (angle: number) => void) =>
	(
		TurnButtons({ control: { turnBy }, ready: true }) as ReactElement<{
			children: ReactElement<{ label: string; onClick: () => void }>[];
		}>
	).props.children;

describe("the turn buttons", () => {
	test("left and right turn it the same step, each to its own side", () => {
		const turns: number[] = [];
		const [left, right] = buttons((angle) => turns.push(angle));
		expect(left?.props.label).toBe("Turn left");
		expect(right?.props.label).toBe("Turn right");
		left?.props.onClick();
		right?.props.onClick();
		expect(turns).toEqual([-Math.PI / 8, Math.PI / 8]);
	});

	test("both can be pressed only once the figure is drawn", () => {
		const markup = (ready: boolean) =>
			renderToStaticMarkup(
				<TurnButtons control={{ turnBy: () => undefined }} ready={ready} />
			);
		expect(markup(false).match(/disabled=""/g)).toHaveLength(2);
		expect(markup(true)).not.toContain('disabled=""');
	});
});

test("the page of a species has them under its figure", () => {
	const file = new URL("../../pets/petdex/species-stage.tsx", import.meta.url);
	expect(readFileSync(file, "utf8")).toContain("<TurnButtons");
});
