// AWS Signature Version 4 for S3-compatible stores (scripts/game/fastdl-sync.ts).
import { createHash, createHmac } from "node:crypto";

/** SHA-256 of an empty body. */
export const EMPTY_SHA256 =
	"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** RFC 3986 encoding of one path segment or query value, as SigV4 wants. */
export function encodeRfc3986(value: string): string {
	return encodeURIComponent(value).replace(
		/[!'()*]/gu,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
	);
}

/** A path with every segment encoded, slashes kept. */
export function encodePath(path: string): string {
	return path.split("/").map(encodeRfc3986).join("/");
}

function hmac(key: Buffer | string, data: string): Buffer {
	return createHmac("sha256", key).update(data).digest();
}

export interface SignInput {
	accessKeyId: string;
	/** Compact UTC time, `20130524T000000Z`. */
	amzDate: string;
	/** Lower-case header names with their values; must include `host`. */
	headers: Record<string, string>;
	method: string;
	/** Unencoded path, starting with `/`. */
	path: string;
	payloadHash: string;
	query?: Record<string, string>;
	region: string;
	secretAccessKey: string;
}

/** AWS Signature Version 4 for S3: the `Authorization` header value. */
export function signV4(input: SignInput): string {
	const day = input.amzDate.slice(0, 8);
	const names = Object.keys(input.headers).sort();
	const query = Object.entries(input.query ?? {})
		.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
		.sort()
		.join("&");
	const canonical = [
		input.method,
		encodePath(input.path),
		query,
		names.map((n) => `${n}:${input.headers[n]?.trim()}\n`).join(""),
		names.join(";"),
		input.payloadHash,
	].join("\n");
	const scope = `${day}/${input.region}/s3/aws4_request`;
	const toSign = [
		"AWS4-HMAC-SHA256",
		input.amzDate,
		scope,
		createHash("sha256").update(canonical).digest("hex"),
	].join("\n");
	let key = hmac(`AWS4${input.secretAccessKey}`, day);
	for (const part of [input.region, "s3", "aws4_request"]) {
		key = hmac(key, part);
	}
	const signature = hmac(key, toSign).toString("hex");
	return `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
}
