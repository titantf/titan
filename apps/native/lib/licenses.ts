// Third-party notices of the JS bundle (assets/third-party-notices.json,
// generated from the Android export's source map by
// `bun scripts/supply/notices.ts native`; CI fails when it is stale).
import notices from "@/assets/third-party-notices.json";

const SPDX_SPLIT = /\s+(?:OR|AND)\s+|[()]/u;

export interface LicenseEntry {
	license: string;
	name: string;
	/** License / notice texts the package ships (may be empty). */
	texts: string[];
	version: string;
}

/** Packages sorted by name, texts resolved from the shared table. */
export function licenseEntries(): LicenseEntry[] {
	return notices.packages.map((p) => ({
		license: p.license,
		name: p.name,
		texts: p.text.map((i) => notices.texts[i] ?? ""),
		version: p.version,
	}));
}

/** SPDX pages for a package that ships no license file. */
export function spdxLinks(license: string): string[] {
	return license
		.split(SPDX_SPLIT)
		.map((id) => id.trim())
		.filter(Boolean)
		.map((id) => `https://spdx.org/licenses/${id}.html`);
}
