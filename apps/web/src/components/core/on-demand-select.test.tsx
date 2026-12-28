import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

import { OnDemandSelect } from "./on-demand-select";

const draw = (value: string) =>
	renderToStaticMarkup(
		<OnDemandSelect
			aria-label="Sort"
			face={value || "Any"}
			id="sort"
			onChange={() => undefined}
			rows={[
				{ label: "Any", value: "" },
				{ label: "Newest", value: "new" },
			]}
			value={value}
		/>
	);

const STATIC_IMPORT_RE = /^import\s(?!type\b)[^;]*?from\s+"([^"]+)";/gm;
const imports = (file: string) => {
	const source = readFileSync(new URL(file, import.meta.url), "utf8");
	return [...source.matchAll(STATIC_IMPORT_RE)].map((m) => m[1]);
};

describe("a select before its list is loaded", () => {
	test("is announced as a closed select with its name and value", () => {
		const html = draw("new");
		expect(html).toContain('role="combobox"');
		expect(html).toContain('aria-expanded="false"');
		expect(html).toContain('aria-haspopup="listbox"');
		expect(html).toContain('aria-label="Sort"');
		expect(html).toContain('id="sort"');
		expect(html).toContain(">new</span>");
		expect(html).not.toContain("data-placeholder=");
	});

	test("an empty value has the quiet colour of the real select", () => {
		expect(draw("")).toContain('data-placeholder=""');
	});

	test("the selects of the shop, the lists and the console load no list", () => {
		for (const file of [
			"./on-demand-select.tsx",
			"../admin/simple-select.tsx",
			"../items/picker/facet-select.tsx",
			"../items/picker/list-controls.tsx",
		]) {
			expect(imports(file)).not.toContain("@hype/ui/components/select");
			expect(imports(file)).not.toContain("./select-with-list");
		}
	});
});
