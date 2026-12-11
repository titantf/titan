// Small offscreen 2D canvases: the sprites and textures the stage paints
// once and then draws or uploads many times.

export interface Canvas2D {
	canvas: HTMLCanvasElement;
	/** Null only where the browser has no 2D canvas. */
	context: CanvasRenderingContext2D | null;
}

/** A blank canvas of this size, with its 2D context. */
export function blankCanvas(width: number, height = width): Canvas2D {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	return { canvas, context: canvas.getContext("2d") };
}

/** A square canvas painted once by `paint`. */
export function paintedCanvas(
	size: number,
	paint: (context: CanvasRenderingContext2D) => void
): HTMLCanvasElement {
	const { canvas, context } = blankCanvas(size);
	if (context) {
		paint(context);
	}
	return canvas;
}

/** A colour stop of a radial gradient: [offset from 0 to 1, CSS colour]. */
export type ColorStop = readonly [number, string];

/** A soft round disc filling a square canvas: a radial gradient from the
 * middle out to the edge. */
export function softDisc(
	size: number,
	stops: readonly ColorStop[]
): HTMLCanvasElement {
	return paintedCanvas(size, (context) => {
		const middle = size / 2;
		const gradient = context.createRadialGradient(
			middle,
			middle,
			0,
			middle,
			middle,
			middle
		);
		for (const [offset, color] of stops) {
			gradient.addColorStop(offset, color);
		}
		context.fillStyle = gradient;
		context.fillRect(0, 0, size, size);
	});
}

/** A canvas filled top to bottom with a gradient from `top` to `bottom`. */
export function verticalGradient(
	height: number,
	top: string,
	bottom: string
): HTMLCanvasElement {
	const { canvas, context } = blankCanvas(2, height);
	if (context) {
		const gradient = context.createLinearGradient(0, 0, 0, height);
		gradient.addColorStop(0, top);
		gradient.addColorStop(1, bottom);
		context.fillStyle = gradient;
		context.fillRect(0, 0, 2, height);
	}
	return canvas;
}
