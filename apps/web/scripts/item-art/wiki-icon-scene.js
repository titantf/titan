// Shop items that are a TF2 item, shown with TF2's own backpack icon
// (titan#1428), trimmed and centred like the rest. From the TF2 Wiki,
// credited in public/art/tf2/CREDITS.md.
import { place, wikiRender } from "./merc-render.js";

/** The icon `file` filling `fit` of the frame, in the middle. */
function wikiIcon(file, fit = 0.84) {
	let icon = null;
	return {
		draw(ctx, size) {
			const h = Math.min(fit, (fit * icon.height) / icon.width);
			const pad = (1 - fit) / 2;
			place(ctx, size, icon, { h, w: fit, x: pad, y: (1 - h) / 2 }, {});
		},
		async load() {
			icon = await wikiRender(file);
		},
	};
}

export const necroSmashEveryone = wikiIcon("1/13/Backpack_Necro_Smasher.png");
export const giftapult = wikiIcon("c/cf/Backpack_Giftapult.png");
export const giftWrap = wikiIcon("6/64/Backpack_Gift_Wrap.png");
export const mvmTourTicket = wikiIcon("9/9b/Backpack_Tour_of_Duty_Ticket.png");
