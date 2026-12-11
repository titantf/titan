// FastDL publisher (`bun run game:fastdl`, docs/ops/fastdl.md): the request
// signature, the bucket listing parser and the rules that decide what a run
// may upload, replace or delete. No network: the bucket is not touched here.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	classify,
	collectLocal,
	DELETE_CEILING,
	deleteRefusal,
	FOLDERS,
	isSafeRel,
	isSkipped,
	keyFor,
	orphans,
} from "./fastdl/plan";
import { EMPTY_SHA256, encodeRfc3986, signV4 } from "./fastdl/sigv4";
import { parseList } from "./fastdl/store";

describe("signature", () => {
	// "GET Object" example of the AWS Signature Version 4 documentation for S3.
	test("matches the documented S3 example", () => {
		const authorization = signV4({
			accessKeyId: "AKIAIOSFODNN7EXAMPLE",
			secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
			region: "us-east-1",
			amzDate: "20130524T000000Z",
			method: "GET",
			path: "/test.txt",
			payloadHash: EMPTY_SHA256,
			headers: {
				host: "examplebucket.s3.amazonaws.com",
				range: "bytes=0-9",
				"x-amz-content-sha256": EMPTY_SHA256,
				"x-amz-date": "20130524T000000Z",
			},
		});
		expect(authorization).toBe(
			"AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
		);
	});

	test("encodes what encodeURIComponent leaves alone", () => {
		expect(encodeRfc3986("a b!'()*~/x")).toBe("a%20b%21%27%28%29%2A~%2Fx");
	});
});

describe("names", () => {
	test("keys are the path below tf plus .bz2", () => {
		expect(keyFor("tf/", "maps/mvm_x_b1.bsp")).toBe("tf/maps/mvm_x_b1.bsp.bz2");
		expect(keyFor("tf/", "sound/a b/c.mp3", false)).toBe("tf/sound/a b/c.mp3");
	});

	test("paths that could leave the folder are refused", () => {
		for (const bad of [
			"",
			"../x",
			"maps/../x",
			"maps//x",
			"/maps/x",
			"maps/x/",
			"maps\\x",
			"maps/\u0000x",
			"maps/./x",
		]) {
			expect(isSafeRel(bad), JSON.stringify(bad)).toBe(false);
		}
		expect(isSafeRel("materials/The_Sniper_9/Doctor Who/a.vtf")).toBe(true);
	});

	test("junk is never uploaded", () => {
		for (const junk of [
			".DS_Store",
			"x.bsp.bz2",
			"x.bsp.ztmp",
			"x.filepart",
			"cp_a.sync-conflict-20231208-183437-2knztli.bsp",
			"x.bsp~",
		]) {
			expect(isSkipped(junk), junk).toBe(true);
		}
		expect(isSkipped("mvm_x_b1.bsp")).toBe(false);
	});

	test("only the five content folders are read, without junk or empty files", async () => {
		const root = mkdtempSync(join(tmpdir(), "fastdl-test-"));
		try {
			const put = (rel: string, body = "x") => {
				mkdirSync(join(root, rel, ".."), { recursive: true });
				writeFileSync(join(root, rel), body);
			};
			put("maps/a.bsp");
			put("maps/a.bsp.bz2");
			put("maps/empty.bsp", "");
			put("materials/m/b.vtf");
			put("cfg/server.cfg");
			put("addons/sourcemod/plugins/x.smx");
			const found = await collectLocal(root, FOLDERS);
			expect(found.map((f) => f.rel)).toEqual([
				"maps/a.bsp",
				"materials/m/b.vtf",
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("listing", () => {
	test("reads keys, ETags, sizes and the next page token", () => {
		const page = parseList(
			`<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>tf/maps/a&amp;b.bsp.bz2</Key><ETag>&quot;0123456789abcdef0123456789abcdef&quot;</ETag><Size>42</Size></Contents><Contents><Key>tf/maps/</Key><ETag>"d41d8cd98f00b204e9800998ecf8427e"</ETag><Size>0</Size></Contents><NextContinuationToken>abc+/=</NextContinuationToken></ListBucketResult>`
		);
		expect(page.objects).toEqual([
			{
				key: "tf/maps/a&b.bsp.bz2",
				etag: "0123456789abcdef0123456789abcdef",
				size: 42,
			},
			{ key: "tf/maps/", etag: "d41d8cd98f00b204e9800998ecf8427e", size: 0 },
		]);
		expect(page.next).toBe("abc+/=");
		expect(
			parseList(
				"<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>"
			)
		).toEqual({ objects: [], next: undefined });
	});
});

describe("what a run may do", () => {
	const md5 = "0123456789abcdef0123456789abcdef";
	const local = { sha256: "aa", md5Bz2: md5 };

	test("a missing object is new", () => {
		expect(classify(undefined, local)).toBe("new");
	});

	test("the stored SHA-256 decides when there is one", () => {
		expect(classify({ etag: "other", size: 1 }, local, "aa")).toBe("same");
		expect(classify({ etag: md5, size: 1 }, local, "bb")).toBe("changed");
	});

	test("without it, only an equal MD5 ETag proves the same file", () => {
		expect(classify({ etag: md5, size: 1 }, local)).toBe("same");
		expect(
			classify({ etag: "ffffffffffffffffffffffffffffffff", size: 1 }, local)
		).toBe("unverified");
		expect(classify({ etag: `${md5}-3`, size: 1 }, local)).toBe("unverified");
		expect(classify({ etag: md5, size: 1 }, { sha256: "aa" })).toBe(
			"unverified"
		);
	});

	test("bucket files without a local file are listed, folder markers are not", () => {
		expect(
			orphans(
				["tf/maps/", "tf/maps/a.bsp.bz2", "tf/maps/old.bsp.bz2"],
				new Set(["tf/maps/a.bsp.bz2"])
			)
		).toEqual(["tf/maps/old.bsp.bz2"]);
	});

	test("a delete is refused with no local file or above --delete-max", () => {
		expect(deleteRefusal(5, 0, 20, 1000)).toContain("no local file");
		expect(deleteRefusal(21, 100, 20, 1000)).toContain(
			"more than --delete-max 20"
		);
		expect(deleteRefusal(20, 100, 20, 1000)).toBeUndefined();
		expect(deleteRefusal(0, 100, 20, 1000)).toBeUndefined();
		expect(deleteRefusal(0, 0, 20, 0)).toBeUndefined();
	});

	test("no --delete-max lifts the fixed limit of a run", () => {
		expect(DELETE_CEILING).toBe(100);
		expect(deleteRefusal(101, 17, 50_000, 44_585)).toContain(
			"more than the fixed limit of 100 a run"
		);
		expect(deleteRefusal(44_568, 17, 50_000, 44_585)).toContain(
			"more than the fixed limit of 100 a run"
		);
		expect(deleteRefusal(100, 5000, 50_000, 44_585)).toBeUndefined();
	});

	test("a delete of more than half of the listed bucket files is refused", () => {
		expect(deleteRefusal(6, 4, 20, 10)).toContain(
			"6 of the 10 bucket files in these folders would be deleted, more than half"
		);
		expect(deleteRefusal(5, 5, 20, 10)).toBeUndefined();
		expect(deleteRefusal(1, 1, 20, 1)).toContain("more than half");
	});
});
