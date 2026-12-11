// Titan Desktop installer art, drawn as SVG (render.mjs turns it into the
// bitmaps the installers read). One scene everywhere: the titan.tf mark on a
// black night sky, a Titan blue fort wall with its gate, and a capture point
// in front of it with a RED flag, a supply crate and an ammo box. Flat fills
// in the brand kit colours only (apps/web/public/brand/kit/README.txt), no
// text, so no font is needed and nothing depends on the build machine.

/** Brand kit colours. Titan blue is light: the mark on it is ink, never white. */
export const C = {
	black: "#000000",
	blue: "#4BDEFF",
	blueDeep: "#1FA9CC",
	blueShade: "#2EC4E8",
	bluePale: "#B7F2FF",
	ink: "#111921",
	white: "#FFFFFF",
	red: "#B8383B",
	yellow: "#E7B53C",
	yellowDeep: "#B98A1F",
	green: "#729E42",
	greenDeep: "#557A2E",
};

/** The sword mark (brand kit logo/titan-mark-*.svg), viewBox 130 -12 820 1088. */
const MARK_BOX = { x: 130, y: -12, w: 820, h: 1088 };

// A scene's own <svg> wrapper, stripped when it is nested in a wider picture.
const SVG_OPEN = /^<svg[^>]*>/u;
const SVG_CLOSE = /<\/svg>\s*$/u;
function markBody(color) {
	return (
		`<g fill="${color}" stroke="${color}" stroke-linecap="round" stroke-linejoin="round" stroke-width="5"><path d="M532.2 1024.5 451.2 910.8 484 355.8l48.3-11.7z"/><path d="M484 355.8 368.7 331.4l21.5-64.8c.7-2 2.5-3.4 4.6-3.4l142-4.7z"/><path d="M542.2 1024.5V344.1l48.3 11.7 32.8 555z"/><path d="m590.5 355.7-53.7-97.2 142.9 4.7c2.1.1 3.9 1.4 4.6 3.4l21.5 64.8z"/></g>` +
		`<g fill="none" stroke="${color}" stroke-linejoin="round" stroke-width="20"><path d="M493.3 258.5v-144M581.3 258.5v-144"/><circle cx="536.8" cy="97.8" r="42.3" stroke-width="40"/><path d="m613.3 912.6 129.3-23.7c1-.2 1.8-1.2 1.6-2.2l-51.4-420.4c-.1-1 .5-2 1.5-2.2l188-43.2c.9-.2 1.6-1 1.6-1.9V297.2c0-1.3-1.2-2.2-2.4-2l-175.7 36.1-115.3 24.4"/><path d="m456.7 910.8-119.3-21.9c-1-.2-1.8-1.2-1.6-2.2l51.4-420.4c.1-1-.5-2-1.5-2.2l-188-43.2c-.9-.2-1.6-1-1.6-1.9V297.2c0-1.3 1.2-2.2 2.4-2l175.7 36.1L484 355.8"/><path d="m743.9 884.1-36.7-419.7M336.1 884.1l36.7-419.7" stroke-linecap="round"/></g>`
	);
}

/**
 * Where the mark sits in each picture: centre x, top y and height. The brand
 * kit's clear space is the pommel ring's width (about 0.115 of the mark's
 * height) on every side; logoClearBox() gives that box and the scenes keep
 * every other shape out of it.
 */
export const LOGO = {
	sidebar: { x: 82, y: 26, h: 74 },
	header: { x: 26, y: 10, h: 37 },
	dmg: { x: 330, y: 18, h: 76 },
};
export const LOGO_CLEAR = 0.115;

export function markWidth(h) {
	return (h * MARK_BOX.w) / MARK_BOX.h;
}

export function logoClearBox({ x, y, h }) {
	const w = markWidth(h);
	const pad = h * LOGO_CLEAR;
	return [x - w / 2 - pad, y - pad, x + w / 2 + pad, y + h + pad];
}

export function mark({ x, y, h }, color = C.white) {
	const s = h / MARK_BOX.h;
	const left = x - (MARK_BOX.w * s) / 2;
	return `<g transform="translate(${r(left)} ${r(y)}) scale(${r(s, 5)}) translate(${-MARK_BOX.x} ${-MARK_BOX.y})">${markBody(color)}</g>`;
}

function r(n, d = 2) {
	return Number(n.toFixed(d));
}

