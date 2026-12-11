// Probe files as tools/tf-assets/map_probes.py writes them, for the tests.

export interface TestProbe {
	/** Six faces of r, g, b, power of two (map_probes.py's colours). */
	bytes: number[];
	point: [number, number, number];
	sun: boolean;
}

/** A probe file: the sun is [2, 2, 2] travelling straight down. */
export function probeFile(probes: TestProbe[]): ArrayBuffer {
	const buffer = new ArrayBuffer(36 + probes.length * 40);
	const view = new DataView(buffer);
	[..."TFLP"].forEach((char, n) => {
		view.setUint8(n, char.charCodeAt(0));
	});
	view.setUint32(4, 1, true);
	view.setUint32(8, probes.length, true);
	[2, 2, 2, 0, -1, 0].forEach((value, n) => {
		view.setFloat32(12 + n * 4, value, true);
	});
	probes.forEach((probe, n) => {
		const at = 36 + n * 40;
		probe.point.forEach((value, k) => {
			view.setFloat32(at + k * 4, value, true);
		});
		probe.bytes.forEach((value, k) => {
			view.setUint8(at + 12 + k, value);
		});
		view.setUint8(at + 36, probe.sun ? 255 : 0);
	});
	return buffer;
}

/** Six faces of one colour: 128 * 2^-7 = 1. */
export const WHITE = Array.from({ length: 6 }, () => [
	128, 128, 128, 0xf9,
]).flat();
/** Six faces of about 0.1: 102 * 2^-10. */
export const DIM = Array.from({ length: 6 }, () => [
	102, 102, 102, 0xf6,
]).flat();
export const DARK = new Array(24).fill(0);
