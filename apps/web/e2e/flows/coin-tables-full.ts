// What the full tables of coin-tables-full.spec.ts share (#848): the accounts
// at the Refined table, two of them on a page and the others through the API
// their page would use, a look at both pages in both themes, and what is wrong
// with where things lie.
import {
	type Browser,
	expect,
	type Locator,
	type Page,
	test,
} from "@playwright/test";

import { onlyLocal, SLOW } from "../social-proof/kit";
import { enter, type Game, type Player, SHOTS } from "./coin-tables";

/** The most coins, so the longest numbers. No other test plays there. */
export const TABLE = "refined";
export const apiOf = (game: Game) => `/api/casino/${game}`;

/**
 * One account for each key, with `coins` each. The first one is at a desk and
 * the second one on a phone, both at the Refined table.
 */
export async function seatsFor<const Keys extends readonly string[]>(
	browser: Browser,
	game: Game,
	keys: Keys,
	coins: number
): Promise<{ -readonly [At in keyof Keys]: Player }> {
	onlyLocal();
	const players: Player[] = [];
	for (const [at, key] of keys.entries()) {
		players.push(await enter(browser, game, { coins, key, touch: at === 1 }));
	}
	for (const { page } of players.slice(0, 2)) {
		const answer = await page.goto(`/arcade/${game}?table=${TABLE}`);
		expect(answer?.status()).toBe(200);
	}
	return players as unknown as { -readonly [At in keyof Keys]: Player };
}

export const viewOf = async <T>({ api }: Player, game: Game): Promise<T> =>
	(await api.get<T>(`${apiOf(game)}?table=${TABLE}`)).body;

/** What the page of a player would send. */
export async function send(
	{ api, name }: Player,
	game: Game,
	path: string,
	body: object
): Promise<void> {
	const { body: answer, status } = await api.send(
		"POST",
		`${apiOf(game)}${path}`,
		{ ...body, table: TABLE }
	);
	expect(status, `${name} ${path}: ${JSON.stringify(answer)}`).toBe(200);
}

export const total = (deltas: readonly number[]) =>
	deltas.reduce((sum, delta) => sum + delta, 0);

/* ---------------------------------- looks --------------------------------- */

type Theme = "dark" | "light";

/** As another tab would tell it: the page keeps its state. */
async function paint(page: Page, theme: Theme): Promise<void> {
	await expect(async () => {
		await page.evaluate((value) => {
			window.localStorage.setItem("theme", value);
			window.dispatchEvent(
				new StorageEvent("storage", { key: "theme", newValue: value })
			);
		}, theme);
		await expect(page.locator("html")).toHaveClass(new RegExp(theme), {
			timeout: 1000,
		});
	}).toPass(SLOW);
}

/**
 * A picture of each page in both themes, only in the run that proves it
 * (e2e-one.yml). `parts`: only the window or the whole page, where a clock runs.
 */
export async function look(
	players: readonly Player[],
	name: string,
	parts: readonly ("page" | "view")[] = ["view", "page"]
): Promise<void> {
	if (!SHOTS) {
		return;
	}
	const info = test.info();
	await Promise.all(
		players.map(async ({ page }) => {
			const width = page.viewportSize()?.width;
			for (const theme of ["dark", "light"] as const) {
				await paint(page, theme);
				for (const part of parts) {
					await page.screenshot({
						animations: "disabled",
						fullPage: part === "page",
						path: info.outputPath(`full-${name}-${width}-${theme}-${part}.png`),
					});
				}
			}
		})
	);
}

/* ---------------------------------- places -------------------------------- */

/** On a phone the announcement and the plus button would lie on the cards. */
export async function expectNoFloats({ page }: Player): Promise<void> {
	if ((page.viewportSize()?.width ?? 0) < 768) {
		await expect(page.locator("[data-post-button]")).toBeHidden();
		await expect(page.locator("[data-announcement-float]")).toBeHidden();
	}
}

/**
 * What cannot be read in `boxes`: boxes over each other, words that hang out,
 * are cut off or lie on other words, cards that hang out, and cards or chips
 * on top of words. Cards on their way to the table land first.
 */
