// @hype/tf-hud/server: the parts that need Node (file system, zlib). The
// compiler, the zip writer and reader, the extracted TF2 base and the VPK
// reader that fills it.

export {
	DEFAULT_HUD_BASE_DIR,
	HUD_BASE_MANIFEST,
	type HudBase,
	type HudBaseManifest,
	hudBaseExists,
	openHudBaseDir,
} from "./base/base-dir";
export {
	type CompiledHud,
	type CompileOptions,
	compileHud,
	hudFolderName,
	PRISTINE_ROOT,
} from "./compile/compile";
export {
	describeDefaults,
	type ElementDefaults,
	type HudDefaults,
	missingPanels,
	type PanelDefaults,
	type SettingDefaults,
} from "./compile/defaults";
export { HudCompileError } from "./compile/errors";
export { packHud } from "./compile/package";
export type { SchemeFontDefaults } from "./compile/scheme-defaults";
export { openVpk, type VpkArchive } from "./vpk/vpk";
export { readZip, writeZip, type ZipEntry } from "./zip/zip";
