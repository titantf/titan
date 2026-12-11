// The bucket side of the FastDL publisher: listing, reading and writing
// objects of an S3-compatible store with path-style addresses (the bucket
// name `zeus.titan` has a dot, so its own host name fails TLS).
import { file as bunFile, write } from "bun";
import type { RemoteObject } from "./plan";
import { hashFile } from "./plan";
import { EMPTY_SHA256, encodePath, encodeRfc3986, signV4 } from "./sigv4";

export interface Config {
	accessKeyId: string;
	acl: string;
	bucket: string;
	endpoint: string;
	prefix: string;
	publicUrl: string;
	region: string;
	secretAccessKey: string;
}

function decodeXml(text: string): string {
	return text
		.replace(/&#x(?<hex>[0-9a-f]+);/giu, (_, h) =>
			String.fromCodePoint(Number.parseInt(h, 16))
		)
		.replace(/&#(?<code>\d+);/gu, (_, d) => String.fromCodePoint(Number(d)))
		.replace(/&lt;/gu, "<")
		.replace(/&gt;/gu, ">")
		.replace(/&quot;/gu, '"')
		.replace(/&apos;/gu, "'")
		.replace(/&amp;/gu, "&");
}

function tag(xml: string, name: string): string | undefined {
	const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "u").exec(xml);
	return m?.[1] === undefined ? undefined : decodeXml(m[1]);
}

/** One page of a ListObjectsV2 answer. */
export function parseList(xml: string): {
	next?: string;
	objects: Array<RemoteObject & { key: string }>;
} {
	const objects: Array<RemoteObject & { key: string }> = [];
	for (const m of xml.matchAll(/<Contents>(?<body>[\s\S]*?)<\/Contents>/gu)) {
		const body = m[1] ?? "";
		const key = tag(body, "Key");
		if (key === undefined) {
			continue;
		}
		objects.push({
			key,
			etag: (tag(body, "ETag") ?? "").replaceAll('"', ""),
			size: Number(tag(body, "Size") ?? 0),
		});
	}
	const truncated = tag(xml, "IsTruncated") === "true";
	return {
		objects,
		next: truncated ? tag(xml, "NextContinuationToken") : undefined,
	};
}

export class Store {
	readonly config: Config;
	private readonly host: string;

	constructor(config: Config) {
		this.config = config;
		this.host = new URL(config.endpoint).host;
	}

	async request(
		method: string,
		key: string,
		options: {
			body?: Blob;
			headers?: Record<string, string>;
			query?: Record<string, string>;
		} = {}
	): Promise<Response> {
		const path = `/${this.config.bucket}${key ? `/${key}` : ""}`;
		const amzDate = `${new Date().toISOString().replace(/[-:]/gu, "").slice(0, 15)}Z`;
		const payloadHash = options.body ? "UNSIGNED-PAYLOAD" : EMPTY_SHA256;
		const signed: Record<string, string> = {
			host: this.host,
			"x-amz-content-sha256": payloadHash,
			"x-amz-date": amzDate,
		};
		for (const [name, value] of Object.entries(options.headers ?? {})) {
			signed[name.toLowerCase()] = value;
		}
		const authorization = signV4({
			accessKeyId: this.config.accessKeyId,
			amzDate,
			headers: signed,
			method,
			path,
			payloadHash,
			query: options.query,
			region: this.config.region,
			secretAccessKey: this.config.secretAccessKey,
		});
		const query = Object.entries(options.query ?? {})
			.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
			.join("&");
		const url = `${this.config.endpoint}${encodePath(path)}${query ? `?${query}` : ""}`;
		const { host: _host, ...sent } = signed;
		return await fetch(url, {
			method,
			headers: { ...sent, authorization },
			body: options.body,
			// A signed request is never sent on to another address.
			redirect: "error",
		});
	}

	async list(prefix: string): Promise<Map<string, RemoteObject>> {
		const found = new Map<string, RemoteObject>();
		let token: string | undefined;
		do {
			const query: Record<string, string> = {
				"list-type": "2",
				"max-keys": "1000",
				prefix,
			};
			if (token) {
				query["continuation-token"] = token;
			}
			const res = await this.request("GET", "", { query });
			if (!res.ok) {
				throw new Error(`list ${prefix}: HTTP ${res.status}`);
			}
			const page = parseList(await res.text());
			for (const { key, ...rest } of page.objects) {
				found.set(key, rest);
			}
			token = page.next;
		} while (token);
		return found;
	}

	async storedSha256(key: string): Promise<string | undefined> {
		const res = await this.request("HEAD", key);
		if (!res.ok) {
			throw new Error(`head ${key}: HTTP ${res.status}`);
		}
		return res.headers.get("x-amz-meta-src-sha256") ?? undefined;
	}

	async download(key: string, to: string): Promise<void> {
		const res = await this.request("GET", key);
		if (!res.ok) {
			throw new Error(`get ${key}: HTTP ${res.status}`);
		}
		await write(to, res);
	}

	async put(
		key: string,
		path: string,
		meta: Record<string, string>
	): Promise<void> {
		const md5 = await hashFile(path, "md5");
		const headers: Record<string, string> = {
			"content-md5": Buffer.from(md5, "hex").toString("base64"),
			"content-type": "application/octet-stream",
		};
		if (this.config.acl) {
			headers["x-amz-acl"] = this.config.acl;
		}
		for (const [name, value] of Object.entries(meta)) {
			headers[`x-amz-meta-${name}`] = value;
		}
		const res = await this.request("PUT", key, {
			body: bunFile(path),
			headers,
		});
		if (!res.ok) {
			throw new Error(`put ${key}: HTTP ${res.status}`);
		}
		const etag = (res.headers.get("etag") ?? "").replaceAll('"', "");
		if (etag !== md5) {
			throw new Error(
				`put ${key}: the bucket answered ETag ${etag}, sent MD5 ${md5}`
			);
		}
	}

	async remove(key: string): Promise<void> {
		const res = await this.request("DELETE", key);
		if (!(res.ok || res.status === 404)) {
			throw new Error(`delete ${key}: HTTP ${res.status}`);
		}
	}
}
