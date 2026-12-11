// A WebM file of one video track from encoded frames (WebCodecs'
// EncodedVideoChunk data), written whole once the last frame is in: EBML
// header, segment info with the duration, one track, and clusters of
// SimpleBlocks that each start on a key frame. Enough for every browser and
// player to open and seek it.

/** Matroska element ids, as their bytes. */
const ID = {
	cluster: [0x1f, 0x43, 0xb6, 0x75],
	codecId: [0x86],
	docType: [0x42, 0x82],
	docTypeReadVersion: [0x42, 0x85],
	docTypeVersion: [0x42, 0x87],
	duration: [0x44, 0x89],
	ebml: [0x1a, 0x45, 0xdf, 0xa3],
	ebmlMaxIdLength: [0x42, 0xf2],
	ebmlMaxSizeLength: [0x42, 0xf3],
	ebmlReadVersion: [0x42, 0xf7],
	ebmlVersion: [0x42, 0x86],
	info: [0x15, 0x49, 0xa9, 0x66],
	muxingApp: [0x4d, 0x80],
	pixelHeight: [0xba],
	pixelWidth: [0xb0],
	segment: [0x18, 0x53, 0x80, 0x67],
	simpleBlock: [0xa3],
	timecode: [0xe7],
	timecodeScale: [0x2a, 0xd7, 0xb1],
	trackEntry: [0xae],
	trackNumber: [0xd7],
	tracks: [0x16, 0x54, 0xae, 0x6b],
	trackType: [0x83],
	trackUid: [0x73, 0xc5],
	video: [0xe0],
	writingApp: [0x57, 0x41],
} as const;

type Bytes = Uint8Array<ArrayBuffer>;

/** An element size as an EBML variable length number. */
function vint(size: number): Bytes {
	for (let length = 1; length <= 8; length += 1) {
		// 2^(7 * length) - 1 is reserved for "unknown".
		if (size < 2 ** (7 * length) - 1) {
			const out = new Uint8Array(length);
			let rest = size;
			for (let i = length - 1; i >= 0; i -= 1) {
				out[i] = rest % 256;
				rest = Math.floor(rest / 256);
			}
			out[0] = (out[0] ?? 0) + 2 ** (8 - length);
			return out;
		}
	}
	throw new Error(`EBML size too large: ${size}`);
}

function concat(parts: readonly Bytes[]): Bytes {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

function element(id: readonly number[], body: Bytes): Bytes {
	return concat([Uint8Array.from(id), vint(body.length), body]);
}

function uint(value: number): Bytes {
	const bytes: number[] = [];
	let rest = Math.max(0, Math.floor(value));
	do {
		bytes.unshift(rest % 256);
		rest = Math.floor(rest / 256);
	} while (rest > 0);
	return Uint8Array.from(bytes);
}

function float64(value: number): Bytes {
	const out = new Uint8Array(8);
	new DataView(out.buffer).setFloat64(0, value);
	return out;
}

function text(value: string): Bytes {
	return new TextEncoder().encode(value);
}

function int16(value: number): Bytes {
	const out = new Uint8Array(2);
	new DataView(out.buffer).setInt16(0, value);
	return out;
}

export interface WebmVideo {
	/** "V_VP8" or "V_VP9". */
	codec: "V_VP8" | "V_VP9";
	height: number;
	width: number;
}

export interface WebmWriter {
	/** One encoded frame, at its time in microseconds. */
	add: (data: Bytes, microseconds: number, key: boolean) => void;
	/** The finished file. */
	finish: (durationSeconds: number) => Blob;
}

/** A block's time is a signed 16 bit count of milliseconds from its
 * cluster's start, so a cluster spans less than this. */
const CLUSTER_SPAN_MS = 30_000;

export function createWebmWriter(video: WebmVideo): WebmWriter {
	const clusters: Bytes[] = [];
	let blocks: Bytes[] = [];
	let clusterStart = -1;

	function close() {
		if (clusterStart >= 0 && blocks.length > 0) {
			clusters.push(
				element(
					ID.cluster,
					concat([element(ID.timecode, uint(clusterStart)), ...blocks])
				)
			);
		}
		blocks = [];
	}

	return {
		add(data, microseconds, key) {
			const ms = Math.round(microseconds / 1000);
			if (clusterStart < 0 || key || ms - clusterStart >= CLUSTER_SPAN_MS) {
				close();
				clusterStart = ms;
			}
			// Track 1 as a one byte vint, the time, then the key frame flag.
			const head = concat([
				Uint8Array.of(0x81),
				int16(ms - clusterStart),
				Uint8Array.of(key ? 0x80 : 0),
			]);
			blocks.push(element(ID.simpleBlock, concat([head, data])));
		},
		finish(durationSeconds) {
			close();
			const header = element(
				ID.ebml,
				concat([
					element(ID.ebmlVersion, uint(1)),
					element(ID.ebmlReadVersion, uint(1)),
					element(ID.ebmlMaxIdLength, uint(4)),
					element(ID.ebmlMaxSizeLength, uint(8)),
					element(ID.docType, text("webm")),
					element(ID.docTypeVersion, uint(2)),
					element(ID.docTypeReadVersion, uint(2)),
				])
			);
			const info = element(
				ID.info,
				concat([
					element(ID.timecodeScale, uint(1_000_000)),
					element(ID.muxingApp, text("titan.tf")),
					element(ID.writingApp, text("titan.tf")),
					element(ID.duration, float64(durationSeconds * 1000)),
				])
			);
			const tracks = element(
				ID.tracks,
				element(
					ID.trackEntry,
					concat([
						element(ID.trackNumber, uint(1)),
						element(ID.trackUid, uint(1)),
						element(ID.trackType, uint(1)),
						element(ID.codecId, text(video.codec)),
						element(
							ID.video,
							concat([
								element(ID.pixelWidth, uint(video.width)),
								element(ID.pixelHeight, uint(video.height)),
							])
						),
					])
				)
			);
			const segment = element(ID.segment, concat([info, tracks, ...clusters]));
			return new Blob([header, segment], { type: "video/webm" });
		},
	};
}
