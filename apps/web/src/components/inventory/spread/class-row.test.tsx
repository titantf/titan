/// <reference types="bun" />

// The class actions in the footer of a slot's window (#7075).

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { FooterActions, FooterPlace } from "@/components/site/footer-actions";

import { ClassRow } from "./class-row";

const ignore = () => undefined;
const row = (props: Partial<Parameters<typeof ClassRow>[0]> = {}) =>
	renderToStaticMarkup(
		<ClassRow
			busy={false}
			done={undefined}
			looks={0}
			onAll={ignore}
			onChoose={ignore}
			onUpdate={ignore}
			wearers={[]}
			{...props}
		/>
	);

describe("the class actions", () => {
	test("names the other classes that have the item", () => {
		const html = row({ wearers: ["scout", "pyro"] });
		expect(html).toContain("Use on all classes");
		expect(html).toContain("Choose classes");
		expect(html).toContain("Also on");
		expect(html).toContain("Scout, Pyro");
		expect(html).not.toContain("Update the other");
	});

	test("with nothing left to do there is a note and no button for it", () => {
		const html = row({
			done: "Only the Pyro can have it",
			looks: 2,
			onChoose: undefined,
		});
		expect(html).toContain("Only the Pyro can have it");
		expect(html).not.toContain("<button");
	});

	test("counts the classes with another look", () => {
		expect(row({ looks: 1 })).toContain("Update the other class<");
		expect(row({ looks: 3 })).toContain("Update the other 3 classes");
	});
});

describe("the place in the footer", () => {
	const part = <FooterActions>Stop</FooterActions>;

	test("without a window the actions stay where they are", () => {
		expect(renderToStaticMarkup(part)).toBe("Stop");
	});

	test("nothing shows until the footer is there", () => {
		expect(
			renderToStaticMarkup(<FooterPlace value={null}>{part}</FooterPlace>)
		).toBe("");
	});
});
