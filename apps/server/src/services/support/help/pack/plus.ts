// Help center pack: Titan Plus. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const plusArticles: HelpPackArticle[] = [
	{
		category: "plus",
		content: `Open [Billing](/billing) and press **Manage or cancel**. It opens Polar's customer portal, where you can cancel your card subscription.

## Cancelling

1. Go to [Billing](/billing).
2. Press **Manage or cancel**.
3. Cancel the subscription in Polar's portal.

After you cancel, you keep Titan+ until the end of the period you already paid for. It does not renew after that.

If you do not see **Manage or cancel**, no card subscription is running on your account. The button then reads **Card receipts** if you have paid by card before, or **Get Titan+** if you have not.

## Titan+ that does not renew

Only Titan+ paid by card is a subscription. These end by themselves, so there is nothing to cancel:

- Titan+ paid with TF2 keys
- a Titan+ Access Pass from the [Gifts](/gifts) shop
- the 7-day free trial
- months from a promo code

## Checking your time and payments

The [Billing](/billing) page lists your Titan+ bills, Bank bills and card payments.

## Other things that can end Titan+

- If a subscription is revoked instead of cancelled, the remaining paid time is removed straight away.
- If your account is banned, the subscription is set to end at the end of the current period.

Want your money back instead? See [Can I refund Titan+?](/help/article/20).

Related: [Terms](/terms), [What is Titan+?](/help/article/19). Need help? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 146,
		revised: "2026-12-23T05:00:00.000Z",
		slug: "plus-manage-cancel-subscription",
		title: "How do I manage or cancel my Titan+ subscription?",
	},
	{
		category: "plus",
		content: `Refunds of card payments are made through our payment partner, Polar. To ask for one, contact us at support@titan.tf or, if you are signed in, open a ticket at [/tickets/new](/tickets/new). Your rights under consumer law are not affected.

## What a refund changes

| Refund | What happens to your Titan+ |
| --- | --- |
| Full refund of a card payment | The Titan+ time from that order is removed |
| Partial refund | It is recorded, and nothing is taken back |

## If you only want to stop paying

You do not need a refund to stop a card subscription. Cancel it with **Manage or cancel** on the [Billing](/billing) page. You keep Titan+ until the end of the period you already paid for.

## Titan+ paid with TF2 keys

If Steam reverses a key trade that was used for Titan+, the Titan+ time from that trade is removed, and neither your Titan account nor that Steam account can pay with keys again.

## Other ways you got Titan+

Titan+ from the free trial, a gift pass or a promo code was not a card payment, so there is no card payment to refund.

Related: [Terms](/terms), [Billing](/billing), [What is Titan+?](/help/article/19).
`,
		featured: false,
		legacy: true,
		number: 20,
		revised: "2026-12-23T05:00:00.000Z",
		slug: "plus-refunds",
		title: "Can I refund Titan+?",
	},
	{
		category: "plus",
		content: `Open **Your perks** on the [Titan+](/plus?tab=perks) page (the same settings are in the **Site** part of your [Loadout](/loadout?tab=site#plus)), change what you want and press **Save profile** or **Save in-game look** on that card. The profile ones are also under **Titan+ profile** in [Settings](/settings/general). You need an active Titan+ membership.

## Profile

| Setting | Rules |
| --- | --- |
| **Profile URL** | Your own address at /p/your-name. Letters and numbers only, up to 32 characters, and not already taken |
| **Profile banner** | An https image link, up to 512 characters. Leave it empty for none |
| **Name colour** | A 6-digit hex colour, such as FF69B4. The # is optional |

## In game

These show when you play on a Titan server.

| Setting | Rules |
| --- | --- |
| **Custom title** | Your chat tag, up to 32 characters |
| **Custom title colour** | A 6-digit hex colour |
| **Trail colour** | A 6-digit hex colour |
| **Target HUD colour** | A 6-digit hex colour. Add 2 more digits for its opacity, such as FF69B480 for half see-through. The site has an **Opacity** slider for it |
| **Trail** | **Disabled**, **Solid**, **Thick Outline** or **Thin Outline** |

Leave a colour empty to use the default. Clear **Custom title** to remove your tag.

## Changing it in game

Several settings also have chat commands, such as \`!tag\`, \`!tcolor\`, \`!hudcolor\`, \`!ctrail\` and \`!ctc\`. See [How do I set a custom tag?](/help/article/24) and the [command list](https://titan.tf/docs/commands).

## Good to know

- If your Titan+ ends, saving is no longer possible until you have Titan+ again.
- Everything you set is public, so the rules apply.

Related: [What is Titan+?](/help/article/19), [Titan+ docs](https://titan.tf/docs/economy/titan-plus). Need help? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 147,
		revised: "2026-12-21T12:00:00.000Z",
		slug: "plus-settings",
		title: "How do I change my Titan+ settings?",
	},
	{
		category: "plus",
		content: `With Titan+ you can set your own chat tag with \`!tag\` and its colour with \`!tcolor\` when you play on a Titan server, or set both on the site.

## In game

| Command | What it does |
| --- | --- |
| \`!tag <text>\` or \`!t <text>\` | Sets your tag to the text |
| \`!tag\` | Asks you for the new tag. Type it in chat within 30 seconds, or type \`cancel\` to keep your current tag |
| \`!tcolor <hex>\` | Sets the tag colour |

The colour is a 6-digit hex code without the \`#\`, for example \`!tcolor FF69B4\` for pink. If the code is not valid, you get "The hex value you have provided is invalid." Any colour picker that shows hex codes works, including the one in your browser or image editor.

If you do not have Titan+, these commands reply "You must be a Titan Plus subscriber to access this command."

## On the site

1. Open **Your perks** on the [Titan+](/plus?tab=perks) page.
2. In the **In-game** card, fill in **Custom title** (up to 32 characters) and **Custom title colour**.
3. Press **Save in-game look**.

To remove your tag, clear **Custom title** and save.

## Tips

- Your tag is public, so the server rules apply to it.
- The same page also sets your trail, trail colour and target HUD colour.

Related: [Commands](https://titan.tf/docs/commands), [Titan+ docs](https://titan.tf/docs/economy/titan-plus). Need help? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: true,
		number: 24,
		revised: "2026-12-21T12:00:00.000Z",
		slug: "plus-tag-customization",
		title: "How do I set a custom tag and tag colour with Titan+?",
	},
	{
		category: "plus",
		content: `Titan+ is Titan's membership. It gives you extra gems, custom tags and colours in game, and profile extras on the site, and it helps keep the servers running.

## Perks

### In game

- Exclusive pink tag and a **Titan+** status on the HUD
- Reserved slots: the last free slots of every server are kept for Titan+ members and staff, so you can join when it is full for everyone else
- +1 gem on every gem drop
- Custom tag with \`!tag\` and \`!tcolor\`
- Target HUD colour with \`!hudcolor\`
- Trails+ with \`!ctrail\` and \`!ctc\`
- Player skins (\`!skins\`), lost trails (\`!lt\`) and respawn effects (\`!re\`)
- 95 Titan+ pets with \`!pets\`. Another 40 pets are free for everyone. The **Pets** tab on the [Titan+](/plus) page lists both
- Fake item messages with \`/fakeitem\`

### On the site

- 100 emote slots instead of 5
- Name colour, custom profile banner and custom profile URL
- A Titan+ badge

## How to get it

The [Titan+](/plus) page shows every option.

| Way | What you get |
| --- | --- |
| **Keys**: TF2 keys sent by Steam trade offer, on [Pay by trade](/bank?tab=trade&want=plus) in the Bank | 1 key = 1 month, 3 keys = 3 months, 10 keys = 12 months |
| **Free trial** for members of the [Titan Steam group](https://steamcommunity.com/groups/titantf) | 7 days, once per account. Your Steam profile must be public. |
| **Gift pass** from the [Gifts](/gifts) shop, paid in gems | 1 month when used from the inventory |
| **Card** subscription through our payment partner, Polar | Monthly, renews until you cancel |

Key payments are credited by staff. Put your SteamID64 and name in the trade offer message so they can find your account. If the Titan+ page shows no **Subscribe** tab, card payments are switched off at the moment and you can use one of the other ways.

New time is added on top of the Titan+ you already have. A Titan+ month is 31 days.

Once you have Titan+, use **Personalize** on the [Titan+](/plus) page to set your look.

Related: [Titan+ docs](https://titan.tf/docs/economy/titan-plus), [Can I refund Titan+?](/help/article/20). Questions? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: true,
		legacy: true,
		number: 19,
		revised: "2026-12-22T18:13:00.000Z",
		slug: "plus-what-is-titan-plus",
		title: "What is Titan+?",
	},
];
