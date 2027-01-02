/// <reference types="bun" />

/**
 * Buttons that go away or go off when they are pressed (#6632). The browser
 * then drops the focus to the top of the page, and the next Tab of a player on
 * a keyboard starts from there. Each check names the files that regress.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const WEB = join(import.meta.dir, "../components");
const SITE = join(import.meta.dir, "../../../../packages/site/src/components");
const sourceOf = (path: string) => readFileSync(path, "utf8");

const KEEPS = /keepFocusNear\(event\)/g;
const GOES_ON = /onFocus=\{goToNew\}/;
const RAW_BUTTON = /<button\b(?:=>|[^>])*>/g;
const OFF_WHILE_BUSY =
	/\sdisabled=\{[^}]*(?:[bB]usy|disabled|loading|[pP]ending|stopping|tierIndex)/;
const SAYS_RESULTS = /<SearchStatus\b|foundLine\(found\.length\)/;

/** How many buttons of the file take themselves, or their row, away. */
const GO_AWAY: Record<string, number> = {
	"birthday/gifts/send/gift-items.tsx": 1,
	"blueprints/blueprints-view.tsx": 2,
	"commerce/bundles/bundle-form.tsx": 1,
	"commerce/exchange/gifts-panel.tsx": 2,
	"commerce/withdraw/picks-panel.tsx": 1,
	"events/event-boosts-editor.tsx": 1,
	"events/event-campaign-contract.tsx": 1,
	"events/event-challenge-field.tsx": 1,
	"events/event-co-hosts-field.tsx": 1,
	"events/event-contracts-field.tsx": 1,
	"events/event-tags-input.tsx": 1,
	"guilds/guild-actions.tsx": 4,
	"guilds/guild-members.tsx": 3,
	"guilds/guild-notice-answer.tsx": 2,
	"guilds/invite-dialog.tsx": 1,
	"guilds/invite-links.tsx": 1,
	"guilds/my-guild-panel.tsx": 2,
	"hire/asks-panel.tsx": 2,
	"inventory/inventory-parts.tsx": 1,
	"inventory/new-items.tsx": 1,
	"market/mysterybox-pack.tsx": 1,
	"market/offer-builder/offer-side-panel.tsx": 1,
	"market/posts/posts-board.tsx": 1,
	"market/posts/wants-editor.tsx": 1,
	"market/sell/sell-for-items.tsx": 1,
	"secret-santa/gift-picker.tsx": 1,
	"servers/queue/queue-button.tsx": 3,
	"social/featured-chosen.tsx": 1,
	"social/featured-stats-picker.tsx": 1,
	"social/profile-runs.tsx": 1,
	"tf2/outpost/bookmarks-list.tsx": 1,
	"tf2/outpost/outpost.tsx": 1,
	"workshop/client.tsx": 2,
	"workshop/submission-fields.tsx": 1,
};
const GO_AWAY_SITE: Record<string, number> = {
	"chat/emotes-dialog.tsx": 1,
	"servers/interested/want-button.tsx": 2,
	"servers/party/party-members.tsx": 2,
	"social/feed-empty.tsx": 2,
	"social/friend-buttons.tsx": 2,
	"social/held-comment.tsx": 3,
	"social/link-card.tsx": 1,
	"social/messages/groups/group-invite.tsx": 2,
	"social/messages/groups/members-dialog.tsx": 1,
	"social/picture-strip.tsx": 1,
};

/** "Show more" that goes away once everything shows. */
const SHOW_MORE = [
	"legends/legends-boss-board.tsx",
	"social/featured-picker.tsx",
	"wishlist/friends-wishlists.tsx",
];

/** Plain buttons that wait for an answer, or reach their end, under a press. */
const STAY_ON = [
	join(WEB, "battlepass/campaign-track.tsx"),
	join(WEB, "bulk-jobs/bulk-toast.tsx"),
	join(WEB, "flair/flair-settings.tsx"),
	join(WEB, "flair/look-tiles.tsx"),
	join(WEB, "helpers/thank-form.tsx"),
	join(WEB, "home-widgets/widgets/events.tsx"),
	join(WEB, "legends/legends-boss-board.tsx"),
	join(WEB, "servers/play/friends-playing.tsx"),
	join(WEB, "servers/queue/queue-button.tsx"),
	join(SITE, "servers/interested/want-button.tsx"),
];

/** Searches whose results show under the field while the focus stays in it. */
const SEARCHES = [
	join(WEB, "events/event-challenge-field.tsx"),
	join(WEB, "events/event-co-host-search.tsx"),
	join(WEB, "guilds/invite-dialog.tsx"),
	join(WEB, "guilds-hq/live/pick-contract-list.tsx"),
	join(WEB, "helpers/thank-form.tsx"),
	join(WEB, "social/featured-picker.tsx"),
	join(SITE, "servers/party/target-picker.tsx"),
];

const forgetful = (folder: string, files: Record<string, number>) =>
	Object.entries(files)
		.filter(
			([file, count]) =>
				(sourceOf(join(folder, file)).match(KEEPS) ?? []).length < count
		)
		.map(([file]) => file);

describe("the place of the keyboard", () => {
	test("is kept by every button that goes away with its press", () => {
		expect(forgetful(WEB, GO_AWAY)).toEqual([]);
		expect(forgetful(SITE, GO_AWAY_SITE)).toEqual([]);
	});

	test("is kept by a button that asks before its row goes away", () => {
		expect(sourceOf(join(SITE, "core/confirm-button.tsx"))).toContain(
			"keepFocusAfterQuestion(opener.ref.current)"
		);
		expect(sourceOf(join(SITE, "core/reason-dialog.tsx"))).toContain(
			"keepFocusAfterQuestion(opener.current)"
		);
	});

	test("goes on in the list when Show more is gone", () => {
		expect(
			SHOW_MORE.filter((file) => !GOES_ON.test(sourceOf(join(WEB, file))))
		).toEqual([]);
	});

	test("stays on a plain button that waits: aria-disabled, not disabled", () => {
		const off = STAY_ON.filter((path) =>
			(sourceOf(path).match(RAW_BUTTON) ?? []).some((tag) =>
				OFF_WHILE_BUSY.test(tag)
			)
		);
		expect(off).toEqual([]);
	});
});

test("a search says what it found", () => {
	const silent = SEARCHES.filter((path) => !SAYS_RESULTS.test(sourceOf(path)));
	expect(silent).toEqual([]);
});
