/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { FILES, SHA_APPIMAGE, SHA_DEB } from "./feed-fixtures";
import { fileBaseName, parseSidecar, sidecarUrl } from "./sidecar";

const NAME = "Titan Desktop_0.1.0_amd64.AppImage";
const FILE = `${FILES}/Titan%20Desktop_0.1.0_amd64.AppImage`;

const parsed = (body: string, name: string | null = NAME) => {
	const result = parseSidecar(body, name);
	return result.ok ? result.sha256 : result.reason;
};

describe("sidecarUrl", () => {
	test("appends .sha256 to the path and drops the query and fragment", () => {
		expect(sidecarUrl(`${FILE}?token=abc#top`).href).toBe(`${FILE}.sha256`);
	});
});

describe("fileBaseName", () => {
	test("the decoded last segment", () => {
		expect(fileBaseName(FILE)).toBe(NAME);
	});

	test("null when it does not decode", () => {
		expect(fileBaseName(`${FILES}/bad%zz.exe`)).toBeNull();
	});
});

describe("parseSidecar: accepted", () => {
	test.each([
		["a bare hash", SHA_APPIMAGE],
		["a bare hash and a line break", `${SHA_APPIMAGE}\n`],
		["leading whitespace", `  \n${SHA_APPIMAGE}`],
		["`hash  name` (text mode)", `${SHA_APPIMAGE}  ${NAME}\n`],
		["`hash *name` (binary mode)", `${SHA_APPIMAGE} *${NAME}\n`],
		["a CRLF line break", `${SHA_APPIMAGE}  ${NAME}\r\n`],
		["a tab separator", `${SHA_APPIMAGE}\t${NAME}`],
	])("%s", (_label, body) => {
		expect(parsed(body)).toBe(SHA_APPIMAGE);
	});

	test("uppercase hex is normalised to lowercase", () => {
		expect(parsed(`${SHA_APPIMAGE.toUpperCase()}  ${NAME}\n`)).toBe(
			SHA_APPIMAGE
		);
	});
});

describe("parseSidecar: rejected", () => {
	test.each([
		["empty", ""],
		["63 hex", SHA_APPIMAGE.slice(1)],
		["65 hex", `${SHA_APPIMAGE}0`],
		["non-hex", `${SHA_APPIMAGE.slice(1)}g`],
		["a prefix", `sha256:${SHA_APPIMAGE}`],
		["the name glued to the hash", `${SHA_APPIMAGE}${NAME}`],
		[
			"two lines with different hashes",
			`${SHA_APPIMAGE}  ${NAME}\n${SHA_DEB}  ${NAME}\n`,
		],
		["the same line twice", `${SHA_APPIMAGE}\n${SHA_APPIMAGE}\n`],
		["extra text after the line", `${SHA_APPIMAGE}  ${NAME}\nsigned by me`],
		["a trailing blank line", `${SHA_APPIMAGE}\n\n`],
		["BSD style output", `SHA256 (${NAME}) = ${SHA_APPIMAGE}`],
	])("%s: format", (_label, body) => {
		expect(parsed(body)).toBe("format");
	});

	test.each([
		["another file", `${SHA_APPIMAGE}  Titan Desktop_0.1.0_amd64.deb`],
		["a path", `${SHA_APPIMAGE}  ./${NAME}`],
		[
			"the encoded name",
			`${SHA_APPIMAGE}  Titan%20Desktop_0.1.0_amd64.AppImage`,
		],
		["another case", `${SHA_APPIMAGE}  ${NAME.toLowerCase()}`],
	])("%s: name", (_label, body) => {
		expect(parsed(body)).toBe("name");
	});

	test("a named line for a file whose name does not decode", () => {
		expect(parsed(`${SHA_APPIMAGE}  bad%zz.exe`, null)).toBe("name");
	});
});
