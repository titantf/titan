/**
 * The picture of the app in the banner on /downloads: a capture of the
 * installed Titan Desktop window (never a browser preview or drawn art),
 * saved under apps/web/public/launcher and listed here with its pixel size.
 * While it is null the banner shows the Titan mark in its place, so the
 * banner is complete either way.
 */
export interface LauncherShot {
	alt: string;
	height: number;
	src: string;
	width: number;
}

export const LAUNCHER_SHOT: LauncherShot | null = null;
