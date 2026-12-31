import { describe, expect, test } from "bun:test";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { renderToStaticMarkup } from "react-dom/server";

import { PlayerName } from "@/components/flair/player-name";

const CODE = "ef8141";
const ONE_LINE_NAME = /truncate[^>]*data-name-text=""[^>]*>Poot Man</;
const tags = { back: { color: "", text: "Medic Main" } };

describe("PlayerName: titles that repeat a role (#1502)", () => {
	const title = { color: "EF4293", id: "t1", name: "Titan+" };
	const draw = (worn: Parameters<typeof PlayerName>[0]["title"]) =>
		renderToStaticMarkup(<PlayerName title={worn}>Demo</PlayerName>);

	test("are not drawn beside the name", () => {
		for (const key of ["plus", "role.admin", "role.mod", "contributor"]) {
			const html = draw({ ...title, key });
			expect(html).toContain("Demo");
			expect(html).not.toContain("Titan+");
		}
	});

	test("every other title stays, also one a player gave the same words", () => {
		expect(draw(title)).toContain("Titan+");
		expect(
			draw({ ...title, key: "contributor.3", name: "Engineer" })
		).toContain("Engineer");
	});
});

describe("PlayerName: the styles of the worn title (#1678)", () => {
	const draw = (worn: Parameters<typeof PlayerName>[0]["title"]) =>
		renderToStaticMarkup(<PlayerName title={worn}>Demo</PlayerName>);
	const MOVING = "data-title-gradient";

	test("the level stands after the title", () => {
		const title = { color: "EF4293", id: "t1", name: "Architect" };
		expect(draw({ ...title, level: 5 })).toContain("Architect Lv 5");
		expect(draw(title)).not.toContain("Lv");
	});

	test("a title that repeats a role is drawn once it shows a level", () => {
		for (const key of ["role.admin", "role.mod", "contributor"]) {
			const title = { color: "EF4293", id: "t1", key, name: "Admin" };
			expect(draw(title)).not.toContain("Admin");
			expect(draw({ ...title, level: 3 })).toContain("Admin Lv 3");
		}
	});

	test("still colours stop the gradient of the title and of its key", () => {
		const daily = {
			color: "FFD700",
			id: "t1",
			key: "leaderboard.daily.gift-giver",
			name: "Gift Giver",
		};
		const own = {
			color: "FFD700",
			gradient: "sweep 7 9EFFEF D1FFD6",
			id: "t1",
			name: "Architect",
		};
		for (const title of [daily, own]) {
			expect(draw(title)).toContain(MOVING);
			const still = draw({ ...title, still: true });
			expect(still).toContain(title.name);
			expect(still).not.toContain(MOVING);
			expect(still).not.toContain("flair-name--spectrum");
		}
	});
});

describe("PlayerName: chat colour codes in a Steam name (#745)", () => {
	test("a plain name is drawn as it is", () => {
		expect(renderToStaticMarkup(<PlayerName>Poot Man</PlayerName>)).toBe(
			"<span>Poot Man</span>"
		);
	});

	test("the code is dropped, with or without a name colour", () => {
		expect(
			renderToStaticMarkup(<PlayerName>{"<#ef8141>Poot Man"}</PlayerName>)
		).toBe("<span>Poot Man</span>");
		const coloured = renderToStaticMarkup(
			<PlayerName nameColor="ff0000">
				{"<#EF8141>Poot <#00ff00ff>Man"}
			</PlayerName>
		);
		expect(coloured).toContain(">Poot Man</span>");
		expect(coloured.toLowerCase()).not.toContain(CODE);
	});

	test("with name tags, a nameplate and a name style", () => {
		const flair: FlairLoadout = {
			nameStyle: "name-sunrise",
			nameplate: "plate-slate",
		};
		for (const context of ["list", "profile"] as const) {
			const html = renderToStaticMarkup(
				<PlayerName context={context} flair={flair} tags={tags}>
					{"<#ef8141>Poot Man"}
				</PlayerName>
			);
			expect(html).toContain("Poot Man");
			expect(html).toContain("Medic Main");
			expect(html.includes("flair-plate")).toBe(context === "list");
			expect(html.toLowerCase()).not.toContain(CODE);
		}
	});

	test("a nameplate around name tags never grows past its row", () => {
		const flair: FlairLoadout = { nameplate: "plate-slate" };
		const box = "inline-block max-w-full";
		const draw = (worn?: typeof tags) =>
			renderToStaticMarkup(
				<PlayerName flair={flair} tags={worn}>
					Poot Man
				</PlayerName>
			);
		expect(draw(tags)).toContain(box);
		expect(draw()).not.toContain(box);
	});

	test("a name that is only a code stays as written, never empty", () => {
		expect(renderToStaticMarkup(<PlayerName>{"<#ef8141>"}</PlayerName>)).toBe(
			"<span>&lt;#ef8141&gt;</span>"
		);
	});

	test("a name of characters that draw nothing gets a stand-in", () => {
		for (const name of ["\u3164", " \u200B ", "\u2800\u2800"]) {
			expect(renderToStaticMarkup(<PlayerName>{name}</PlayerName>)).toBe(
				"<span>No name</span>"
			);
			expect(
				renderToStaticMarkup(
					<PlayerName steamId="76561198000000000">{name}</PlayerName>
				)
			).toContain("76561198000000000");
		}
	});

	test("a right-to-left name keeps to itself, also with name tags", () => {
		const name = "\u05E9\u05DC\u05D5\u05DD 7";
		expect(renderToStaticMarkup(<PlayerName>{name}</PlayerName>)).toBe(
			`<span><bdi>${name}</bdi></span>`
		);
		expect(
			renderToStaticMarkup(<PlayerName tags={tags}>{name}</PlayerName>)
		).toContain(`<bdi>${name}</bdi>`);
	});

	test("a caller's own markup is drawn as it is", () => {
		expect(
			renderToStaticMarkup(
				<PlayerName>
					<b>{"<#ef8141>Poot Man"}</b>
				</PlayerName>
			)
		).toBe("<span><b>&lt;#ef8141&gt;Poot Man</b></span>");
	});

	test("in a one-line row only the name is cut, and what follows is measured", () => {
		const title = { color: "EF4293", id: "t1", name: "Legend" };
		const html = renderToStaticMarkup(
			<PlayerName birthday line title={title}>
				Poot Man
			</PlayerName>
		);
		expect(html).toMatch(ONE_LINE_NAME);
		expect(html).toContain('data-name-tag="birthday"');
		expect(html).toContain('data-name-tag="title"');
		// Nothing after the name: the plain name, cut by its row.
		expect(renderToStaticMarkup(<PlayerName line>Poot Man</PlayerName>)).toBe(
			"<span>Poot Man</span>"
		);
	});

	test("the birthday badge still follows the plain name", () => {
		const html = renderToStaticMarkup(
			<PlayerName birthday>{"<#ef8141>Poot Man"}</PlayerName>
		);
		expect(html.startsWith("<span>Poot Man</span>")).toBe(true);
	});
});
