// Renders scenes.mjs into the files the installer bundlers read:
//   src-tauri/windows/installer-sidebar[-125|-150|-200].bmp  NSIS welcome and finish
//   src-tauri/windows/installer-header[-125|-150|-200].bmp   NSIS inner pages and uninstaller
//   src-tauri/windows/wix-dialog.bmp, wix-banner.bmp         MSI
//   src-tauri/windows/installer-icon.ico                     setup and uninstaller icon
//   src-tauri/icons/icon.ico                                 the app's own icon (same frames)
//   src-tauri/icons/source.png                               1024 px source for `tauri icon`
//   src-tauri/icons/tray-16|20|24|32.png                     tray icon, one per display scale
//   src-tauri/macos/dmg-background.png, dmg-background@2x.png
// Each picture also gets its .svg source next to it. The outputs are committed
// and no build runs this script. Run it after changing scenes.mjs:
//   bun scripts/installer-art/render.mjs            (from apps/desktop)
// To refresh the app's PNG and .icns icons, run `bun tauri icon
// src-tauri/icons/source.png` first, then this script, so icon.ico keeps the
// sharp per-size frames drawn here.
// The renderer is resvg. It is not a dependency of the repo, so point
// RESVG at any copy of @resvg/resvg-js (for example one added to a scratch
// folder with `bun add @resvg/resvg-js`):
//   RESVG=<folder>/node_modules/@resvg/resvg-js/index.js bun scripts/installer-art/render.mjs
// NSIS and WiX read 24-bit bottom-up BMPs only, so those are written by hand.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
	C,
	dmg,
	header,
	mark,
	sidebar,
	wixBanner,
	wixDialog,
} from "./scenes.mjs";

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const WIN = "src-tauri/windows";
const MAC = "src-tauri/macos";

/** Windows display scales the wizard art is drawn for (see installer-hooks.nsh). */
export const SCALES = [
	[1, ""],
	[1.25, "-125"],
	[1.5, "-150"],
	[2, "-200"],
];

async function loadResvg() {
	const from = process.env.RESVG;
	try {
		const mod = await import(
			from ? pathToFileURL(from).href : "@resvg/resvg-js"
		);
		return mod.Resvg ?? mod.default.Resvg;
	} catch {
		console.error(
			"resvg not found: set RESVG to the index.js of a @resvg/resvg-js copy (see the top of this file)."
		);
		process.exit(1);
	}
}

/** 24-bit BMP (BITMAPINFOHEADER, bottom-up, rows padded to 4 bytes). */
export function bmp({ width, height, rgba }) {
	const row = Math.ceil((width * 3) / 4) * 4;
	const size = 54 + row * height;
	const out = Buffer.alloc(size);
	out.write("BM", 0, "ascii");
	out.writeUInt32LE(size, 2);
	out.writeUInt32LE(54, 10);
	out.writeUInt32LE(40, 14);
	out.writeInt32LE(width, 18);
	out.writeInt32LE(height, 22);
	out.writeUInt16LE(1, 26);
	out.writeUInt16LE(24, 28);
	out.writeUInt32LE(row * height, 34);
	out.writeInt32LE(2835, 38);
	out.writeInt32LE(2835, 42);
	for (let y = 0; y < height; y += 1) {
		const dst = 54 + (height - 1 - y) * row;
		for (let x = 0; x < width; x += 1) {
			const src = (y * width + x) * 4;
			out[dst + x * 3] = rgba[src + 2];
			out[dst + x * 3 + 1] = rgba[src + 1];
			out[dst + x * 3 + 2] = rgba[src];
		}
	}
	return out;
}

/**
 * The app, setup and uninstaller icon: the brand kit icon
 * (apps/web/public/brand/kit/icon/titan-icon-black.svg), the white mark on a
 * black tile with the kit's rounded corners, drawn as vectors at each size.
 * The tile keeps a see-through margin (1/16 of the icon, at least 1 px), so it
 * never touches the edge of the title bar, taskbar or setup file. The mark
 * keeps the kit's clear space (the pommel ring's width, LOGO_CLEAR in
 * scenes.mjs) inside the tile. At 32 px and under it is drawn a little larger,
 * still clear of that space, so it reads instead of blurring.
 */
export const ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];
/** The mark's height in the brand kit icon, as a share of the tile. */
const KIT_MARK = 0.669;
const SMALL_MARK = 0.78;
const TILE_RADIUS = 240 / 1080;

