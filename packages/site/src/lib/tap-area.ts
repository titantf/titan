/**
 * Phones: a tap target of 44px high (and at least 40px wide) around a smaller
 * button, which looks the same (an invisible layer centred on it, #1239). In
 * pixels, because the page's rem is under 16px on a phone (`h-10` is 35px
 * there). For the areas not to overlap, neighbours need 40px from centre to
 * centre: `max-md:gap-[16px]` between small icon buttons. Not inside a box
 * that cuts off what sticks out. Shared buttons without it get their area
 * from touch-area.css (packages/ui).
 */
export const TAP_AREA =
	"max-md:relative max-md:after:absolute max-md:after:top-1/2 max-md:after:left-1/2 max-md:after:h-[44px] max-md:after:w-full max-md:after:min-w-[40px] max-md:after:-translate-x-1/2 max-md:after:-translate-y-1/2";

/**
 * Touch screens: at least 24 by 24px for a small link, chip or badge in a
 * line, where 44px would lie on the lines around it. Looks the same. Not on
 * something that cuts off its own overflow (`truncate`).
 */
export const TAP_LINE =
	"pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:inset-[min(0px,calc((100%-24px)/2))]";

/**
 * Touch screens: 44px high and as wide as it looks, for a small switch or a
 * link that has room above and below it and a neighbour at its side.
 */
export const TAP_TALL =
	"pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:inset-y-[min(0px,calc((100%-44px)/2))]";

/** `TAP_LINE` that only grows down: a line right under another link. */
export const TAP_LINE_DOWN = `${TAP_LINE} pointer-coarse:after:top-0 pointer-coarse:after:bottom-[min(0px,calc(100%-24px))]`;
