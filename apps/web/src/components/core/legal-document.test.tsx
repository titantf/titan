/// <reference types="bun" />
// The rules, terms and privacy pages: the contents list and the links to the
// other documents have room for a finger.
import { describe, expect, test } from "bun:test";
import Link from "next/link";
import { isValidElement, type ReactElement, type ReactNode } from "react";

import { TAP_TALL } from "@/lib/tap-area";
import { LegalDocument, LegalTable } from "./legal-document";

const LINK: unknown = Link;

type Element = ReactElement<{
	children?: ReactNode;
	className?: string;
	href?: string;
}>;

/** Every element of the page, outermost first. */
function parts(node: ReactNode): Element[] {
	if (Array.isArray(node)) {
		return node.flatMap(parts);
	}
	return isValidElement<Element["props"]>(node)
		? [node, ...parts(node.props.children)]
		: [];
}

const page = parts(
	LegalDocument({
		current: "/rules",
		intro: "Intro",
		sections: [{ body: "Text", id: "first", title: "First" }],
		title: "Rules",
		updated: "2026-01-02",
	})
);

describe("LegalTable", () => {
	test("shows a row on a phone as a card without a bullet", () => {
		const table = parts(LegalTable({ head: ["What"], rows: [["Country"]] }));
		const classOf = (type: string) =>
			table.find((e) => e.type === type)?.props.className;
		expect(classOf("ul")).toContain("list-none! space-y-2 ps-0!");
		expect(classOf("li")).toContain("p-3!");
	});
});

describe("LegalDocument", () => {
	test("makes each row of the contents tall on a touch screen", () => {
		const rows = page.filter((e) => e.type === "a");
		expect(rows.map((e) => e.props.href)).toEqual(["#first", "#contact"]);
		for (const row of rows) {
			expect(row.props.className).toContain("pointer-coarse:py-[11px]");
		}
	});

	test("gives the other documents a tall tap area", () => {
		const links = page.filter(
			(e) => e.type === LINK && e.props.href !== "/tickets/new"
		);
		expect(links.map((e) => e.props.href)).toEqual(["/terms", "/privacy"]);
		for (const link of links) {
			expect(link.props.className).toContain(TAP_TALL);
		}
	});
});
