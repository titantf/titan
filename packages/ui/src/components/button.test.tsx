import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { Button, buttonVariants } from "./button";

describe("Button busy (#1533)", () => {
	test("locks the button while the save runs and says so", () => {
		const html = renderToStaticMarkup(<Button busy>Save</Button>);
		expect(html).toContain('aria-busy="true"');
		expect(html).toContain('aria-disabled="true"');
		expect(html).toContain("Save");
	});

	test("is an ordinary button when nothing runs", () => {
		const html = renderToStaticMarkup(<Button busy={false}>Save</Button>);
		expect(html).not.toContain('aria-disabled="true"');
		expect(html).toContain('data-slot="button"');
	});

	test("stays locked for another reason", () => {
		const html = renderToStaticMarkup(
			<Button busy={false} disabled>
				Save
			</Button>
		);
		expect(html).toContain('aria-disabled="true"');
	});

	test("a button that never saves carries no busy state", () => {
		expect(renderToStaticMarkup(<Button>Close</Button>)).not.toContain(
			"aria-busy"
		);
	});
});

describe("a button with very large text", () => {
	const GROWS = ["max-[19rem]:h-auto", "max-[19rem]:whitespace-normal"];
	const classes = (size: "default" | "icon" | "icon-sm" | "lg" | "sm" | "xs") =>
		buttonVariants({ size }).split(" ");

	test("wraps its words and grows with them", () => {
		for (const size of ["default", "lg", "sm", "xs"] as const) {
			expect(classes(size)).toEqual(expect.arrayContaining(GROWS));
		}
	});

	test("an icon button keeps its square", () => {
		for (const size of ["icon", "icon-sm"] as const) {
			expect(classes(size).join(" ")).not.toContain("max-[19rem]:");
		}
	});

	test("keeps its words when the caller gives a height", () => {
		const own = buttonVariants({ className: "h-11", size: "sm" }).split(" ");
		expect(own).toContain("h-11");
		expect(own).toEqual(expect.arrayContaining(GROWS));
	});
});
