// Runtime probe of the Expo app (apps/native) through its web target: every
// tab and stack screen renders seeded data without runtime errors, the key
// mutations reach the API with an Idempotency-Key, and the persisted offline
// cache is cleared when another account signs in. See README.md.
//
// The tests live in suites/ by subject; this file is the one Playwright entry
// and keeps the order the probe always ran in (Playwright's documented way to
// order tests across files): it shares one seeded database, and the later
// describes change trades, listings and favourites the earlier ones read.
import { test } from "@playwright/test";

import { controlNames } from "./suites/a11y";
import { accountSwitch } from "./suites/account-switch";
import { appShellFindings } from "./suites/app-shell";
import { forumReactions, forumSignedOut, forumWriting } from "./suites/forum";
import { idempotentMutations } from "./suites/mutations";
import { offlineFeedback } from "./suites/offline";
import { pagedLists } from "./suites/pagination";
import { r3Findings } from "./suites/r3-findings";
import { refusals } from "./suites/refusals";
import {
	detailScreens,
	signedInScreens,
	signedOutTabs,
} from "./suites/screens";
import { signedInAs } from "./support/session";

test.describe("signed out", () => {
	signedOutTabs();
	forumSignedOut();
});

test.describe("signed in (u06)", () => {
	signedInAs("u06");
	signedInScreens();
	detailScreens();
});

// Regressions for the r3 native findings (each failed before its fix).
test.describe("native findings", () => {
	signedInAs("u06");
	r3Findings();
});

test.describe("mutations send an Idempotency-Key", () => {
	signedInAs("u06", { acceptDialogs: true });
	idempotentMutations();
});

test.describe("account switch", accountSwitch);

// Regressions for the r5 native findings (each failed before its fix).
test.describe("r5 native findings", () => {
	signedInAs("u06");
	offlineFeedback();
	controlNames();
	pagedLists();
	appShellFindings();
});

// Answers that are not the usual one (each was silent or wrong before its fix).
test.describe("refusals", () => {
	signedInAs("u06");
	refusals();
});

// Last: its new thread moves to the top of the forum the others read.
test.describe("forum", () => {
	signedInAs("u06");
	forumWriting();
	forumReactions();
});
