import { describe, expect, test } from "bun:test";

import { createWebmWriter } from "../src/webm";

interface Element {
	body: Uint8Array;
	id: number;
}

/** An EBML reader, here only to read back what the writer wrote. */
function vint(bytes: Uint8Array, at: number, keepMarker: boolean) {
	const first = bytes[at] ?? 0;
	let length = 1;
	while (length <= 8 && first < 2 ** (8 - length)) {
		length += 1;
	}
	let value = keepMarker ? first : first - 2 ** (8 - length);
	for (let i = 1; i < length; i += 1) {
		value = value * 256 + (bytes[at + i] ?? 0);
	}
	return { length, value };
}

function children(bytes: Uint8Array): Element[] {
	const out: Element[] = [];
	let at = 0;
	while (at < bytes.length) {
		const id = vint(bytes, at, true);
		const size = vint(bytes, at + id.length, false);
		const start = at + id.length + size.length;
		out.push({ body: bytes.slice(start, start + size.value), id: id.value });
		at = start + size.value;
	}
	return out;
}

function find(elements: Element[], id: number): Element[] {
	return elements.filter((element) => element.id === id);
}

const ids = {
	cluster: 0x1f_43_b6_75,
	codecId: 0x86,
	docType: 0x42_82,
	duration: 0x44_89,
	ebml: 0x1a_45_df_a3,
	info: 0x15_49_a9_66,
	pixelWidth: 0xb0,
	segment: 0x18_53_80_67,
	simpleBlock: 0xa3,
	timecode: 0xe7,
	trackEntry: 0xae,
	tracks: 0x16_54_ae_6b,
	video: 0xe0,
};

describe("createWebmWriter", () => {
	test("writes a WebM a reader can walk: header, info, track, clusters", async () => {
		const writer = createWebmWriter({
			codec: "V_VP9",
			height: 720,
			width: 1280,
		});
		const fps = 30;
		for (let i = 0; i < 60; i += 1) {
			writer.add(
				Uint8Array.of(i, 1, 2, 3),
				(i * 1_000_000) / fps,
				i % fps === 0
			);
		}
		const file = new Uint8Array(await writer.finish(2).arrayBuffer());
		const top = children(file);
		const [header] = find(top, ids.ebml);
		const [segment] = find(top, ids.segment);
		expect(header && segment).toBeTruthy();
		const [docType] = find(
			children(header?.body ?? new Uint8Array()),
			ids.docType
		);
		expect(new TextDecoder().decode(docType?.body)).toBe("webm");

		const parts = children(segment?.body ?? new Uint8Array());
		const info = children(find(parts, ids.info)[0]?.body ?? new Uint8Array());
		const duration = find(info, ids.duration)[0]?.body ?? new Uint8Array(8);
		expect(new DataView(duration.buffer).getFloat64(0)).toBe(2000);

		const track = children(
			find(
				children(find(parts, ids.tracks)[0]?.body ?? new Uint8Array()),
				ids.trackEntry
			)[0]?.body ?? new Uint8Array()
		);
		expect(new TextDecoder().decode(find(track, ids.codecId)[0]?.body)).toBe(
			"V_VP9"
		);
		const video = children(find(track, ids.video)[0]?.body ?? new Uint8Array());
		const width = find(video, ids.pixelWidth)[0]?.body ?? new Uint8Array();
		expect((width[0] ?? 0) * 256 + (width[1] ?? 0)).toBe(1280);

		const clusters = find(parts, ids.cluster).map((cluster) =>
			children(cluster.body)
		);
		expect(clusters).toHaveLength(2);
		const blocks = clusters.flatMap((cluster) =>
			find(cluster, ids.simpleBlock)
		);
		expect(blocks).toHaveLength(60);
		const second = clusters[1] ?? [];
		const start = find(second, ids.timecode)[0]?.body ?? new Uint8Array();
		expect((start[0] ?? 0) * 256 + (start[1] ?? 0)).toBe(1000);
		const firstBlock =
			find(second, ids.simpleBlock)[0]?.body ?? new Uint8Array();
		expect(firstBlock[0]).toBe(0x81);
		expect(firstBlock[3]).toBe(0x80);
		expect(firstBlock[4]).toBe(30);
		const lastBlock = blocks.at(-1)?.body ?? new Uint8Array();
		expect(new DataView(lastBlock.buffer).getInt16(1)).toBe(967);
		expect(lastBlock[3]).toBe(0);
	});
});
