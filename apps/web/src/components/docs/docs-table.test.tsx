/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { DocsTable } from "./docs-table";

const render = (names: string[], rows: string[][]) =>
	renderToStaticMarkup(
		<DocsTable>
			<thead>
				<tr>
					{names.map((name) => (
						<th key={name}>
							<strong>{name}</strong>
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{rows.map((row) => (
					<tr key={row[0]}>
						{row.map((cell, i) => (
							<td key={names[i]}>
								<code>{cell}</code>
							</td>
						))}
					</tr>
				))}
			</tbody>
		</DocsTable>
	);

describe("DocsTable", () => {
	test("every cell of a wide table knows its column, on every row", () => {
		const html = render(
			["Upgrade", "Buy", "Why"],
			[
				["Speed", "Scout", "Faster"],
				["Damage", "Heavy", "Stronger"],
			]
		);
		expect(html).toContain("data-stack");
		for (const cell of [
			["Upgrade", "Speed"],
			["Buy", "Scout"],
			["Why", "Faster"],
			["Upgrade", "Damage"],
			["Buy", "Heavy"],
			["Why", "Stronger"],
		]) {
			expect(html).toContain(
				`<td data-label="${cell[0]}"><code>${cell[1]}</code></td>`
			);
		}
	});

	test("a column without a name has no label", () => {
		const html = render(["", "Normal", "x1000"], [["Money", "1", "2"]]);
		expect(html).toContain("<td><code>Money</code></td>");
		expect(html).toContain('<td data-label="x1000"><code>2</code></td>');
	});

	test("a cell with a dash is marked, to leave it out on a phone", () => {
		const html = render(["Upgrade", "Late", "Why"], [["Speed", "—", "Good"]]);
		expect(html).toContain('<td data-label="Late" data-none="">');
		expect(html).toContain('<td data-label="Why"><code>');
	});

	test("five columns with a sentence in one are blocks on every screen", () => {
		const names = ["Command", "Parameters", "Permission", "Example", "What"];
		const row = ["sm_dm", "[player]", "everyone", "!dm"];
		const long =
			"Write to a player in private, also when they are on another server";
		expect(render(names, [[...row, long]])).toContain('data-stack="always"');
		expect(render(names, [[...row, "Write"]])).toContain('data-stack=""');
		expect(render(["Command", "Does"], [["sm_dm", long]])).not.toContain(
			"data-stack"
		);
	});

	test("two columns stay a table", () => {
		const html = render(["Class", "First"], [["Scout", "Speed"]]);
		expect(html).not.toContain("data-stack");
		expect(html).not.toContain("data-label");
	});
});
