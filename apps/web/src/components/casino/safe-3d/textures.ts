/**
 * Pictures painted in code for the safe: the dial face, the brass name
 * plate, a soft dot for shadow and smoke, and speckle for the paint.
 */

import {
	CanvasTexture,
	NoColorSpace,
	RepeatWrapping,
	SRGBColorSpace,
} from "three";
import { STEP } from "./motion";

export function canvasTexture(
	size: number,
	draw: (ctx: CanvasRenderingContext2D, size: number) => void
): CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		draw(ctx, size);
	}
	const texture = new CanvasTexture(canvas);
	texture.colorSpace = SRGBColorSpace;
	texture.anisotropy = 4;
	return texture;
}

/** The site's own typeface, so the dial and plate match the page. */
export function pageFont(): string {
	return getComputedStyle(document.body).fontFamily || "sans-serif";
}

export function dialFace(): CanvasTexture {
	return canvasTexture(512, (ctx, s) => {
		const c = s / 2;
		ctx.fillStyle = "#15171a";
		ctx.beginPath();
		ctx.arc(c, c, c, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = "#efe6cf";
		ctx.fillStyle = "#efe6cf";
		for (let i = 0; i < 50; i += 1) {
			// Clockwise from the top, like the numbers.
			const a = -Math.PI / 2 + (i / 50) * Math.PI * 2;
			const long = i % 5 === 0;
			ctx.lineWidth = long ? 6 : 3;
			ctx.beginPath();
			ctx.moveTo(c + Math.cos(a) * c * 0.94, c + Math.sin(a) * c * 0.94);
			ctx.lineTo(
				c + Math.cos(a) * c * (long ? 0.8 : 0.86),
				c + Math.sin(a) * c * (long ? 0.8 : 0.86)
			);
			ctx.stroke();
		}
		ctx.font = `700 ${s * 0.11}px ${pageFont()}`;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		for (let n = 0; n < 10; n += 1) {
			const a = -Math.PI / 2 + n * STEP;
			ctx.fillText(
				String(n),
				c + Math.cos(a) * c * 0.64,
				c + Math.sin(a) * c * 0.64
			);
		}
	});
}

export function plateText(): CanvasTexture {
	const texture = canvasTexture(512, (ctx, s) => {
		ctx.fillStyle = "#cf9a3c";
		ctx.fillRect(0, 0, s, s);
		ctx.fillStyle = "#3b2c0e";
		ctx.font = `800 ${s * 0.15}px ${pageFont()}`;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillText("titan.tf", s / 2, s / 2 + s * 0.02);
	});
	texture.repeat.set(1, 0.19);
	texture.offset.set(0, 0.405);
	return texture;
}

export function softDot(): CanvasTexture {
	return canvasTexture(128, (ctx, s) => {
		const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
		g.addColorStop(0, "rgba(255,255,255,1)");
		g.addColorStop(1, "rgba(255,255,255,0)");
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, s, s);
	});
}

/** Fine speckle in the paint's roughness, so light breaks up like on metal. */
export function speckle(): CanvasTexture {
	const texture = canvasTexture(256, (ctx, s) => {
		const img = ctx.createImageData(s, s);
		for (let i = 0; i < img.data.length; i += 4) {
			const v = 120 + Math.random() * 70;
			img.data[i] = v;
			img.data[i + 1] = v;
			img.data[i + 2] = v;
			img.data[i + 3] = 255;
		}
		ctx.putImageData(img, 0, 0);
	});
	texture.colorSpace = NoColorSpace;
	texture.wrapS = RepeatWrapping;
	texture.wrapT = RepeatWrapping;
	texture.repeat.set(3, 3);
	return texture;
}
