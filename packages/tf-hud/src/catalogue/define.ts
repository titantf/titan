// Small builders that keep the screen tables one line per panel.

import type {
	ElementDef,
	ElementKind,
	Paint,
	PanelDef,
	PanelFlags,
	PanelRef,
	SettingDef,
	SettingType,
} from "./types";

export const HUDLAYOUT = "scripts/hudlayout.res";

/** The game path of a resource/ui panel file. */
export function ui(name: string): string {
	return `resource/ui/${name.toLowerCase()}.res`;
}

type PathSpec = string | readonly string[];

function path(spec: PathSpec): readonly string[] {
	return typeof spec === "string" ? [spec] : spec;
}

export interface PanelOptions extends PanelFlags {
	create?: Readonly<Record<string, string>>;
	file?: string;
	shadow?: PathSpec;
}

function panelDef(
	id: string,
	name: string,
	panel: PathSpec,
	paint: Paint,
	options: PanelOptions
): PanelDef {
	const { shadow, ...rest } = options;
	return {
		...rest,
		id,
		name,
		paint,
		panel: path(panel),
		...(shadow ? { shadow: path(shadow) } : {}),
	};
}

export function part(
	id: string,
	name: string,
	panel: PathSpec,
	paint: Paint,
	options: PanelOptions = {}
): PanelDef {
	return panelDef(id, name, panel, paint, options);
}

export interface ElementOptions extends PanelOptions {
	also?: readonly PanelRef[];
	paint?: Paint;
	parts?: readonly PanelDef[];
	partsFile?: string;
	settings?: readonly SettingDef[];
}

export function element(
	id: string,
	kind: ElementKind,
	name: string,
	file: string,
	panel: PathSpec,
	options: ElementOptions = {}
): ElementDef {
	const {
		also,
		paint = "none",
		parts = [],
		partsFile,
		settings = [],
		...rest
	} = options;
	return {
		...panelDef(id, name, panel, paint, rest),
		...(also ? { also } : {}),
		file,
		kind,
		parts,
		...(partsFile ? { partsFile } : {}),
		settings,
	};
}

/** A plain frame from hudlayout.res: position and size only. */
export function frame(
	id: string,
	kind: ElementKind,
	name: string,
	panel: string,
	options: ElementOptions = {}
): ElementDef {
	return element(id, kind, name, HUDLAYOUT, panel, options);
}

export function setting(
	id: string,
	name: string,
	key: string,
	type: SettingType,
	options: { max?: number; min?: number; targets?: readonly PanelRef[] } = {}
): SettingDef {
	return { id, key, name, type, ...options };
}

/** A label of text in one panel and one shadow, the common TF2 pair. */
export function shadowed(
	id: string,
	name: string,
	panel: string,
	flags: PanelFlags = {}
): PanelDef {
	return part(id, name, panel, "text", { ...flags, shadow: `${panel}Shadow` });
}
