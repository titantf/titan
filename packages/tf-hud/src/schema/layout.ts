// The HUD layout document: what the builder edits, what the loadouts task
// saves (as JSON with schemaVersion) and what the compiler turns into files.
// Everything is optional below the screen level: a layout lists only what the
// user changed, and the compiler writes only that.

import { z } from "zod";

import { SCREEN_IDS } from "../catalogue/types";
import { AXIS_ALIGNS } from "../coords/coords";
import { BUILTIN_FONT_IDS } from "../fonts/builtin";
import { isBareFileName } from "../paths";
import { hexColourSchema } from "./colour";
import { checkLayout } from "./refine";

export const HUD_LAYOUT_VERSION = 1;

const ID = /^[a-z][a-zA-Z0-9]{0,39}$/u;
/** Printable text without the quote KeyValues cannot hold. */
const SAFE_TEXT = /^[^"\p{Cc}]*$/u;
const MAX_FONTS = 8;
const MAX_UNITS = 4000;

export const layoutIdSchema = z.string().regex(ID, "Use a short camelCase id");

export const safeTextSchema = z
	.string()
	.regex(SAFE_TEXT, "Quotes and control characters cannot go in a HUD file");

const offsetSchema = z.number().int().min(-MAX_UNITS).max(MAX_UNITS);
const sizeSchema = z.number().int().min(0).max(MAX_UNITS);

export const axisPosSchema = z.object({
	align: z.enum(AXIS_ALIGNS),
	offset: offsetSchema,
});

/** Position and size in TF2's 480 unit tall space; only the set axes change. */
export const placementSchema = z.strictObject({
	tall: sizeSchema.optional(),
	wide: sizeSchema.optional(),
	x: axisPosSchema.optional(),
	y: axisPosSchema.optional(),
});

export const fontStyleSchema = z.strictObject({
	/** The id of an entry in the layout's fonts. */
	font: layoutIdSchema,
	outline: z.boolean().optional(),
	shadow: z.boolean().optional(),
	/** Height in 480p units; TF2 scales it to the screen. */
	size: z.number().int().min(4).max(200),
	weight: z.number().int().min(100).max(900).multipleOf(100).optional(),
});

export const panelStyleSchema = z.strictObject({
	colour: hexColourSchema.optional(),
	font: fontStyleSchema.optional(),
	placement: placementSchema.optional(),
	/**
	 * false hides the panel; true keeps it even when the minimal or streamer
	 * switch would hide it. Left out, TF2 decides as usual.
	 */
	visible: z.boolean().optional(),
});

export const settingValueSchema = z.union([
	z.boolean(),
	z.number(),
	safeTextSchema.max(64),
	fontStyleSchema,
]);

export const elementStyleSchema = panelStyleSchema.extend({
	parts: z.record(layoutIdSchema, panelStyleSchema).optional(),
	settings: z.record(layoutIdSchema, settingValueSchema).optional(),
});

export const screenLayoutSchema = z.strictObject({
	elements: z.record(layoutIdSchema, elementStyleSchema),
});

export const fontSourceSchema = z.discriminatedUnion("kind", [
	z.strictObject({
		builtin: z.enum(BUILTIN_FONT_IDS),
		id: layoutIdSchema,
		kind: z.literal("builtin"),
	}),
	z.strictObject({
		/**
		 * The uploaded file's name, shown in the builder. A name only, never a
		 * path: the compiler names the file in the HUD after the font's id.
		 */
		file: safeTextSchema
			.min(1)
			.max(80)
			.refine(isBareFileName, "A file name, not a path"),
		id: layoutIdSchema,
		kind: z.literal("upload"),
	}),
]);

export const THEME_COLOURS = [
	"text",
	"numbers",
	"healthBuffed",
	"healthLow",
	"ammoLow",
	"uberCharged",
] as const;

export const themeSchema = z.strictObject({
	colours: z.partialRecord(z.enum(THEME_COLOURS), hexColourSchema).default({}),
	/** Font ids for the global roles: numbers, text, small print. */
	fonts: z
		.strictObject({
			numbers: layoutIdSchema.optional(),
			small: layoutIdSchema.optional(),
			text: layoutIdSchema.optional(),
		})
		.default({}),
});

/**
 * Designer's switches, same ids as their builder. hitmarker: a mark that
 * flashes on every hit. minmode: hides in-game decoration (backgrounds, the
 * health cross, the class portrait). streamer: hides the server name, friends
 * and avatars. transparent: see-through viewmodels.
 */
export const togglesSchema = z.strictObject({
	hitmarker: z.boolean().default(false),
	minmode: z.boolean().default(false),
	streamer: z.boolean().default(false),
	transparent: z.boolean().default(false),
});

export const RATIO_IDS = ["16x9", "16x10", "4x3"] as const;

const hudLayoutShape = z.strictObject({
	fonts: z.array(fontSourceSchema).max(MAX_FONTS).default([]),
	name: safeTextSchema.trim().min(1).max(48),
	/** The ratio the builder previews; the HUD itself works on every ratio. */
	ratio: z.enum(RATIO_IDS).default("16x9"),
	schemaVersion: z.literal(HUD_LAYOUT_VERSION),
	screens: z.partialRecord(z.enum(SCREEN_IDS), screenLayoutSchema).default({}),
	theme: themeSchema.default({ colours: {}, fonts: {} }),
	toggles: togglesSchema.default({
		hitmarker: false,
		minmode: false,
		streamer: false,
		transparent: false,
	}),
});

/** A layout as stored and posted (defaults may be left out). */
export type HudLayoutInput = z.input<typeof hudLayoutShape>;
/** A validated layout with every default filled in. */
export type HudLayout = z.output<typeof hudLayoutShape>;

/** The versioned layout schema, checked against the catalogue. */
export const hudLayoutSchema = hudLayoutShape.superRefine(checkLayout);
export type ElementStyle = z.output<typeof elementStyleSchema>;
export type PanelStyle = z.output<typeof panelStyleSchema>;
export type PlacementChange = z.output<typeof placementSchema>;
export type FontStyle = z.output<typeof fontStyleSchema>;
export type FontSource = z.output<typeof fontSourceSchema>;
export type SettingValue = z.output<typeof settingValueSchema>;
export type ThemeColour = (typeof THEME_COLOURS)[number];
