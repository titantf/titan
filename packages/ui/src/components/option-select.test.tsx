import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

import { groupsOf, OptionSelect } from "./option-select";

const CURRENCIES = [
	{ label: "All currencies", value: "" },
	{ label: "Gems", value: "gems" },
];
const noop = () => undefined;

const STATIC_IMPORT_RE = /^import\s(?!type\b)[^;]*?from\s+"([^"]+)";/gm;

describe("OptionSelect", () => {
	test("loads its list on a computer only when it is asked for", () => {
		const source = readFileSync(
			new URL("./option-select.tsx", import.meta.url),
			"utf8"
		);
		const found = [...source.matchAll(STATIC_IMPORT_RE)].map((m) => m[1]);
		expect(found).toContain("@hype/ui/components/bottom-sheet");
		expect(found).not.toContain("@hype/ui/components/select");
		expect(found).not.toContain("./option-select-menu");
	});

	test("is announced as a closed list before the list is loaded", () => {
		const html = renderToStaticMarkup(
			<OptionSelect
				aria-label="Currency"
				onValueChange={noop}
				options={CURRENCIES}
				value="gems"
			/>
		);
		expect(html).toContain('aria-label="Currency"');
		expect(html).toContain('aria-expanded="false"');
		expect(html).toContain('aria-haspopup="listbox"');
	});

	test("is a named button that shows the picked option, also for an empty value", () => {
		const html = renderToStaticMarkup(
			<OptionSelect
				id="currency"
				onValueChange={noop}
				options={CURRENCIES}
				value=""
			/>
		);
		expect(html).toContain('id="currency"');
		expect(html).toContain('role="combobox"');
		expect(html).toContain("All currencies");
		expect(html).not.toContain("<select");
	});

	test("shows the placeholder and blocks the form while nothing is picked", () => {
		const html = renderToStaticMarkup(
			<OptionSelect
				id="region"
				name="region"
				onValueChange={noop}
				options={[{ label: "Asia", value: "asia" }]}
				placeholder="Select a region"
				required
				value=""
			/>
		);
		expect(html).toContain("Select a region");
		const input = html.match(/<input[^>]*data-control-id="region"[^>]*>/)?.[0];
		expect(input).toContain('name="region"');
		expect(input).toContain("required");
	});

	test("shows the picture of the picked option, and only that one", () => {
		const html = renderToStaticMarkup(
			<OptionSelect
				onValueChange={noop}
				options={[
					{ icon: <i data-icon="a" />, label: "A", value: "a" },
					{ icon: <i data-icon="b" />, label: "B", value: "b" },
				]}
				value="b"
			/>
		);
		expect(html).toContain('data-icon="b"');
		expect(html).not.toContain('data-icon="a"');
	});

	test("shows the dot of the picked option, and a grey dot for none", () => {
		const html = (value: string) =>
			renderToStaticMarkup(
				<OptionSelect
					onValueChange={noop}
					options={[
						{ label: "Any quality", mark: { color: null }, value: "" },
						{ label: "Strange", mark: { color: "#cf6a32" }, value: "strange" },
					]}
					value={value}
				/>
			);
		expect(html("strange")).toContain("background-color:#cf6a32");
		expect(html("")).toContain('data-slot="option-dot"');
		expect(html("")).not.toContain("background-color");
	});

	test("keeps named groups and collects the options around them", () => {
		const fonts = {
			label: "Your fonts",
			options: [{ label: "A", value: "a" }],
		};
		expect(
			groupsOf([...CURRENCIES, fonts, { label: "B", value: "b" }])
		).toEqual([
			{ label: null, options: CURRENCIES },
			fonts,
			{ label: null, options: [{ label: "B", value: "b" }] },
		]);
	});
});
