// A picture bucket for the walk of the map screenshots (#426). The test site
// has none, so there its API is pointed here (the MEDIA_S3_* settings of
// .github/workflows/e2e-one.yml): it writes and reads through its own S3
// client, and the browser gets from media.titan.tf what the API stored.
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
	createServer,
	type IncomingMessage,
	type Server,
	type ServerResponse,
} from "node:http";
import { crc32, deflateSync } from "node:zlib";

import { expect, type Page, test } from "@playwright/test";

import {
	type Asked,
	copyObject,
	etagOf,
	type Objects,
	OpenUploads,
	rangeOf,
} from "./store-parts";

/** Where MEDIA_S3_ENDPOINT points. */
const PORT = 3198;
/** MEDIA_S3_BUCKET: the public one. */
const PUBLIC_BUCKET = "e2e-media";
/** MEDIA_S3_PENDING_BUCKET: the private one. */
const PENDING_BUCKET = "e2e-pending";
/** MEDIA_PUBLIC_URL, and where the web reads every picture from. */
export const MEDIA = "https://media.titan.tf";
const MISSING =
	'<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>No such key.</Message></Error>';

export interface PictureStore {
	close: () => Promise<void>;
	/** A public object, by its key. */
	open: (key: string) => Buffer | undefined;
	/** A private one, that waits for staff. */
	waiting: (key: string) => Buffer | undefined;
}

async function bodyOf(req: IncomingMessage): Promise<Buffer> {
	const parts: Buffer[] = [];
	for await (const part of req) {
		parts.push(part as Buffer);
	}
	return Buffer.concat(parts);
}

const typeOf = (path: string) =>
	path.endsWith(".mp4") ? "video/mp4" : "image/webp";

function read(objects: Objects, path: string, req: IncomingMessage) {
	const found = objects.get(path);
	if (!found) {
		const body = Buffer.from(MISSING);
		return {
			body,
			headers: { "content-type": "application/xml" },
			status: 404,
		};
	}
	const part = rangeOf(found, req.headers.range);
	return {
		body: part?.bytes ?? found,
		headers: {
			"content-type": typeOf(path),
			...(part ? { "content-range": part.contentRange } : {}),
		},
		status: part ? 206 : 200,
	};
}

async function answer(
	objects: Objects,
	uploads: OpenUploads,
	req: IncomingMessage,
	res: ServerResponse
): Promise<void> {
	// "/<bucket>/<key>", the address of an object in any S3 store.
	const url = new URL(req.url ?? "/", MEDIA);
	const path = url.pathname.slice(1);
	const asked: Asked = {
		body: await bodyOf(req),
		copyFrom: req.headers["x-amz-copy-source"]?.toString(),
		method: req.method ?? "GET",
		path,
		query: url.searchParams,
	};
	if (uploads.answer(objects, asked, res)) {
		return;
	}
	if (asked.method === "PUT" && asked.copyFrom) {
		copyObject(objects, asked, res);
		return;
	}
	if (asked.method === "PUT") {
		objects.set(path, asked.body);
		res.writeHead(200, { "content-length": 0, etag: etagOf(asked.body) }).end();
		return;
	}
	if (asked.method === "DELETE") {
		objects.delete(path);
		res.writeHead(204).end();
		return;
	}
	const { body, headers, status } = read(objects, path, req);
	res.writeHead(status, { ...headers, "content-length": body.length });
	res.end(req.method === "HEAD" ? undefined : body);
}

/**
 * The API knows one address only, so the walks that need the store take turns.
 * A walk gets the time back that it waited here.
 */
async function takeTurn(server: Server): Promise<void> {
	const asked = Date.now();
	await expect(async () => {
		server.listen(PORT, "127.0.0.1");
		await once(server, "listening");
	}).toPass({ intervals: [1000], timeout: 600_000 });
	const walk = test.info();
	walk.setTimeout(walk.timeout + Date.now() - asked);
}

export async function startPictureStore(): Promise<PictureStore> {
	const objects: Objects = new Map();
	const uploads = new OpenUploads();
	const server = createServer((req, res) => {
		answer(objects, uploads, req, res).catch(() => res.destroy());
	});
	await takeTurn(server);
	return {
		close: async () => {
			const closed = once(server, "close");
			server.close();
			server.closeAllConnections();
			await closed;
		},
		open: (key) => objects.get(`${PUBLIC_BUCKET}/${key}`),
		waiting: (key) => objects.get(`${PENDING_BUCKET}/${key}`),
	};
}

/** The page gets the players' pictures from the store, or not at all. */
export async function showStored(
	page: Page,
	store: PictureStore
): Promise<void> {
	await page.route(`${MEDIA}/gallery/**`, (route) => {
		const key = new URL(route.request().url()).pathname.slice(1);
		const body = store.open(key);
		if (!body) {
			return route.fulfill({ status: 404 });
		}
		// A video is asked for in ranges.
		const part = rangeOf(body, route.request().headers().range);
		return route.fulfill({
			body: part?.bytes ?? body,
			contentType: typeOf(key),
			headers: {
				"accept-ranges": "bytes",
				...(part ? { "content-range": part.contentRange } : {}),
			},
			status: part ? 206 : 200,
		});
	});
}

const WIDTH = 1280;
const HEIGHT = 720;
const TILE = 80;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(name: string, data: Buffer): Buffer {
	const body = Buffer.concat([Buffer.from(name, "latin1"), data]);
	const out = Buffer.alloc(body.length + 8);
	out.writeUInt32BE(data.length, 0);
	body.copy(out, 4);
	out.writeUInt32BE(crc32(body), body.length + 4);
	return out;
}

/**
 * A 1280 × 720 PNG of coloured squares, others for every `words`: the server
 * refuses a picture it has seen before.
 */
export function drawPicture(words: string): Buffer {
	const columns = WIDTH / TILE;
	const colours = Array.from({ length: (columns * HEIGHT) / TILE }, (_, i) =>
		createHash("sha256").update(`${words} ${i}`).digest().subarray(0, 3)
	);
	const rows: Buffer[] = [];
	for (let y = 0; y < HEIGHT; y += 1) {
		const first = Math.floor(y / TILE) * columns;
		const squares = colours
			.slice(first, first + columns)
			.map((colour) => Buffer.alloc(TILE * 3, colour));
		// Every line starts with its filter: none.
		rows.push(Buffer.alloc(1), ...squares);
	}
	const head = Buffer.alloc(13);
	head.writeUInt32BE(WIDTH, 0);
	head.writeUInt32BE(HEIGHT, 4);
	// 8 bits a colour, red green blue.
	head.set([8, 2], 8);
	return Buffer.concat([
		PNG,
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(Buffer.concat(rows))),
		chunk("IEND", Buffer.alloc(0)),
	]);
}