function svg(width, height, body) {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>\n`;
}

/**
 * The fort wall: a Titan blue block from `top` down, with square merlons along
 * its top edge (merlon m wide, gap g, h tall). Returns a closed path.
 */
function wall(x0, x1, top, bottom, { m = 14, g = 10, h = 9, phase = 0 } = {}) {
	let d = `M${x0} ${bottom}V${top}`;
	let x = x0 - phase;
	while (x < x1) {
		const a = Math.max(x, x0);
		const b = Math.min(x + m, x1);
		if (b > a) {
			d += `H${r(a)}V${r(top - h)}H${r(b)}V${top}`;
		}
		x += m + g;
	}
	return `<path d="${d}H${x1}V${bottom}Z" fill="${C.blue}"/>`;
}

/** A round-topped gate in the wall, centred on x: ink inside, or `inside` (the disk image's lighter gates keep Finder's icon labels readable). */
function gate(x, base, w, h, inside = C.ink) {
	const half = w / 2;
	return (
		`<path d="M${r(x - half)} ${base}V${r(base - h + half)}A${half} ${half} 0 0 1 ${r(x + half)} ${r(base - h + half)}V${base}Z" fill="${C.blueShade}"/>` +
		`<path d="M${r(x - half + 6)} ${base}V${r(base - h + half)}A${half - 6} ${half - 6} 0 0 1 ${r(x + half - 6)} ${r(base - h + half)}V${base}Z" fill="${inside}"/>`
	);
}

/** Wall slits: thin dark windows, [x, y] of each top. */
function slits(points, h = 12) {
	return points
		.map(
			([x, y]) =>
				`<rect x="${x - 2}" y="${y}" width="4" height="${h}" rx="2" fill="${C.blueDeep}"/>`
		)
		.join("");
}

/** The ground: ink below `y`, with the capture point's yellow disc on it. */
function ground(width, height, y, cx, rx, ry) {
	return (
		`<rect y="${y}" width="${width}" height="${height - y}" fill="${C.ink}"/>` +
		`<ellipse cx="${cx}" cy="${y + 1}" rx="${rx + 4}" ry="${ry + 3}" fill="${C.yellowDeep}"/>` +
		`<ellipse cx="${cx}" cy="${y}" rx="${rx}" ry="${ry}" fill="${C.yellow}"/>`
	);
}

/** The capture flag: ink pole from the ground up, RED pennant near the top. */
function flag(x, base, tall, size = 1) {
	const top = base - tall;
	const w = 26 * size;
	const h = 18 * size;
	return (
		`<rect x="${r(x - 1.6 * size)}" y="${r(top)}" width="${r(3.2 * size)}" height="${r(tall)}" rx="${r(1.6 * size)}" fill="${C.ink}"/>` +
		`<circle cx="${x}" cy="${r(top)}" r="${r(3.4 * size)}" fill="${C.yellow}"/>` +
		`<path d="M${r(x + 1.6 * size)} ${r(top + 3 * size)}h${r(w)}l${r(-6 * size)} ${r(h / 2)}l${r(6 * size)} ${r(h / 2)}h${r(-w)}z" fill="${C.red}"/>`
	);
}

/** A supply crate: yellow box, darker frame and an X brace, bottom-left corner at (x, base). */
function crate(x, base, s) {
	const y = base - s;
	const f = r(s * 0.16);
	return (
		`<rect x="${x}" y="${r(y)}" width="${s}" height="${s}" rx="2" fill="${C.yellowDeep}"/>` +
		`<rect x="${r(x + f)}" y="${r(y + f)}" width="${r(s - 2 * f)}" height="${r(s - 2 * f)}" fill="${C.yellow}"/>` +
		`<path d="M${r(x + f)} ${r(y + f)}L${r(x + s - f)} ${r(base - f)}M${r(x + s - f)} ${r(y + f)}L${r(x + f)} ${r(base - f)}" stroke="${C.yellowDeep}" stroke-width="${f}" fill="none"/>`
	);
}

/** An ammo box: green, with a lid line and a yellow round on the lid. */
function ammo(x, base, w, h) {
	const y = base - h;
	return (
		`<rect x="${x}" y="${r(y)}" width="${w}" height="${h}" rx="2" fill="${C.green}"/>` +
		`<rect x="${x}" y="${r(y)}" width="${w}" height="${r(h * 0.3)}" rx="2" fill="${C.greenDeep}"/>` +
		`<rect x="${r(x + w * 0.38)}" y="${r(y + h * 0.48)}" width="${r(w * 0.24)}" height="${r(h * 0.36)}" rx="${r(w * 0.12)}" fill="${C.yellow}"/>`
	);
}

/** The welcome and finish pages' sidebar, 164 x 314. */
export function sidebar(width = 164, height = 314) {
	const groundY = 270;
	return svg(
		width,
		height,
		`<rect width="${width}" height="${height}" fill="${C.black}"/>` +
			mark(LOGO.sidebar) +
			wall(0, width, 150, groundY, { m: 15, g: 11, h: 10, phase: 3 }) +
			`<rect x="0" y="118" width="38" height="${groundY - 118}" fill="${C.blue}"/>` +
			wall(-4, 38, 118, 150, { m: 10, g: 7, h: 8 }) +
			slits([
				[19, 132],
				[19, 176],
			]) +
			slits([[140, 170]]) +
			gate(96, groundY, 50, 78) +
			ground(width, height, groundY, 96, 58, 7) +
			flag(96, groundY, 106) +
			crate(20, groundY + 10, 28) +
			ammo(132, groundY + 8, 26, 18)
	);
}

/** The banner on every other page and on the uninstaller, 150 x 57, kept on the right. */
export function header(width = 150, height = 57) {
	const groundY = 50;
	return svg(
		width,
		height,
		`<rect width="${width}" height="${height}" fill="${C.black}"/>` +
			mark(LOGO.header) +
			wall(58, width, 30, groundY, { m: 9, g: 6, h: 6, phase: 1 }) +
			gate(112, groundY, 22, 26) +
			ground(width, height, groundY, 112, 26, 3.5) +
			flag(112, groundY, 40, 0.62) +
			crate(66, groundY + 4, 13) +
			ammo(136, groundY + 3, 12, 9)
	);
}

/** MSI welcome and finish pages, 493 x 312: the sidebar on the left, white for the text. */
export function wixDialog(width = 493, height = 312) {
	const art = sidebar(164, 312).replace(SVG_OPEN, "").replace(SVG_CLOSE, "");
	return svg(
		width,
		height,
		`<rect width="${width}" height="${height}" fill="${C.white}"/><svg width="164" height="312" viewBox="0 0 164 312" preserveAspectRatio="xMidYMax slice">${art}</svg>`
	);
}

/** MSI top banner, 493 x 58: white for the page title, the header art on the right. */
export const WIX_BANNER_ART_X = 493 - 150;
export function wixBanner(width = 493, height = 58) {
	const art = header(150, 58).replace(SVG_OPEN, "").replace(SVG_CLOSE, "");
	return svg(
		width,
		height,
		`<rect width="${width}" height="${height}" fill="${C.white}"/><g transform="translate(${WIX_BANNER_ART_X} 0)">${art}</g>`
	);
}

/**
 * The macOS disk image window, 660 x 400, with the app at (170, 196) and the
 * Applications folder at (490, 196) (tauri.conf.json bundle.macOS.dmg). Each
 * icon stands in a gate, and a dotted arc shows the drag from one to the other.
 */
export function dmg(
	width = 660,
	height = 400,
	slots = [
		[170, 196],
		[490, 196],
	]
) {
	const groundY = 330;
	const [[ax, ay], [bx]] = slots;
	const arcY = ay - 4;
	return svg(
		width,
		height,
		`<rect width="${width}" height="${height}" fill="${C.black}"/>` +
			mark(LOGO.dmg) +
			wall(0, width, 122, groundY, { m: 22, g: 16, h: 12, phase: 8 }) +
			slits(
				[
					[40, 150],
					[620, 150],
					[330, 252],
				],
				18
			) +
			gate(ax, groundY, 150, 190, C.bluePale) +
			gate(bx, groundY, 150, 190, C.bluePale) +
			`<path d="M${ax + 84} ${arcY} Q330 ${arcY - 62} ${bx - 84} ${arcY}" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linecap="round" stroke-dasharray="0.1 14"/>` +
			`<path d="M${bx - 98} ${arcY - 14} L${bx - 84} ${arcY} L${bx - 102} ${arcY + 6}" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>` +
			ground(width, height, groundY, 330, 300, 9) +
			flag(330, groundY, 92, 1.3) +
			crate(36, groundY + 18, 40) +
			ammo(588, groundY + 14, 38, 26)
	);
}
