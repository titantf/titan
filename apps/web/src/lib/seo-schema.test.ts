import { describe, expect, mock, test } from "bun:test";

// lib/seo reads the site origin from the env at load; tests have no varlock.
mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const { absoluteUrl } = await import("@/lib/seo");
const {
	articleNode,
	commentNode,
	compact,
	eventNode,
	forumPostingNode,
	gameServerNode,
	headline,
	htmlText,
	interactionCounters,
	personNode,
	productNode,
	profilePageNode,
} = await import("./seo-schema");

const STEAM_ID = "76561198012345678";
const AVATAR = "https://avatars.steamstatic.com/abc_full.jpg";

describe("compact", () => {
	test("drops undefined, null, empty strings and empty lists but keeps zero and false", () => {
		expect(
			compact({ a: undefined, b: null, c: "", d: [], e: 0, f: false, g: "x" })
		).toEqual({ e: 0, f: false, g: "x" });
	});
});

describe("htmlText", () => {
	test("strips tags, decodes entities and keeps words apart across blocks", () => {
		expect(
			htmlText(
				"<p>Hello&nbsp;<b>world</b> &amp; friends</p><p>Second&#33; &#x41;</p>"
			)
		).toBe("Hello world & friends Second! A");
	});
	test("leaves an unknown entity as it is", () => {
		expect(htmlText("a &bogus; b")).toBe("a &bogus; b");
	});
});

describe("headline", () => {
	test("keeps a short title and cuts a long one on a word under 110 characters", () => {
		expect(headline("Short title")).toBe("Short title");
		const long = headline("word ".repeat(40));
		expect(long.length).toBeLessThanOrEqual(110);
		expect(long.endsWith("…")).toBe(true);
	});
});

describe("interactionCounters", () => {
	test("keeps real counts (zero too) and leaves out missing or negative ones", () => {
		expect(
			interactionCounters({
				CommentAction: 3,
				FollowAction: undefined,
				LikeAction: 0,
				ViewAction: -1,
			})
		).toEqual([
			{
				"@type": "InteractionCounter",
				interactionType: "https://schema.org/CommentAction",
				userInteractionCount: 3,
			},
			{
				"@type": "InteractionCounter",
				interactionType: "https://schema.org/LikeAction",
				userInteractionCount: 0,
			},
		]);
	});
});

describe("personNode", () => {
	test("links the player's profile and leaves out a missing avatar", () => {
		expect(
			personNode({ avatar: "", name: "Scout", steamId: STEAM_ID })
		).toEqual({
			"@type": "Person",
			name: "Scout",
			url: absoluteUrl(`/u/${STEAM_ID}`),
		});
	});
	test("names a player without the colour codes of their Steam name", () => {
		expect(personNode({ name: "<#ef8141>Scout" }).name).toBe("Scout");
	});
});

describe("profilePageNode", () => {
	test("has the Person as mainEntity with name, identifier, image and counts", () => {
		const node = profilePageNode({
			avatar: AVATAR,
			joinedAt: "2015-04-01T00:00:00.000Z",
			name: "Heavy",
			received: { FollowAction: 12 },
			steamId: STEAM_ID,
			text: "Sandvich enjoyer",
			written: { WriteAction: 40 },
		});
		const person = node.mainEntity as Record<string, unknown>;
		expect(node["@type"]).toBe("ProfilePage");
		expect(node.dateCreated).toBe("2015-04-01T00:00:00.000Z");
		expect(person).toMatchObject({
			"@type": "Person",
			description: "Sandvich enjoyer",
			identifier: STEAM_ID,
			image: AVATAR,
			name: "Heavy",
			url: absoluteUrl(`/u/${STEAM_ID}`),
		});
		expect(person.interactionStatistic).toHaveLength(1);
		expect(person.agentInteractionStatistic).toHaveLength(1);
	});
	test("a bare profile has no empty fields", () => {
		const node = profilePageNode({ name: "Spy", steamId: STEAM_ID });
		expect(node.mainEntity).toEqual({
			"@type": "Person",
			identifier: STEAM_ID,
			name: "Spy",
			url: absoluteUrl(`/u/${STEAM_ID}`),
		});
	});
});