export function iconSvg(size) {
	const margin = Math.max(1, Math.round(size / 16));
	const tile = size - 2 * margin;
	const h = tile * (size <= 32 ? SMALL_MARK : KIT_MARK);
	const top = margin + (tile - h) / 2;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect x="${margin}" y="${margin}" width="${tile}" height="${tile}" rx="${tile * TILE_RADIUS}" fill="${C.black}"/>${mark({ x: size / 2, y: top, h }, C.white)}</svg>`;
}

/**
 * The tray icon, one picture per size Windows draws the notification area at:
 * 16 px at 100 % display scale, 20 at 125 %, 24 at 150 %, 32 at 200 %
 * (tray.rs picks one). It is the app icon's black tile, so it matches the
 * taskbar button next to it. The tile reads on a light taskbar and the white
 * sword on a dark one.
 *
 * The full mark's thin outlines blur to grey at these sizes, so the sword is
 * drawn here pixel by pixel from the mark's parts: the hilt, the crossguard
 * and its wings, the wings' legs down to the foot, and the blade with its
 * point. Every edge falls on a whole pixel. `#` is white, `+` a softer white
 * for the point, and each map starts at the row in TRAY_TOP.
 */
export const TRAY_SIZES = [16, 20, 24, 32];
const TRAY_TOP = { 16: 2, 20: 3, 24: 4, 32: 4 };
const TRAY_GLYPH = {
	16: [
		".......##.......",
		".......##.......",
		".......##.......",
		"...##########...",
		"...###.##.###...",
		".....#.##.#.....",
		".....#.##.#.....",
		".....#.##.#.....",
		".....#.##.#.....",
		".....#.##.#.....",
		".....######.....",
		".......++.......",
	],
	20: [
		".........##.........",
		".........##.........",
		".........##.........",
		".....##########.....",
		".....###.##.###.....",
		".......#.##.#.......",
		".......#.##.#.......",
		".......#.##.#.......",
		".......#.##.#.......",
		".......#.##.#.......",
		".......#.##.#.......",
		".......######.......",
		".........##.........",
		".........++.........",
	],
	24: [
		"...........##...........",
		"...........##...........",
		"...........##...........",
		"...........##...........",
		"......############......",
		"......####.##.####......",
		".........#.##.#.........",
		".........#.##.#.........",
		".........#.##.#.........",
		".........#.##.#.........",
		".........#.##.#.........",
		".........#.##.#.........",
		".........#.##.#.........",
		".........######.........",
		"...........##...........",
		"...........++...........",
	],
	32: [
		"...............##...............",
		"..............#..#..............",
		"...............##...............",
		"...............##...............",
		"...............##...............",
		"...............##...............",
		"............########............",
		".......##################.......",
		".......#....#..##..#....#.......",
		".......######..##..######.......",
		"............#..##..#............",
		"............#..##..#............",
		"............#..##..#............",
		"............#..##..#............",
		"............#..##..#............",
		"............#.####.#............",
		"............#.####.#............",
		"............#.####.#............",
		"............#.####.#............",
		"............#.####.#............",
		"............########............",
		"..............####..............",
		"...............##...............",
		"...............++...............",
	],
};

export function trayIconSvg(size) {
	const margin = Math.max(1, Math.round(size / 16));
	const tile = size - 2 * margin;
	let sword = "";
	TRAY_GLYPH[size].forEach((row, i) => {
		const y = TRAY_TOP[size] + i;
		for (const { 0: run, index: x } of row.matchAll(/#+|\++/gu)) {
			const soft = run[0] === "+" ? ' fill-opacity="0.55"' : "";
			sword += `<rect x="${x}" y="${y}" width="${run.length}" height="1"${soft}/>`;
		}
	});
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect x="${margin}" y="${margin}" width="${tile}" height="${tile}" rx="${tile * TILE_RADIUS}" fill="${C.black}"/><g fill="${C.white}" shape-rendering="crispEdges">${sword}</g></svg>`;
}

/** An .ico of PNG frames (Windows Vista and later read PNG frames at every size). */
export function ico(frames) {
	const head = Buffer.alloc(6 + 16 * frames.length);
	head.writeUInt16LE(1, 2);
	head.writeUInt16LE(frames.length, 4);
	let offset = head.length;
	frames.forEach(({ size, png }, i) => {
		const e = 6 + 16 * i;
		head[e] = size >= 256 ? 0 : size;
		head[e + 1] = size >= 256 ? 0 : size;
		head.writeUInt16LE(1, e + 4);
		head.writeUInt16LE(32, e + 6);
		head.writeUInt32LE(png.length, e + 8);
		head.writeUInt32LE(offset, e + 12);
		offset += png.length;
	});
	return Buffer.concat([head, ...frames.map((f) => f.png)]);
}

async function main() {
	const Resvg = await loadResvg();
	const raster = (svgText, zoom) => {
		const image = new Resvg(svgText, {
			fitTo: { mode: "zoom", value: zoom },
			background: "#ffffff",
		}).render();
		return {
			width: image.width,
			height: image.height,
			rgba: image.pixels,
			png: image.asPng(),
		};
	};
	const write = (rel, data) => {
		const file = join(desktop, rel);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, data);
		console.log(`wrote ${rel}`);
	};
	const wizard = (name, svgText, base) => {
		write(`${WIN}/${name}.svg`, svgText);
		for (const [zoom, suffix] of SCALES) {
			const img = raster(svgText, zoom);
			const want = [Math.round(base[0] * zoom), Math.round(base[1] * zoom)];
			if (img.width !== want[0] || img.height !== want[1]) {
				throw new Error(
					`${name}${suffix}: ${img.width}x${img.height}, expected ${want.join("x")}`
				);
			}
			write(`${WIN}/${name}${suffix}.bmp`, bmp(img));
		}
	};

	wizard("installer-sidebar", sidebar(), [164, 314]);
	wizard("installer-header", header(), [150, 57]);
	for (const [name, art] of [
		["wix-dialog", wixDialog()],
		["wix-banner", wixBanner()],
	]) {
		write(`${WIN}/${name}.svg`, art);
		write(`${WIN}/${name}.bmp`, bmp(raster(art, 1)));
	}
	const disk = dmg();
	write(`${MAC}/dmg-background.svg`, disk);
	write(`${MAC}/dmg-background.png`, raster(disk, 1).png);
	write(`${MAC}/dmg-background@2x.png`, raster(disk, 2).png);

	const icon = (size) =>
		new Resvg(iconSvg(size), { fitTo: { mode: "original" } }).render().asPng();
	const frames = ICON_SIZES.map((size) => ({ size, png: icon(size) }));
	write(`${WIN}/installer-icon.ico`, ico(frames));
	write("src-tauri/icons/icon.ico", ico(frames));
	write("src-tauri/icons/source.png", icon(1024));
	for (const size of TRAY_SIZES) {
		const svgText = trayIconSvg(size);
		write(
			`src-tauri/icons/tray-${size}.png`,
			new Resvg(svgText, { fitTo: { mode: "original" } }).render().asPng()
		);
	}
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
	await main();
}
