// Turns a validated layout into the files of an installable custom HUD:
// tf/custom/<folder>/ with info.vdf, the changed panels laid over pristine
// copies of TF2's files (#base, so a TF2 update only means a rebuild), the
// scheme, animations, fonts and materials.

import type { HudBase } from "../base/base-dir";
import { HUDLAYOUT } from "../catalogue/define";
import { relativeTo } from "../paths";
import { toVdfColour } from "../schema/colour";
import type { HudLayout, ThemeColour } from "../schema/layout";
import { hitmarkerEnabled } from "../schema/visibility";
import { block } from "../vdf/model";
import { writeVdf } from "../vdf/write";
import {
	ANIMATION_MANIFEST,
	animationFile,
	animationManifest,
	buildAnimations,
	TITAN_ANIMATIONS,
} from "./animations";
import { BaseView } from "./base-view";
import type { ElementContext } from "./elements";
import { applyElements, restingColour } from "./elements";
import { loadFonts } from "./fonts";
import { infoFile, readmeFile } from "./info";
import { Overrides } from "./overrides";
import { PanelWriter } from "./panel-writer";
import { SchemeBuilder } from "./scheme";

/** Where the pristine copies of TF2's files go inside the HUD. */
export const PRISTINE_ROOT = "_titan/tf2";
const REFRACT_MATERIAL = "materials/vgui/replay/thumbnails/titan_refract.vmt";
const NOT_FOLDER = /[^a-z0-9]+/gu;
const EDGE_DASHES = /^-+|-+$/gu;

const STATE_COLOURS: Record<
	Exclude<ThemeColour, "text" | "numbers">,
	string
> = {
	ammoLow: "TitanAmmoLow",
	healthBuffed: "TitanHealthBuff",
	healthLow: "TitanHealthLow",
	uberCharged: "TitanUberCharged",
};

export interface CompileOptions {
	base: HudBase;
	/** Uploaded font files by the layout's font id. */
	fonts?: ReadonlyMap<string, Uint8Array>;
}

export interface CompiledHud {
	/** Game paths inside the HUD folder, sorted, to their contents. */
	files: Map<string, string | Uint8Array>;
	/** The folder name to put in tf/custom. */
	folder: string;
}

/** A folder name tf/custom accepts on every platform. */
export function hudFolderName(name: string): string {
	const slug = name
		.toLowerCase()
		.replace(NOT_FOLDER, "-")
		.replace(EDGE_DASHES, "");
	return slug ? `${slug}-hud`.slice(0, 48) : "titan-hud";
}

/** A Refract material that shows the frame behind the viewmodel, untinted. */
const REFRACT_VMT = [
	'"Refract"',
	"{",
	'\t"%keywords"\t\t"tf"',
	'\t"$refractamount"\t"0.0"',
	'\t"$refracttint"\t"{255 255 255}"',
	'\t"$refractblur"\t"0.0"',
	'\t"$scale"\t\t"[1 1]"',
	'\t"$normalmap"\t\t"dev/flat_normal"',
	"}",
	"",
].join("\r\n");

const TRANSPARENT_PANEL = {
	ControlName: "ImagePanel",
	enabled: "1",
	fieldName: "TitanTransparentViewmodel",
	image: "replay/thumbnails/titan_refract",
	scaleImage: "1",
	tall: "480",
	visible: "1",
	wide: "f0",
	xpos: "0",
	ypos: "0",
	zpos: "-100",
};

function themeColours(
	layout: HudLayout,
	scheme: SchemeBuilder
): Partial<Record<ThemeColour, string>> {
	const names: Partial<Record<ThemeColour, string>> = {};
	const { colours } = layout.theme;
	if (colours.text) {
		names.text = scheme.colour("TanLight", toVdfColour(colours.text));
	}
	if (colours.numbers) {
		names.numbers = scheme.colour("TitanNumbers", toVdfColour(colours.numbers));
	}
	for (const [key, name] of Object.entries(STATE_COLOURS) as [
		keyof typeof STATE_COLOURS,
		string,
	][]) {
		const hex = colours[key];
		if (hex) {
			names[key] = scheme.colour(name, toVdfColour(hex));
		}
	}
	return names;
}

/** Every changed file as a #base layer over its pristine copy, plus the copies. */
function layeredFiles(
	base: BaseView,
	out: Overrides,
	files: Map<string, string | Uint8Array>
): void {
	for (const [file, pairs] of out.files()) {
		const pristine = `${PRISTINE_ROOT}/${file}`;
		const doc = {
			directives: [{ kind: "base" as const, path: relativeTo(file, pristine) }],
			pairs: [block(base.rootName(file), pairs)],
		};
		files.set(
			file,
			`// Made by titan.tf: only the changes; TF2's file is in ${PRISTINE_ROOT}.\r\n${writeVdf(doc)}`
		);
		for (const original of base.baseChain(file)) {
			files.set(`${PRISTINE_ROOT}/${original}`, base.text(original));
		}
	}
}

export function compileHud(
	layout: HudLayout,
	options: CompileOptions
): CompiledHud {
	const base = new BaseView(options.base);
	const out = new Overrides();
	const writer = new PanelWriter(base, out);
	const scheme = new SchemeBuilder(
		loadFonts(layout.fonts, options.fonts ?? new Map())
	);
	for (const [role, id] of Object.entries(layout.theme.fonts)) {
		if (id) {
			scheme.role(role as keyof typeof layout.theme.fonts, id);
		}
	}
	const colours = themeColours(layout, scheme);
	const ctx: ElementContext = {
		layout,
		scheme,
		writer,
		...(colours.numbers ? { numbers: colours.numbers } : {}),
	};
	applyElements(ctx);
	if (layout.toggles.transparent) {
		writer.create(
			{ file: HUDLAYOUT, panel: ["TitanTransparentViewmodel"] },
			TRANSPARENT_PANEL
		);
	}
	scheme.write(base, out);

	const folder = hudFolderName(layout.name);
	const files = new Map<string, string | Uint8Array>();
	files.set("info.vdf", infoFile(folder));
	files.set("readme.txt", readmeFile(layout, base.patchVersion));
	layeredFiles(base, out, files);
	const events = buildAnimations(base, {
		colours,
		hitmarker: hitmarkerEnabled(layout),
		resting: (panel) => restingColour(ctx, panel),
	});
	if (events.length > 0) {
		files.set(TITAN_ANIMATIONS, animationFile(events));
		files.set(ANIMATION_MANIFEST, animationManifest(base));
	}
	if (layout.toggles.transparent) {
		files.set(REFRACT_MATERIAL, REFRACT_VMT);
	}
	for (const font of scheme.usedFiles()) {
		files.set(font.path, font.bytes);
	}
	return {
		files: new Map([...files.entries()].sort(([a], [b]) => a.localeCompare(b))),
		folder,
	};
}