describe("forumPostingNode", () => {
	const author = { avatar: AVATAR, name: "Medic", steamId: STEAM_ID };
	test("carries the fields Google needs: author.name, datePublished and text", () => {
		const node = forumPostingNode({
			author,
			commentCount: 2,
			comments: [
				{
					author,
					datePublished: "2026-12-01T10:00:00.000Z",
					likes: 1,
					replies: [
						{
							author,
							datePublished: "2026-12-01T11:00:00.000Z",
							text: "Reply",
						},
						{ author, datePublished: "2026-12-01T12:00:00.000Z", text: "" },
					],
					text: "First!",
				},
			],
			datePublished: "2026-12-01T09:00:00.000Z",
			headline: "Uber tips",
			path: "/forum/thread/abc",
			text: "Pop it early.",
			viewCount: 50,
		});
		expect(node).toMatchObject({
			"@type": "DiscussionForumPosting",
			author: { "@type": "Person", name: "Medic" },
			datePublished: "2026-12-01T09:00:00.000Z",
			headline: "Uber tips",
			text: "Pop it early.",
			url: absoluteUrl("/forum/thread/abc"),
		});
		const [comment] = node.comment as Record<string, unknown>[];
		expect(comment).toMatchObject({ "@type": "Comment", text: "First!" });
		// The empty reply is left out.
		expect(comment.comment).toHaveLength(1);
		expect(node.interactionStatistic).toHaveLength(2);
		expect(node.dateModified).toBeUndefined();
	});
	test("commentNode needs no url", () => {
		expect(
			commentNode({ author, datePublished: "2026-01-01", text: "Hi" }).url
		).toBeUndefined();
	});
});

describe("productNode", () => {
	test("a multi-line description is one line in JSON-LD (#1257)", () => {
		const node = productNode({
			description: "Line one\nLine two\r\n  Line three ",
			name: "Hat",
			path: "/items/1-hat",
		});
		expect(node.description).toBe("Line one Line two Line three");
		expect(
			productNode({ description: " \n ", name: "Hat", path: "/items/1-hat" })
				.description
		).toBeUndefined();
	});
	test("a site look names the still it is made of, or no picture", () => {
		const imageOf = (id: string) =>
			productNode({
				image: `/site-look/${id}`,
				name: "Look",
				path: "/items/1-look",
			}).image;
		expect(imageOf("theme-badlands")).toBe(
			absoluteUrl("/themes/badlands/day.webp")
		);
		expect(imageOf("effect-confetti")).toBeUndefined();
	});
	test("has no offers for a price that is not in a real currency", () => {
		const node = productNode({
			description: "A hat",
			image: "images/items/hat.png",
			name: "Unusual Team Captain",
			offer: { price: 1200, priceCurrency: "credits" },
			path: "/item/12045",
			sku: "12045",
		});
		expect(node).toMatchObject({
			"@type": "Product",
			image: absoluteUrl("/assets/images/items/hat.png"),
			name: "Unusual Team Captain",
		});
		expect(node.offers).toBeUndefined();
	});
	test("lists an offer with an ISO currency and a two-decimal price", () => {
		const node = productNode({
			name: "Key",
			offer: { price: 2.5, priceCurrency: "USD" },
			path: "/market/key",
		});
		expect(node.offers).toMatchObject({
			"@type": "Offer",
			price: "2.50",
			priceCurrency: "USD",
		});
	});
});

describe("eventNode", () => {
	test("is an online event at the page's url, organised by the site", () => {
		const node = eventNode({
			name: "Killing Camp",
			path: "/events/1",
			startDate: "2026-12-20T18:00:00.000Z",
		});
		expect(node).toMatchObject({
			"@type": "Event",
			eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
			location: { "@type": "VirtualLocation", url: absoluteUrl("/events/1") },
			startDate: "2026-12-20T18:00:00.000Z",
		});
		expect(node.endDate).toBeUndefined();
	});
});

describe("articleNode", () => {
	test("falls back to the site as author and always names the publisher", () => {
		const node = articleNode({
			datePublished: "2026-11-01T00:00:00.000Z",
			headline: "Patch 512",
			path: "/patches/512",
			type: "TechArticle",
		});
		expect(node).toMatchObject({
			"@type": "TechArticle",
			author: { "@type": "Organization" },
			publisher: { "@type": "Organization" },
		});
	});
});

describe("gameServerNode", () => {
	test("keeps zero players and says whether the server is up", () => {
		expect(
			gameServerNode({
				name: "Titan #1",
				online: true,
				path: "/servers/a",
				playersOnline: 0,
			})
		).toMatchObject({
			"@type": "GameServer",
			playersOnline: 0,
			serverStatus: "https://schema.org/OnlineServerStatus",
		});
	});
});
