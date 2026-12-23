import { describe, expect, test } from "bun:test";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { renderToStaticMarkup } from "react-dom/server";

import { PlayerName } from "@/components/flair/player-name";

const CODE = "ef8141";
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

	test("a name that is only a code stays as written, never empty", () => {
		expect(renderToStaticMarkup(<PlayerName>{"<#ef8141>"}</PlayerName>)).toBe(
			"<span>&lt;#ef8141&gt;</span>"
		);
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

	test("the birthday badge still follows the plain name", () => {
		const html = renderToStaticMarkup(
			<PlayerName birthday>{"<#ef8141>Poot Man"}</PlayerName>
		);
		expect(html.startsWith("<span>Poot Man</span>")).toBe(true);
	});
});
