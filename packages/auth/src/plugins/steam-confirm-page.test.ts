import { describe, expect, test } from "bun:test";

import {
	NATIVE_CONFIRM_CSP,
	nativeConfirmPage,
	nativeResultPage,
	schemeOf,
} from "./steam-confirm-page";

/** An inline event handler attribute (`onclick=`, `onerror=` ...). */
const INLINE_HANDLER_RE = /\son[a-z]+=/i;

const ACCOUNT = {
	image: "https://avatars.steamstatic.com/abc_full.jpg",
	name: "myst",
};

const page = (
	input: Partial<Parameters<typeof nativeConfirmPage>[0]> = {}
): Response =>
	nativeConfirmPage({
		account: ACCOUNT,
		cancelURL: "titan-desktop://auth?error=access_denied",
		continueURL: "titan-desktop://auth?code=abc",
		expiresInSeconds: 60,
		...input,
	});

describe("nativeConfirmPage", () => {
	test("names the app and the account and links both ways", async () => {
		const html = await page().text();
		expect(html).toContain("Sign in to Titan Launcher?");
		expect(html).toContain("<strong>myst</strong>");
		expect(html).toContain(">Titan</div>");
		expect(html).not.toContain("Steam ID");
		expect(html).toContain(
			'<a class="go" href="titan-desktop://auth?code=abc" rel="noreferrer">'
		);
		expect(html).toContain(
			'<a class="no" href="titan-desktop://auth?error=access_denied" rel="noreferrer">'
		);
		expect(html).toContain(`<img src="${ACCOUNT.image}"`);
	});

	test("carries its own policy and has no script", async () => {
		const res = page();
		expect(res.headers.get("content-security-policy")).toBe(NATIVE_CONFIRM_CSP);
		expect(NATIVE_CONFIRM_CSP).not.toContain("script");
		expect(res.headers.get("cache-control")).toBe("no-store");
		expect(res.headers.get("x-frame-options")).toBe("DENY");
		const html = await res.text();
		expect(html).not.toContain("<script");
		expect(html).not.toMatch(INLINE_HANDLER_RE);
	});

	test("escapes what the player and the app control", async () => {
		const html = await page({
			account: {
				image: 'https://x.test/a.jpg"><i id="x">',
				name: '<b>"me"</b>&',
			},
			cancelURL: 'hype://auth?error="x"',
			continueURL: 'hype://auth?code=a"><b>',
		}).text();
		expect(html).toContain("&lt;b&gt;&quot;me&quot;&lt;/b&gt;&amp;");
		expect(html).toContain('href="hype://auth?code=a&quot;&gt;&lt;b&gt;"');
		expect(html).toContain('href="hype://auth?error=&quot;x&quot;"');
		expect(html).toContain(
			'src="https://x.test/a.jpg&quot;&gt;&lt;i id=&quot;x&quot;&gt;"'
		);
		expect(html).not.toContain("<b>");
		expect(html).not.toContain('<i id="x">');
	});

	test("shows the first letter when there is no https picture", async () => {
		const pages = await Promise.all(
			[null, "http://x.test/a.jpg", "javascript:alert(1)"].map((image) =>
				page({ account: { ...ACCOUNT, image, name: " myst" } }).text()
			)
		);
		for (const html of pages) {
			expect(html).not.toContain("<img");
			expect(html).toContain('<span class="who" aria-hidden="true">m</span>');
		}
	});

	test("only our own apps get the Titan mark on the app tile", async () => {
		expect(await page().text()).toContain('<span class="app">');
		const other = await page({
			cancelURL: "evil://auth?error=access_denied",
			continueURL: "evil://auth?code=abc",
		}).text();
		expect(other).toContain('<span class="app other">');
		expect(other).toContain("Sign in to an app (evil://)?");
		expect(other).toContain("Start the sign-in again from the app.");
	});

	test("stops offering Continue just before the code runs out", async () => {
		expect(await page().text()).toContain(":root{--ttl:55s}");
		expect(await page().text()).toContain("it works for 1 minute.");
		const short = await page({ expiresInSeconds: 3 }).text();
		expect(short).toContain(":root{--ttl:1s}");
		expect(short).toContain("it works for 3 seconds.");
	});
});

describe("nativeConfirmPage hand-off", () => {
	test("says the tab can close and Continue can be pressed again", async () => {
		const html = await page().text();
		expect(html).toContain(
			"Once Titan Launcher opens you are signed in, and you can close this tab."
		);
		expect(html).toContain("Nothing happened? Press Continue again");
	});
});

