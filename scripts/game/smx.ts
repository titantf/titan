/**
 * Minimal SourcePawn `.smx` reader: the dependency declarations compiled into
 * a plugin binary (`public Extension __ext_*` and `public SharedPlugin __pl_*`,
 * i.e. what SourceMod checks before loading it) and its `myinfo`.
 *
 * Format (sourcepawn/include/smx/smx-headers.h): a 24-byte packed header
 * {magic, version u16, compression u8, disksize, imagesize, sections u8,
 * stringtab, dataoffs}, then `sections` × {nameoffs, dataoffs, size}. With
 * compression = 1 everything from `dataoffs` on is zlib-deflated; the image is
 * the header bytes followed by the inflated rest. `.pubvars` holds
 * {address, nameoffs} pairs (address into the DAT segment, name into
 * `.names`); `.data` starts with {datasize, memsize, dataoffs}.
 *
 * Extension structs are {name, file, autoload, required} and SharedPlugin
 * structs {name, file, required}: cells holding DAT addresses of NUL-terminated
 * strings, then integers.
 */
import { inflateSync } from "node:zlib";

const SMX_MAGIC = 0x53_50_46_46;
const HEADER_SIZE = 24;
const SECTION_SIZE = 12;
const CELL = 4;

export interface SmxDependency {
	/** `SteamWorks.ext`, `adminmenu.smx`, … */
	file: string;
	kind: "extension" | "plugin";
	/** Extension name or library name (`SteamWorks`, `adminmenu`). */
	name: string;
	required: boolean;
	/** Public variable (`__ext_SteamWorks`). */
	symbol: string;
}

export interface SmxInfo {
	deps: SmxDependency[];
	/** `myinfo` fields, when the plugin declares them. */
	myinfo: Partial<
		Record<"author" | "description" | "name" | "url" | "version", string>
	>;
}

function readCString(buf: Buffer, offset: number): string {
	let end = offset;
	while (end < buf.length && buf[end] !== 0) {
		end += 1;
	}
	return buf.toString("utf8", offset, end);
}

/** Parses an .smx file; throws on anything that is not one. */
export function readSmx(file: Buffer): SmxInfo {
	if (file.length < HEADER_SIZE || file.readUInt32LE(0) !== SMX_MAGIC) {
		throw new Error("not an SMX file");
	}
	const compression = file.readUInt8(6);
	const imageSize = file.readUInt32LE(11);
	const sectionCount = file.readUInt8(15);
	const stringTab = file.readUInt32LE(16);
	const dataOffs = file.readUInt32LE(20);
	let image: Buffer;
	if (compression === 0) {
		image = file;
	} else if (compression === 1) {
		image = Buffer.concat([
			file.subarray(0, dataOffs),
			inflateSync(file.subarray(dataOffs)),
		]);
		if (image.length !== imageSize) {
			throw new Error(`image size ${image.length} != header ${imageSize}`);
		}
	} else {
		throw new Error(`unknown compression ${compression}`);
	}

	const sections = new Map<string, { offset: number; size: number }>();
	for (let i = 0; i < sectionCount; i += 1) {
		const at = HEADER_SIZE + i * SECTION_SIZE;
		const name = readCString(image, stringTab + image.readUInt32LE(at));
		sections.set(name, {
			offset: image.readUInt32LE(at + 4),
			size: image.readUInt32LE(at + 8),
		});
	}
	const data = sections.get(".data");
	const pubvars = sections.get(".pubvars");
	const names = sections.get(".names");
	if (!(data && names)) {
		throw new Error("missing .data or .names section");
	}
	const datStart = data.offset + image.readUInt32LE(data.offset + 8);
	const datSize = image.readUInt32LE(data.offset);
	const dat = image.subarray(datStart, datStart + datSize);
	const cell = (address: number, index: number) =>
		dat.readInt32LE(address + index * CELL);
	const str = (address: number) => readCString(dat, address);

	const deps: SmxDependency[] = [];
	const myinfo: SmxInfo["myinfo"] = {};
	const count = pubvars ? pubvars.size / 8 : 0;
	for (let i = 0; i < count; i += 1) {
		const at = (pubvars?.offset ?? 0) + i * 8;
		const address = image.readUInt32LE(at);
		const symbol = readCString(
			image,
			names.offset + image.readUInt32LE(at + 4)
		);
		if (symbol.startsWith("__ext_")) {
			deps.push({
				file: str(cell(address, 1)),
				kind: "extension",
				name: str(cell(address, 0)),
				required: cell(address, 3) !== 0,
				symbol,
			});
		} else if (symbol.startsWith("__pl_")) {
			deps.push({
				file: str(cell(address, 1)),
				kind: "plugin",
				name: str(cell(address, 0)),
				required: cell(address, 2) !== 0,
				symbol,
			});
		} else if (symbol === "myinfo") {
			const fields = [
				"name",
				"description",
				"author",
				"version",
				"url",
			] as const;
			fields.forEach((field, index) => {
				myinfo[field] = str(cell(address, index));
			});
		}
	}
	return { deps, myinfo };
}