export const crowdedIn = (boxes: Locator): Promise<string[]> =>
	boxes.evaluateAll(async (found) => {
		// A card is marked while it waits at the deck, flies or turns over.
		const until = performance.now() + 5000;
		while (
			performance.now() < until &&
			found.some((box) => box.querySelector("[data-moving]"))
		) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
		interface Piece {
			box: DOMRect;
			line: Node;
			node: Element;
			text: string;
		}
		const CARD = '[data-slot="playing-card"]';
		const SOLID = `${CARD}, .roulette-chip`;
		const over = (a: DOMRect, b: DOMRect, by = 1.5) =>
			Math.min(a.right, b.right) - Math.max(a.left, b.left) > by &&
			Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by;
		const within = (a: DOMRect, b: DOMRect) =>
			a.left >= b.left - 1.5 &&
			a.right <= b.right + 1.5 &&
			a.top >= b.top - 1.5 &&
			a.bottom <= b.bottom + 1.5;
		const short = (text: string | null) =>
			(text ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
		/** Without what the end of the line hides. */
		const seen = (rect: DOMRect, parent: Element) => {
			const { right } = parent.getBoundingClientRect();
			return getComputedStyle(parent).overflowX === "visible"
				? rect
				: new DOMRect(
						rect.x,
						rect.y,
						Math.min(rect.right, right) - rect.x,
						rect.height
					);
		};
		const wrong: string[] = [];
		for (const [at, element] of found.entries()) {
			const box = element.getBoundingClientRect();
			for (const other of found.slice(at + 1)) {
				if (over(box, other.getBoundingClientRect())) {
					wrong.push(
						`${short(element.textContent)} lies over ${short(other.textContent)}`
					);
				}
			}
			const words: Piece[] = [];
			const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
			while (walker.nextNode()) {
				const { currentNode: node } = walker;
				const parent = node.parentElement;
				if (
					!(parent && short(node.textContent)) ||
					parent.closest(".sr-only")
				) {
					continue;
				}
				const range = document.createRange();
				range.selectNodeContents(node);
				words.push(
					...[...range.getClientRects()].map((rect) => ({
						box: seen(rect, parent),
						line: node,
						node: parent,
						text: short(node.textContent),
					}))
				);
				if (
					parent.scrollWidth > parent.clientWidth + 1 &&
					getComputedStyle(parent).overflowX !== "visible"
				) {
					wrong.push(`${short(node.textContent)} is cut off`);
				}
			}
			const free = words.filter(({ node }) => !node.closest(SOLID));
			const solids = [...element.querySelectorAll(SOLID)].map((node) => ({
				box: node.getBoundingClientRect(),
				line: node,
				node,
				text: short(node.textContent),
			}));
			for (const [n, word] of free.entries()) {
				if (!within(word.box, box)) {
					wrong.push(`${word.text} hangs out`);
				}
				for (const other of [...free.slice(n + 1), ...solids]) {
					if (word.line !== other.line && over(word.box, other.box)) {
						wrong.push(`${other.text} lies on ${word.text}`);
					}
				}
			}
			for (const { box: card, node, text } of solids) {
				if (node.matches(CARD) && !within(card, box)) {
					wrong.push(`the card ${text} hangs out`);
				}
			}
			const chips = solids.filter(({ node }) => node.matches(".roulette-chip"));
			for (const [n, chip] of chips.entries()) {
				for (const other of chips.slice(n + 1)) {
					if (over(chip.box, other.box)) {
						wrong.push(`chip ${other.text} lies on chip ${chip.text}`);
					}
				}
			}
		}
		return wrong;
	});

/** Every button of a turn is on the screen and a finger lands on it. */
export async function expectInReach(buttons: Locator): Promise<void> {
	const covered = await buttons.evaluateAll((found) =>
		found
			.filter((button) => {
				const { height, left, top, width } = button.getBoundingClientRect();
				const hit = document.elementFromPoint(
					left + width / 2,
					top + height / 2
				);
				return !(hit && button.contains(hit)) || height < 40;
			})
			.map(({ textContent }) => textContent)
	);
	expect(await buttons.count()).toBeGreaterThan(0);
	expect.soft(covered, "buttons that cannot be pressed").toEqual([]);
}
