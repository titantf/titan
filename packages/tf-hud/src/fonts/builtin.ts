// Fonts every TF2 install can draw without shipping a file: the families TF2
// registers from tf/resource, and the system fonts its own scheme uses.

export const BUILTIN_FONTS = [
	{ family: "TF2 Build", id: "tf2build", name: "TF2 Build" },
	{ family: "TF2 Secondary", id: "tf2secondary", name: "TF2 Secondary" },
	{ family: "TF2 Professor", id: "tf2professor", name: "TF2 Professor" },
	{ family: "TF2", id: "tf2", name: "TF2" },
	{ family: "Verdana", id: "verdana", name: "Verdana" },
	{ family: "Tahoma", id: "tahoma", name: "Tahoma" },
	{ family: "Arial", id: "arial", name: "Arial" },
	{ family: "Trebuchet MS", id: "trebuchet", name: "Trebuchet MS" },
	{ family: "Courier New", id: "couriernew", name: "Courier New" },
] as const;

export type BuiltinFontId = (typeof BUILTIN_FONTS)[number]["id"];

export const BUILTIN_FONT_IDS = BUILTIN_FONTS.map((font) => font.id) as [
	BuiltinFontId,
	...BuiltinFontId[],
];

export function builtinFamily(id: BuiltinFontId): string {
	const font = BUILTIN_FONTS.find((entry) => entry.id === id);
	if (!font) {
		throw new Error(`Unknown built in font ${id}`);
	}
	return font.family;
}

/**
 * The global font roles: each replaces one family everywhere TF2's scheme
 * uses it, so one choice restyles every screen.
 */
export const FONT_ROLES = {
	numbers: ["TF2 Build"],
	small: ["Verdana"],
	text: ["TF2 Secondary", "TF2"],
} as const;

export type FontRole = keyof typeof FONT_ROLES;
