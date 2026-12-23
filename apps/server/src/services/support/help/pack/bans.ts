// Help center pack: Bans. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const bansArticles: HelpPackArticle[] = [
	{
		category: "bans",
		content: `You appeal a ban on the website by signing in with Steam: the refused sign-in takes you to your ban page, which has an appeal form. Only false bans can be appealed, so explain why the ban is wrong.

## How to appeal

1. Go to the [login page](/login) and choose **Sign in with Steam**.
2. Because your account is banned, sign-in is refused and you see **This account is banned.** Choose **Details and appeal**.
3. The ban page shows the reason, the ban ID and either **Permanent Ban** or the date it expires.
4. Under **Appeal this ban**, explain why the ban is wrong and include anything staff should check. Use at least 20 characters.
5. Choose **Send appeal**.

Your appeal becomes an **Appeal a Ban** support ticket and goes to a staff vote.

## Read the answer and reply

Your appeal stays on the ban page under **Your appeal**, with what staff answered. While it is open, write under **Reply to staff** and choose **Send reply**. After the decision you can still read it there.

## How the vote works

- Staff vote to keep your ban or to lift it, each with a reason. The staff member who banned you can't vote.
- A side wins when enough staff agree: 30% of the staff who can vote, and at least 2 of them.
- The result is posted on your appeal, and you get an email. If the ban is lifted, you can sign in again.
- If staff decide it was a false ban, the staff member who gave it gets a strike.

## Good to know

- The link from the refused sign-in works for 1 hour. If it runs out, sign in with Steam again to get a fresh one.
- You can have one open appeal at a time. To add something, reply on it.
- Once your ban is lifted, your appeal is under [Tickets](/tickets) too.
- If you can still sign in (for example after a ban has ended), you can open an **Appeal a Ban** ticket yourself at [/tickets/new](/tickets/new).
- Do not use another account to get around a ban. That breaks the [rules](/rules).

## What makes a good appeal

- The ban ID shown on the ban page.
- What happened from your side, in a few clear sentences.
- Any screenshots or video that show the ban was a mistake.

## Banned at your third strike?

Your strikes are listed on the ban page too. If one of them is wrong, say which one and why. When staff take it back and you are below three again, the ban is lifted.

Related: [What are strikes?](/help/article/220) · [What does a website ban do?](/help) · [Bans docs](https://titan.tf/docs/help/bans)
`,
		featured: true,
		legacy: true,
		number: 13,
		revised: "2026-12-23T12:00:00.000Z",
		slug: "bans-how-to-appeal-a-ban",
		title: "How and where can I appeal a ban?",
	},
	{
		category: "bans",
		content: `Yes, in game. When you play on a Titan server, the chat filter gags you for 20 seconds if you keep sending the same line, and players can start a vote to mute someone. On the website there is no separate mute: only a ban stops you from posting.

## The anti-spam gag

The filter only looks at identical lines sent one after another:

| Copy of the same line | What happens |
|---|---|
| 1st to 3rd | Sent as normal |
| 4th and 5th | Not sent. You see a **WARNING** with the strikes you have left. |
| 6th | You are gagged for 20 seconds and see "Too many messages! Please wait a few seconds.." |

Sending a different message resets the count. A gag ends on its own and is not a ban.

## Vote mute

\`!votemute\` starts a vote to mute a player. Use it only for real chat abuse. Abusing the voting commands, including \`!votekick\` and \`!voteban\`, is against the [rules](/rules).

## Hiding chat yourself

If you just want some quiet, type \`!hidechat\` to hide other players' chat messages. Type it again to show them.

## On the website

- Website [chat](/chat) has a rate limit, so very fast messages are refused for a moment.
- Moderators can delete chat messages that break the rules.
- A banned account cannot post in chat, on the forum or anywhere else on the site.

## Someone is abusing chat

Use \`/calladmin\` in game to call a moderator, or [report the player](/support/report) with screenshots or video.

Related: [Is a game ban different from a website ban?](/help) · [Commands docs](https://titan.tf/docs/commands)
`,
		featured: false,
		legacy: false,
		number: 210,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "bans-mutes-and-gags",
		title: "Can I be muted or gagged?",
	},
	{
		category: "bans",
		content: `No. On Titan there is one kind of ban, and it covers both the website and our game servers at the same time.

## How it works

- A ban given on the website also blocks you from the game servers.
- A ban given by a moderator in game counts on the website too.
- When staff lift a ban, it is lifted in both places at once.

## Permanent or timed

Every ban is one of two types:

| Type | What you see |
|---|---|
| Permanent | **Permanent Ban** on your ban page |
| Timed | The date and time the ban expires |

A timed ban ends on its own when the time runs out. You do not need to do anything.

## Where to see your ban

Sign in with Steam on the [login page](/login). The refused sign-in links to your ban page, which shows the reason, the ban ID and the expiry. Only you and the staff can see the reason.

## What a ban is not

A short **gag** from the in-game anti-spam filter only stops you chatting for a few seconds. It is not a ban. See [Can I be muted or gagged?](/help).

## Think the ban is wrong?

Only false bans can be appealed. Follow the steps in [How and where can I appeal a ban?](/help).

Related: [What happens when I am banned?](/help) · [Bans docs](https://titan.tf/docs/help/bans)
`,
		featured: false,
		legacy: false,
		number: 211,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "bans-website-vs-game-bans",
		title: "Is a game ban different from a website ban?",
	},
	{
		category: "bans",
		content: `When you are banned, you are signed out of titan.tf, you cannot sign in again, and you are kicked from our game servers until the ban ends.

## On the website

- You are signed out on every device.
- **Sign in with Steam** is refused with the message **This account is banned.**
- The **Details and appeal** link opens a page titled **You Are Banned From this Website**. It shows the reason, the ban ID, and either **Permanent Ban** or the date the ban expires.
- Only you and the staff can see the reason.

## On the game servers

When you join a Titan server while banned, you are kicked. The kick message shows the reason and the expiry, and points you to titan.tf/support.

## What you keep

A ban does not by itself remove your credits, gems, items or Titan+ time. They are still on your account when the ban ends.

If you pay for Titan+ by card subscription and the ban is permanent, or is still running when your paid period ends, the subscription is set to end at the end of that period so it does not renew. If the ban ends first, the subscription is left as it is.

## When does it end?

- A **timed** ban ends on its own at the expiry time. Sign in with Steam again after that.
- A **permanent** ban stays until staff lift it. Your third [strike](/help/article/220) is a permanent ban.

## Rules while banned

Do not use another account to get around a ban. You are expected to sit out the full ban.

## Think it is a mistake?

Only false bans can be appealed. See [How and where can I appeal a ban?](/help).

Related: [Bans docs](https://titan.tf/docs/help/bans) · [Rules](/rules)
`,
		featured: false,
		legacy: false,
		number: 212,
		revised: "2026-12-23T12:00:00.000Z",
		slug: "bans-what-happens-when-banned",
		title: "What happens when I am banned?",
	},
	{
		category: "bans",
		content: `A strike is a warning from staff that counts. Your first and second strike are warnings. Your third strike is a permanent ban from titan.tf and every Titan server.

## How it works

| Strike | What happens |
|---|---|
| 1st | A warning. Staff can add a timed ban or a mute. |
| 2nd | The last warning. Staff can add a timed ban or a mute. |
| 3rd | A permanent ban on the website and every Titan server. |

- You are told at once, with the reason and the count, such as "Strike 2 of 3": in game if you are on a server, and in your notifications.
- One incident gives you one strike at most.
- Strikes do not expire.
- Cheating, raiding our Discord server and spam floods are a permanent ban at once, without strikes.

## See your strikes

Open the [Ban Board](/bans) while signed in. If you have strikes, they are at the top under **Your strikes**, with the reason and date of each one. While you are banned, they are on your ban page. Only you and the staff can see them.

## A strike is wrong

- **You can sign in:** open a [support ticket](/tickets/new) and explain what happened.
- **You are banned:** [appeal the ban](/help/article/13) and say which strike is wrong.

When staff take a strike back, it no longer counts. If you are below three again, the permanent ban that came from it is lifted.

## Staff get strikes too

Staff who abuse their rights or give a false ban get a strike. At the third they lose their staff rights and are banned for good.

## Not the same as the chat warning

The anti-spam filter in game also counts strikes when you repeat the same line. Those only lead to a short gag. See [Can I be muted or gagged?](/help/article/210).

Related: [Rules](/rules) · [Bans docs](https://titan.tf/docs/help/bans#strikes)
`,
		featured: false,
		legacy: false,
		number: 220,
		revised: "2026-12-23T12:00:00.000Z",
		slug: "bans-strikes",
		title: "What are strikes?",
	},
];
