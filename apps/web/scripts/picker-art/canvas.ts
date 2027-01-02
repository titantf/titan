/** An empty canvas and its pen. */
export function sheet(
	width: number,
	height: number
): { canvas: HTMLCanvasElement; ink: CanvasRenderingContext2D } {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ink = canvas.getContext("2d", { willReadFrequently: true });
	if (!ink) {
		throw new Error("no canvas to draw on");
	}
	return { canvas, ink };
}

export function pixelsOf(canvas: HTMLCanvasElement): ImageData {
	const ink = canvas.getContext("2d");
	if (!ink) {
		throw new Error("no canvas to read");
	}
	return ink.getImageData(0, 0, canvas.width, canvas.height);
}

/** The canvas as a webp, base64. */
export function webpOf(canvas: HTMLCanvasElement, quality: number): string {
	const picture = canvas.toDataURL("image/webp", quality);
	return picture.slice(picture.indexOf(",") + 1);
}
