/**
 * The banner's anchor on /downloads, for links from other pages. Here, not
 * beside the banner: a page that only links there must not load its code.
 */
export const LAUNCHER_ANCHOR = "titan-launcher";

/**
 * Words of the Titan Launcher banners, in one place for every form and their
 * tests. Each claim is what apps/desktop does today (apps/desktop/README.md).
 */
export const LAUNCHER_COPY = {
	body: "Titan's maps, models and sounds are on your PC before you join.",
	button: "Download",
	copySha256: "Copy the SHA-256 of the",
	docsLabel: "What the launcher does",
	eyebrow: "Titan Launcher",
	files: "All files and their checksums",
	portable: "Runs from a folder or USB stick, nothing installed.",
	releasesLabel: "What changed in each version",
	sha256: "SHA-256",
	title: "Join without the wait",
	unnotarizedMac:
		"macOS blocks the first open because the app is not notarized yet. Open it once, then choose Open Anyway in System Settings > Privacy & Security.",
	unsignedWindows:
		"Windows warns about an unknown publisher because the installer is not signed yet. Choose More info, then Run anyway. To make sure it is our file, compare its checksum first.",
} as const;
