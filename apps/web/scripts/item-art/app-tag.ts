// Makes the phone app's two pictures of a name tag (#1459) out of the
// website's drawn one (public/art/drawn/tag.webp and its grey layer tag-a):
// the tag's outline, which the app fills with the tag's colour, and over it
// the cord, the ring and the shade. Together they look like the website's
// multiplied layers. Run it again after the drawn tag changes:
//   cd apps/web && bun scripts/item-art/app-tag.ts
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const SIDE = 256;
const DRAWN = join(import.meta.dir, "../../public/art/drawn");
const OUT = join(import.meta.dir, "../../../native/assets/drawn");

const read = (name: string) =>
	sharp(join(DRAWN, `${name}.webp`))
		.ensureAlpha()
		.resize(SIDE, SIDE)
		.raw()
		.toBuffer();

const write = (pixels: Uint8ClampedArray, name: string) =>
	sharp(Buffer.from(pixels), {
		raw: { channels: 4, height: SIDE, width: SIDE },
	})
		.webp({ alphaQuality: 100, quality: 90 })
		.toFile(join(OUT, `${name}.webp`));

const [tag, paint] = await Promise.all([read("tag"), read("tag-a")]);
const shape = new Uint8ClampedArray(tag.length).fill(255);
const top = new Uint8ClampedArray(tag.length);
for (let at = 0; at < tag.length; at += 4) {
	const under = tag.readUInt8(at + 3) / 255;
	const painted = paint.readUInt8(at + 3) / 255;
	const whole = 1 - (1 - under) * (1 - painted);
	// What the grey layer lets through of the colour; the rest is on top.
	const light = (painted * paint.readUInt8(at)) / 255;
	const cover = Math.max(0, whole - light);
	shape[at + 3] = whole * 255;
	top[at + 3] = cover * 255;
	for (let channel = at; channel < at + 3; channel += 1) {
		const seen = tag.readUInt8(channel) * under * (1 - painted);
		top[channel] = cover > 0 ? seen / cover : 0;
	}
}
mkdirSync(OUT, { recursive: true });
await Promise.all([write(shape, "tag-shape"), write(top, "tag-top")]);
