// How the tap measurement (web-speed-taps.mjs, #4584) hears its own tap. It
// listens on the whole page and not on the link: the picture of a player on the
// podium is a link only until the figure in 3D takes its place. The browser
// then taps the next link, the page opens, and a listener on the first link
// never hears of it.

/**
 * In the page, from its first moment. The clock starts with the first click on
 * a link that fits `link`. A click on anything else is kept in `__missed`: that
 * tap is lost for a player too.
 */
export function hearTap({ link, longest }) {
	window.addEventListener(
		"click",
		({ target }) => {
			if (window.__tap || window.__missed) {
				return;
			}
			if (target.closest(link)) {
				window.__tap = window.__watchTap({ longest });
				return;
			}
			const name = target.getAttribute("class") ?? "";
			window.__missed = `${target.tagName.toLowerCase()} ${name}`.trim();
		},
		{ capture: true }
	);
}

/** What the page saw of the tap, or an error that says where the tap went. */
export async function tapSeen(page, nameOf, timeout) {
	try {
		await page.waitForFunction(
			() => Boolean(window.__tap || window.__missed),
			undefined,
			{ timeout }
		);
	} catch (error) {
		throw new Error(`no click came, the page is ${nameOf(page.url())}`, {
			cause: error,
		});
	}
	const missed = await page.evaluate(() => window.__missed);
	if (missed) {
		throw new Error(`the tap was lost, it came to: ${missed}`);
	}
	return await page.evaluate(() => window.__tap);
}
