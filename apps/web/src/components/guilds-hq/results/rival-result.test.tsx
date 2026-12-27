/// <reference types="bun" />
// Last week's rival on the results page (#701): the winner reads that they
// have the Rival Cup, the loser and both sides of a draw do not. Every name
// here is made up.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { RivalResult } from "./results-parts";

const flag = (id: string, tag: string) => ({
	color: "#3b82f6",
	emblem: "shield",
	id,
	name: `Guild ${tag}`,
	tag,
});

const result = (ourScore: number, theirScore: number) =>
	renderToStaticMarkup(
		<RivalResult
			flag={flag("0123456789abcdef01234567", "OURS")}
			rival={{
				guild: flag("0123456789abcdef01234568", "THEM"),
				ourScore,
				theirScore,
			}}
		/>
	);

test("only the higher score reads as the Rival Cup", () => {
	expect(result(300, 200)).toContain("Won by 100 · Rival Cup");
	const lost = result(200, 300);
	expect(lost).toContain("Lost by 100");
	expect(lost).not.toContain("Rival Cup");
	const draw = result(200, 200);
	expect(draw).toContain("A draw");
	expect(draw).not.toContain("Rival Cup");
});

test("a week without a rival says so", () => {
	const none = renderToStaticMarkup(
		<RivalResult flag={flag("0123456789abcdef01234567", "OURS")} rival={null} />
	);
	expect(none).toContain("No rival that week.");
});
