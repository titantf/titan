/**
 * The folders of public/ with files that a page loads by itself. A file name at
 * the end is not enough: "/u/a.png" is a page, and pages have a pace.
 */
const FILE_FOLDER =
	/^\/(?:arcade|art|avatars|badges-3d|brand|demo|downloads|email|events|flags|fonts|hud|landing|launcher|legends|level-badges|looks|maps|og|packs|servers|site-themes|themes|trophies-3d|wardrobe)\//;

/**
 * The kinds of files a page loads by itself: pictures, fonts, styles, 3D models
 * and game data. Not text such as .md or .xml: crawlers read those like pages.
 */
const PAGE_FILE =
	/\.(?:avif|bin|css|gif|glb|ico|jpe?g|js|json|mp3|mp4|ogg|png|svg|ttf|wasm|webm|webp|woff2?)$/i;

/** Is this the address of a file, not of a page (src/proxy.ts)? */
export const isPublicFile = (pathname: string): boolean =>
	pathname === "/title-globes.svg" ||
	(FILE_FOLDER.test(pathname) && PAGE_FILE.test(pathname));
