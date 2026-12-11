/**
 * Launcher feed layout for scripts/release/desktop-assets.ts: where the
 * entries of latest.json point. Pure helpers, no file access.
 *
 * The website promo (apps/web/src/lib/launcher/feed.ts) reads latest.json
 * from the downloads origin and accepts an entry only when its url is
 * `<origin>/launcher/releases/<version>/<file>`, the folder the R2 bucket
 * writes once per release. Without a base url the entries keep pointing at
 * the GitHub release, which the updater reads today.
 */

/** The release folder on the downloads origin, as the promo checks it. */
export const RELEASES_PATH = "/launcher/releases/";

/** Plain semver: the folder name the promo derives from latest.json. */
const SEMVER =
	/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;

/** `https://downloads.titan.tf/` becomes `https://downloads.titan.tf`; anything with a path, query or login fails. */
export function downloadsOrigin(value: string): string {
	if (!URL.canParse(value)) {
		throw new Error(`--base-url is not a URL: ${value}`);
	}
	const url = new URL(value);
	if (
		url.protocol !== "https:" ||
		url.username ||
		url.password ||
		url.pathname !== "/" ||
		url.search ||
		url.hash
	) {
		throw new Error(`--base-url must be a bare https origin: ${value}`);
	}
	return url.origin;
}

/**
 * The url builder for one release's files, checked once: GitHub release
 * download urls by default, the downloads origin's release folder when a
 * base url is given (then the version must be plain semver, the folder name).
 */
export function releaseUrls(input: {
	baseUrl?: string;
	repo: string;
	tag: string;
	version: string;
}): (file: string) => string {
	const base =
		input.baseUrl === undefined
			? `https://github.com/${input.repo}/releases/download/${encodeURIComponent(input.tag)}/`
			: `${downloadsOrigin(input.baseUrl)}${RELEASES_PATH}${releaseFolder(input.version)}/`;
	return (file) => `${base}${encodeURIComponent(file)}`;
}

/**
 * Tauri v2 bundle names by file suffix, as in tauri-action's
 * `<os>-<arch>-<bundle>` keys. tauri-cli signs these when
 * `createUpdaterArtifacts` is true (NSIS, MSI, AppImage, deb, rpm and the
 * macOS updater tarball). It never signs the .dmg: the release key holder
 * signs it by hand so the website can offer it (`darwin-aarch64-dmg`). The
 * macOS updater reads only `<os>-<arch>-app` and `<os>-<arch>`, never a
 * `-dmg` key.
 */
const BUNDLES: readonly (readonly [suffix: string, bundle: string])[] = [
	["-setup.exe", "nsis"],
	[".msi", "msi"],
	[".AppImage", "appimage"],
	[".deb", "deb"],
	[".rpm", "rpm"],
	[".app.tar.gz", "app"],
	[".dmg", "dmg"],
];

/** The Tauri bundle name of a release file, or null for anything else. */
export function bundleOf(name: string): string | null {
	return BUNDLES.find(([suffix]) => name.endsWith(suffix))?.[1] ?? null;
}

/**
 * The bundle-keyed entries of one platform: every staged bundle with its
 * `.sig` beside it, keyed `<key>-<bundle>` (`linux-x86_64-deb`). A bundle
 * without a signature gets no entry: the updater and the promo both need one.
 */
export function signedBundles(
	names: readonly string[],
	key: string
): { file: string; key: string }[] {
	return names
		.flatMap((file) => {
			const bundle = bundleOf(file);
			return bundle && names.includes(`${file}.sig`)
				? [{ file, key: `${key}-${bundle}` }]
				: [];
		})
		.sort((a, b) => a.key.localeCompare(b.key));
}

/** Installer kinds a visitor runs, the promo's list; each gets a sidecar. */
const INSTALLER = /\.(?:exe|msi|appimage|deb|rpm|dmg)$/iu;

export const isInstaller = (name: string) => INSTALLER.test(name);

/** `<file>.sha256` beside an installer: where the promo reads a hash the feed lacks. */
export const SIDECAR_SUFFIX = ".sha256";

/** One line of sha256sum output: a sidecar's body and a SHA256SUMS row. */
export const sha256sumLine = (sha256: string, name: string) =>
	`${sha256}  ${name}\n`;

function releaseFolder(version: string): string {
	if (!SEMVER.test(version)) {
		throw new Error(
			`--version must be plain semver with --base-url: ${version}`
		);
	}
	return version;
}
