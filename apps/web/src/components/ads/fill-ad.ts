import { AD_SIZE, type AdNetwork } from "@/lib/ads";

/** Nitro's queue: calls made before its script has loaded wait in `queue`. */
interface NitroAds {
	addUserToken: (...args: unknown[]) => void;
	createAd: (...args: unknown[]) => Promise<unknown>;
	queue: unknown[];
}

declare global {
	interface Window {
		adsbygoogle?: unknown[];
		nitroAds?: NitroAds;
	}
}

/** Set on a box once its ad was asked for: one request per box. */
const ASKED = "data-ad-asked";

/** Adds a network's script to the page, once. */
function loadScript(src: string, attributes: Record<string, string>) {
	if ([...document.scripts].some((present) => present.src === src)) {
		return;
	}
	const script = document.createElement("script");
	script.async = true;
	script.src = src;
	for (const [name, value] of Object.entries(attributes)) {
		script.setAttribute(name, value);
	}
	document.head.append(script);
}

/** The queue from Nitro's install guide (help.nitropay.com). */
function nitroQueue(): NitroAds {
	const queue: unknown[] = [];
	return {
		addUserToken: (...args) => {
			queue.push(["addUserToken", args]);
		},
		createAd: (...args) =>
			new Promise((resolve) => {
				queue.push(["createAd", args, resolve]);
			}),
		queue,
	};
}

function fillNitro(box: HTMLElement, siteId: string) {
	window.nitroAds ??= nitroQueue();
	window.nitroAds.createAd(box.id, {
		sizes: [[String(AD_SIZE.width), String(AD_SIZE.height)]],
	});
	loadScript(`https://s.nitropay.com/ads-${siteId}.js`, {
		"data-cfasync": "false",
		// The site changes pages without a reload; Nitro follows by itself.
		"data-spa": "auto",
	});
}

function fillAdsense(box: HTMLElement, client: string, unit: string) {
	const ad = document.createElement("ins");
	ad.className = "adsbygoogle";
	ad.style.display = "inline-block";
	ad.style.height = `${AD_SIZE.height}px`;
	ad.style.width = `${AD_SIZE.width}px`;
	ad.setAttribute("data-ad-client", client);
	ad.setAttribute("data-ad-slot", unit);
	box.append(ad);
	window.adsbygoogle ??= [];
	window.adsbygoogle.push({});
	loadScript(
		`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`,
		{ crossorigin: "anonymous" }
	);
}

/**
 * Asks the network for the ad of a box that is on the page. The server has
 * already decided that this viewer gets one (ad-slot.tsx); a box that is
 * hidden on a narrow screen loads nothing.
 */
export function fillAd(box: HTMLElement, network: AdNetwork) {
	if (box.hasAttribute(ASKED) || box.clientWidth < AD_SIZE.width) {
		return;
	}
	box.setAttribute(ASKED, "");
	if (network.kind === "nitro") {
		fillNitro(box, network.siteId);
	} else {
		fillAdsense(box, network.client, network.unit);
	}
}
