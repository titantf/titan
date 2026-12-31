// Answers that get lost, never come or come late (#6013, #6020, #6021, #6023,
// #6026, #6028, #6029) for the Web shots workflow, the set "lost-answers" of
// web-shots-fixtures.mjs. Alone on /login and /login/link; named with the set
// that signs the player in on the other pages. The log says what the page
// sent. Nothing of it reaches titan.tf.
//   shop-buy lost-answers         /shop: the first two purchases lose their
//                                 answer, the third gets one
//   theme-designer lost-answers   /theme: the first own picture is refused, the
//                                 next one takes 25 s
//   lost-answers wardrobe-looks   /loadout/website: a page background is on this
//                                 device; saving it takes 25 s
//   chat lost-answers             the mini chat: the first read of missed lines
//                                 fails, the next one brings a line

import { missedLine } from "./web-shots-chat.mjs";

const SITE = "https://titan.tf";
const BUY = `${SITE}/api/commerce/shop/buy`;
const LINK = `${SITE}/api/auth/sign-in/email-link`;
const UPLOADS = `${SITE}/api/media/uploads`;
const BACKGROUND = `${SITE}/api/page-background`;
const CHAT = /^https:\/\/titan\.tf\/api\/chat\/messages(\?|$)/;

const LOST_PURCHASES = 2;
/** Longer than the 20 s a request without a file gets. */
const SLOW_MS = 25_000;
const REFUSED = "f".repeat(32);
/** The address the first kept picture has (web-shots-kept-pictures.mjs). */
const STORED = `${"1".padStart(30, "0")}00`;

const slowly = () => new Promise((resolve) => setTimeout(resolve, SLOW_MS));

const stored = ({ animated, id }) => ({
	animated,
	bytes: 1000,
	height: 1080,
	id,
	type: animated ? "image/gif" : "image/webp",
	url: `${SITE}/uploads/${id}.${animated ? "gif" : "webp"}`,
	width: 1920,
});

/** In the page: a page background only this browser has. */
function backgroundHere() {
	if (window.location.pathname !== "/loadout/website") {
		return;
	}
	const open = indexedDB.open("titan-page-background", 1);
	open.onupgradeneeded = () => open.result.createObjectStore("picture");
	open.onsuccess = async () => {
		const canvas = new OffscreenCanvas(1280, 720);
		const pen = canvas.getContext("2d");
		pen.fillStyle = "#5b7f95";
		pen.fillRect(0, 0, 1280, 720);
		pen.fillStyle = "#b8383b";
		pen.fillRect(0, 420, 1280, 300);
		const blob = await canvas.convertToBlob({ type: "image/webp" });
		const objects = open.result
			.transaction("picture", "readwrite")
			.objectStore("picture");
		// Kept already (saved, then loaded again): `add` leaves it as it is.
		objects.add({ blob, made: Date.now() }, "current").onerror = (event) =>
			event.preventDefault();
	};
}

/** Numbers the request keys in the order they were first sent. */
function keyNumbers() {
	const keys = [];
	return (request) => {
		const key = request.headers()["idempotency-key"];
		if (!key) {
			return "no request number";
		}
		if (!keys.includes(key)) {
			keys.push(key);
		}
		return `request number ${keys.indexOf(key) + 1}`;
	};
}

async function loseAnswers(context, name) {
	const say = (text) => console.log(`${name}: ${text}`);
	const numberOf = keyNumbers();
	let purchases = 0;
	let uploads = 0;
	let reads = 0;
	await context.addInitScript(backgroundHere);
	await context.route(BUY, async (route) => {
		purchases += 1;
		const lost = purchases <= LOST_PURCHASES;
		say(
			`purchase ${purchases} sent with ${numberOf(route.request())}, ${lost ? "its answer is lost" : "answered"}`
		);
		await (lost ? route.abort("connectionreset") : route.fallback());
	});
	await context.route(LINK, () => {
		say("sign-in link asked for, no answer ever comes");
	});
	await context.route(`${LINK}/verify`, async (route) => {
		say("sign-in link used, its answer is lost");
		await route.abort("connectionreset");
	});
	await context.route(UPLOADS, async (route) => {
		uploads += 1;
		if (uploads === 1) {
			say(`picture 1 stored as ${REFUSED}, a moving one`);
			await route.fulfill({ json: stored({ animated: true, id: REFUSED }) });
			return;
		}
		say(`picture ${uploads} sent, answered in ${SLOW_MS / 1000} s`);
		await slowly();
		await route
			.fulfill({ json: stored({ animated: false, id: STORED }) })
			.then(() => say(`picture ${uploads} answered`))
			.catch(() => say(`picture ${uploads}: the page had given up`));
	});
	await context.route(`${UPLOADS}/*`, async (route) => {
		if (route.request().method() !== "DELETE") {
			await route.fallback();
			return;
		}
		say(`picture ${route.request().url().split("/").at(-1)} removed again`);
		await route.fulfill({ json: { removed: true } });
	});
	await context.route(BACKGROUND, async (route) => {
		if (route.request().method() !== "PUT") {
			await route.fallback();
			return;
		}
		say(`page background sent, answered in ${SLOW_MS / 1000} s`);
		await slowly();
		await route
			.fulfill({ json: { bytes: 1000, height: 720, width: 1280 } })
			.then(() => say("page background answered"))
			.catch(() => say("page background: the page had given up"));
	});
	await context.route(CHAT, async (route) => {
		reads += 1;
		say(`missed lines asked for, read ${reads}${reads === 1 ? " fails" : ""}`);
		await (reads === 1
			? route.abort("connectionreset")
			: route.fulfill({ json: missedLine }));
	});
}

export const lostAnswers = () => ({
	keepsPictures: true,
	reads: {},
	setUp: loseAnswers,
	writes: [],
});
