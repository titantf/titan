/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { TfClass } from "@hype/tf-stage";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { useSharedClass } from "./use-shared-class";

function Shown({ filled }: { filled: readonly TfClass[] }) {
	const [cls] = useSharedClass("/loadout/preset/abc", filled);
	return <p>{cls}</p>;
}

const at = (
	search: string,
	filled: readonly TfClass[] = ["soldier", "medic"]
) =>
	renderToStaticMarkup(
		<SearchParamsContext.Provider value={new URLSearchParams(search)}>
			<Shown filled={filled} />
		</SearchParamsContext.Provider>
	);

describe("a shared preset", () => {
	test("opens on the class of the address", () => {
		expect(at("class=medic")).toBe("<p>medic</p>");
	});

	test("opens on its first class without one it has", () => {
		expect(at("")).toBe("<p>soldier</p>");
		expect(at("class=spy")).toBe("<p>soldier</p>");
		expect(at("", [])).toBe("<p>scout</p>");
	});
});