const APP_ERROR = "titan-desktop://auth?state=ab12&error=access_denied";

describe("nativeResultPage", () => {
	test("a cancel hands the error to the app, by itself and from the button", async () => {
		const res = nativeResultPage({
			appURL: APP_ERROR,
			result: { kind: "cancelled" },
		});
		expect(res.status).toBe(200);
		expect(res.headers.get("content-security-policy")).toBe(NATIVE_CONFIRM_CSP);
		expect(res.headers.get("cache-control")).toBe("no-store");
		expect(res.headers.get("x-frame-options")).toBe("DENY");
		const html = await res.text();
		expect(html).toContain("<title>Sign-in cancelled</title>");
		expect(html).toContain("<h1>Sign-in cancelled</h1>");
		expect(html).toContain("Nothing was shared with Titan Launcher.");
		expect(html).toContain("You can close this tab.");
		const href = "titan-desktop://auth?state=ab12&amp;error=access_denied";
		expect(html).toContain(
			`<meta http-equiv="refresh" content="1;url=${href}">`
		);
		expect(html).toContain(
			`<a class="go" href="${href}" rel="noreferrer">Back to Titan Launcher`
		);
		expect(html).toContain(">Titan</div>");
		expect(html).not.toContain("<script");
		expect(html).not.toMatch(INLINE_HANDLER_RE);
	});

	test("a failure says whose side failed and how to retry", async () => {
		const steamSide = await nativeResultPage({
			appURL: APP_ERROR,
			result: { kind: "failed", reason: "steam" },
		}).text();
		expect(steamSide).toContain("<h1>Sign-in didn't finish</h1>");
		expect(steamSide).toContain("Steam could not confirm this sign-in");
		expect(steamSide).toContain("Press Sign in again in Titan Launcher.");
		const ours = await nativeResultPage({
			appURL: APP_ERROR,
			result: { kind: "failed", reason: "ours" },
		}).text();
		expect(ours).toContain("Something went wrong on our side");
	});

	test("a ban links to the ban page first, then back to the app", async () => {
		const html = await nativeResultPage({
			appURL: APP_ERROR,
			result: { banURL: "https://titan.tf/banned?ban=t", kind: "banned" },
		}).text();
		expect(html).toContain("<h1>This account is banned</h1>");
		expect(html).toContain(
			'<a class="go" href="https://titan.tf/banned?ban=t" rel="noreferrer">See the ban'
		);
		expect(html).toContain(
			'<a class="no" href="titan-desktop://auth?state=ab12'
		);
	});

	test("a ban stays open where going back would close or replace it", async () => {
		const banPage = (appURL: string) =>
			nativeResultPage({
				appURL,
				result: { banURL: "https://titan.tf/banned?ban=t", kind: "banned" },
			}).text();
		const pages = await Promise.all(
			[
				"hype://auth?error=banned_user",
				"http://127.0.0.1:49152/auth?error=banned_user",
			].map(banPage)
		);
		for (const html of pages) {
			expect(html).toContain('href="https://titan.tf/banned?ban=t"');
			expect(html).toContain(">Back to ");
			expect(html).not.toContain("http-equiv");
			expect(html).not.toContain("should come back by itself");
		}
		expect(await banPage(APP_ERROR)).toContain('http-equiv="refresh"');
	});

	test("an ended sign-in has no app link and no refresh", async () => {
		const html = await nativeResultPage({
			appURL: null,
			result: { kind: "ended" },
		}).text();
		expect(html).toContain("<h1>This sign-in has ended</h1>");
		expect(html).not.toContain("http-equiv");
		expect(html).not.toContain("<a ");
	});

	test("escapes the app link and names other apps plainly", async () => {
		const html = await nativeResultPage({
			appURL: 'evil://auth?error=x"><b>',
			result: { kind: "cancelled" },
		}).text();
		expect(html).toContain("Nothing was shared with an app (evil://).");
		expect(html).toContain('<span class="app other">');
		expect(html).toContain(
			'content="1;url=evil://auth?error=x&quot;&gt;&lt;b&gt;"'
		);
		expect(html).not.toContain("<b>");
	});
});

describe("schemeOf", () => {
	test("reads the scheme, lower-cased", () => {
		expect(schemeOf("Titan-Desktop://auth")).toBe("titan-desktop:");
		expect(schemeOf("https://titan.tf/x")).toBe("https:");
	});

	test("is null for relative URLs", () => {
		expect(schemeOf("/x?next=a:b")).toBeNull();
		expect(schemeOf("x")).toBeNull();
	});
});
