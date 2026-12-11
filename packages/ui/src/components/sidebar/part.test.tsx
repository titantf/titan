/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { type SidebarPartProps, sidebarSlot, useSidebarPart } from "./part";

describe("sidebarSlot", () => {
	const Header = sidebarSlot("div", "header", "flex p-2");
	const Inset = sidebarSlot("div", "inset", "flex", { marked: false });

	test("renders the element with the part's data attributes and classes", () => {
		expect(renderToStaticMarkup(<Header />)).toBe(
			'<div class="flex p-2" data-sidebar="header" data-slot="sidebar-header"></div>'
		);
	});

	test("merges the caller's className after the base classes", () => {
		expect(renderToStaticMarkup(<Header className="p-4 border-b" />)).toContain(
			'class="flex p-4 border-b"'
		);
	});

	test("caller props win over the part's attributes", () => {
		const html = renderToStaticMarkup(
			<Header data-slot="custom" id="top">
				x
			</Header>
		);
		expect(html).toContain('data-slot="custom"');
		expect(html).toContain('id="top"');
		expect(html).toContain(">x</div>");
	});

	test("marked: false leaves out data-sidebar", () => {
		expect(renderToStaticMarkup(<Inset />)).toBe(
			'<div class="flex" data-slot="sidebar-inset"></div>'
		);
	});

	test("names the component after its part", () => {
		expect(sidebarSlot("li", "menu-sub-item", "").displayName).toBe(
			"SidebarMenuSubItem"
		);
	});
});

describe("useSidebarPart", () => {
	function Part({
		className,
		render,
		active = false,
		...props
	}: SidebarPartProps<"button"> & { active?: boolean }) {
		return useSidebarPart({
			className: `base ${className ?? ""}`.trim(),
			part: "menu-button",
			props,
			render,
			state: { active },
			tag: "button",
		});
	}

	test("renders the default tag with the part's data attributes", () => {
		const html = renderToStaticMarkup(<Part type="button">Go</Part>);
		expect(html).toStartWith("<button");
		expect(html).toContain('class="base"');
		expect(html).toContain('data-sidebar="menu-button"');
		expect(html).toContain('data-slot="sidebar-menu-button"');
		expect(html).toContain('type="button"');
		expect(html).not.toContain("data-active");
	});

	test("extra state becomes data attributes", () => {
		expect(renderToStaticMarkup(<Part active />)).toContain('data-active=""');
	});

	test("render swaps the element and keeps the part's props", () => {
		const html = renderToStaticMarkup(
			<Part className="x" render={<a href="/admin" />}>
				Admin
			</Part>
		);
		expect(html).toStartWith("<a ");
		expect(html).toContain('href="/admin"');
		expect(html).toContain('class="base x"');
		expect(html).toContain('data-slot="sidebar-menu-button"');
		expect(html).toContain(">Admin</a>");
	});
});
