/// <reference types="bun" />
// The commands on a phone and a tablet: each one is a block with all of its
// parts, where a wide table hid the alias and the description past the edge.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { CommandsList } from "./commands-list";

const LEAD = /<td[^>]*data-lead="true"[^>]*>!roll</;
const ALIAS = /<td[^>]*data-label="Alias"[^>]*>!dice</;
const NO_ALIAS = /<td[^>]*data-label="Alias"[^>]*><\/td>/g;

const html = renderToStaticMarkup(
	<CommandsList
		items={[
			{
				alias: "!dice",
				category: "Fun",
				command: "!roll",
				description: "Roll the dice.",
				id: "roll",
			},
			{
				alias: "",
				category: "Fun",
				command: "!spin",
				description: "Spin the wheel.",
				id: "spin",
			},
			{
				alias: "!h",
				category: "Fun",
				command: "!help [words]",
				description: "Look up a command: sm_help [words]",
				id: "help",
			},
			{
				alias: "sm_k",
				category: "Staff",
				command: "sm_kick [player]",
				description: "Kick a player: sm_kick [player]",
				id: "kick",
			},
		]}
		words={[]}
	/>
);

describe("CommandsList", () => {
	test("stacks its rows where the columns do not fit, and never scrolls", () => {
		expect(html).toContain("@max-5xl:stack-rows");
		expect(html).not.toContain("min-w-[");
	});

	test("leads each block with the command and names its alias", () => {
		expect(html).toMatch(LEAD);
		expect(html).toMatch(ALIAS);
		expect(html).toContain("Roll the dice.");
	});

	test("leaves the cell of a missing alias empty, so a block skips it", () => {
		expect(html.match(NO_ALIAS)).toHaveLength(1);
	});

	test("names a player command as typed in chat, a staff one as in the console", () => {
		expect(html).toContain("Look up a command: !help [words]");
		expect(html).toContain("Kick a player: sm_kick [player]");
	});
});
