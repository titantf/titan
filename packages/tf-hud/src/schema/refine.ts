// The checks a layout needs beyond its shape: every screen, element, part
// and setting it names exists in the catalogue, settings have the right type
// and range, and every font it uses is one of its fonts.

import type { z } from "zod";

import { findElement, findPart } from "../catalogue";
import type {
	ElementDef,
	PanelDef,
	ScreenId,
	SettingDef,
} from "../catalogue/types";
import { hexColourSchema } from "./colour";
import type {
	ElementStyle,
	FontStyle,
	HudLayout,
	PanelStyle,
	SettingValue,
} from "./layout";

type Ctx = z.core.$RefinementCtx<HudLayout>;
type Path = (string | number)[];

function issue(ctx: Ctx, path: Path, message: string): void {
	ctx.addIssue({ code: "custom", message, path });
}

function isFontStyle(value: SettingValue): value is FontStyle {
	return typeof value === "object";
}

function inRange(value: number, def: SettingDef): boolean {
	return (
		(def.min === undefined || value >= def.min) &&
		(def.max === undefined || value <= def.max)
	);
}

function settingProblem(
	def: SettingDef,
	value: SettingValue
): string | undefined {
	const range = `${def.min ?? "any"} to ${def.max ?? "any"}`;
	switch (def.type) {
		case "bool":
			return typeof value === "boolean" ? undefined : "Expected true or false";
		case "int":
			return typeof value === "number" &&
				Number.isInteger(value) &&
				inRange(value, def)
				? undefined
				: `Expected a whole number from ${range}`;
		case "number":
			return typeof value === "number" && inRange(value, def)
				? undefined
				: `Expected a number from ${range}`;
		case "colour":
			return hexColourSchema.safeParse(value).success
				? undefined
				: "Expected a #rrggbb colour";
		case "font":
			return isFontStyle(value) ? undefined : "Expected a font style";
		case "text":
			return typeof value === "string" && inRange(value.length, def)
				? undefined
				: `Expected text of ${range} characters`;
		default:
			return "Unknown setting type";
	}
}

class LayoutChecker {
	readonly #ctx: Ctx;
	readonly #fonts: Set<string>;

	constructor(layout: HudLayout, ctx: Ctx) {
		this.#ctx = ctx;
		this.#fonts = new Set();
		for (const [index, font] of layout.fonts.entries()) {
			if (this.#fonts.has(font.id)) {
				issue(ctx, ["fonts", index, "id"], `Font id ${font.id} is used twice`);
			}
			this.#fonts.add(font.id);
		}
	}

	font(id: string | undefined, path: Path): void {
		if (id !== undefined && !this.#fonts.has(id)) {
			issue(this.#ctx, path, `No font with id ${id} in this layout`);
		}
	}

	panel(def: PanelDef, style: PanelStyle, path: Path): void {
		if (style.font) {
			this.font(style.font.font, [...path, "font", "font"]);
			if (def.paint !== "text") {
				issue(this.#ctx, [...path, "font"], `${def.name} shows no text`);
			}
		}
		if (style.colour && def.paint === "none") {
			issue(this.#ctx, [...path, "colour"], `${def.name} takes no colour`);
		}
	}

	element(def: ElementDef, style: ElementStyle, path: Path): void {
		this.panel(def, style, path);
		for (const [id, partStyle] of Object.entries(style.parts ?? {})) {
			const part = findPart(def, id);
			if (part) {
				this.panel(part, partStyle, [...path, "parts", id]);
			} else {
				issue(
					this.#ctx,
					[...path, "parts", id],
					`${def.name} has no part ${id}`
				);
			}
		}
		for (const [id, value] of Object.entries(style.settings ?? {})) {
			this.setting(def, id, value, [...path, "settings", id]);
		}
	}

	setting(def: ElementDef, id: string, value: SettingValue, path: Path): void {
		const setting = def.settings.find((entry) => entry.id === id);
		if (!setting) {
			issue(this.#ctx, path, `${def.name} has no setting ${id}`);
			return;
		}
		const problem = settingProblem(setting, value);
		if (problem) {
			issue(this.#ctx, path, `${setting.name}: ${problem}`);
		}
		if (isFontStyle(value)) {
			this.font(value.font, [...path, "font"]);
		}
	}
}

export function checkLayout(layout: HudLayout, ctx: Ctx): void {
	const checker = new LayoutChecker(layout, ctx);
	for (const [role, id] of Object.entries(layout.theme.fonts)) {
		checker.font(id, ["theme", "fonts", role]);
	}
	for (const [screenId, screen] of Object.entries(layout.screens)) {
		for (const [id, style] of Object.entries(screen?.elements ?? {})) {
			const path = ["screens", screenId, "elements", id];
			const def = findElement(screenId as ScreenId, id);
			if (def) {
				checker.element(def, style, path);
			} else {
				issue(ctx, path, `The ${screenId} screen has no element ${id}`);
			}
		}
	}
}
