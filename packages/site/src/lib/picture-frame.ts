/** One frame of a picture that plays by itself, for players who want no motion. */

/** Drawn for sharp screens too, but never more than this many times its size. */
const SHARPEST = 3;

interface Size {
	height: number;
	width: number;
}

const isEmpty = (pixels: Uint8ClampedArray): boolean =>
	pixels.every((part, at) => at % 4 !== 3 || part === 0);

/**
 * The picture on a canvas, which only ever gets the first frame of a moving
 * one. Null when there is nothing to see on that frame, or when the site it
 * comes from keeps it to itself.
 */
function drawn(
	picture: CanvasImageSource | null,
	{ height, width }: Size
): HTMLCanvasElement | null {
	const canvas = document.createElement("canvas");
	canvas.height = height;
	canvas.width = width;
	const pen = canvas.getContext("2d");
	if (!(picture && pen)) {
		return null;
	}
	try {
		pen.drawImage(picture, 0, 0, width, height);
		return isEmpty(pen.getImageData(0, 0, width, height).data) ? null : canvas;
	} catch {
		return null;
	}
}

/** The same picture, asked for in the way that lets a page read it. */
async function readable(src: string): Promise<HTMLImageElement | null> {
	const copy = new Image();
	copy.crossOrigin = "anonymous";
	copy.src = src;
	try {
		await copy.decode();
		return copy;
	} catch {
		return null;
	}
}

/** Halfway: an emote that peeks in or blows up has an empty first frame. */
async function middleFrame(src: string): Promise<ImageBitmap | null> {
	if (typeof ImageDecoder === "undefined") {
		return null;
	}
	try {
		const file = await (await fetch(src)).blob();
		const decoder = new ImageDecoder({
			data: await file.arrayBuffer(),
			type: file.type,
		});
		try {
			await decoder.tracks.ready;
			await decoder.completed;
			const count = decoder.tracks.selectedTrack?.frameCount ?? 1;
			const { image } = await decoder.decode({
				frameIndex: Math.floor(count / 2),
			});
			const frame = await createImageBitmap(image);
			image.close();
			return frame;
		} finally {
			decoder.close();
		}
	} catch {
		return null;
	}
}

async function drawFrame(img: HTMLImageElement): Promise<string | null> {
	const sharp = Math.min(SHARPEST, Math.max(1, window.devicePixelRatio));
	const src = img.currentSrc;
	const size = {
		height: Math.round(img.naturalHeight * sharp),
		width: Math.round(img.naturalWidth * sharp),
	};
	const canvas =
		drawn(img, size) ??
		drawn(await readable(src), size) ??
		drawn(await middleFrame(src), size);
	const file = await new Promise<Blob | null>((resolve) => {
		if (canvas) {
			canvas.toBlob(resolve);
		} else {
			resolve(null);
		}
	});
	return file && `image-set(url("${URL.createObjectURL(file)}") ${sharp}x)`;
}

/** One drawing for every place that shows the same picture. */
const frames = new Map<string, Promise<string | null>>();

/**
 * A loaded picture as it looks standing still: a value for CSS `content`, the
 * size of the picture itself. Null when no frame of it can be read.
 */
export function pictureFrame(img: HTMLImageElement): Promise<string | null> {
	const key = `${img.naturalWidth} ${img.currentSrc}`;
	const known = frames.get(key);
	if (known) {
		return known;
	}
	const frame = drawFrame(img);
	frames.set(key, frame);
	return frame;
}
