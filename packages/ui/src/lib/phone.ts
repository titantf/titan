/**
 * The one phone width of the site: below it the phone layout shows (the bar
 * at the bottom) and every dialog, menu and list opens as a drawer from the
 * bottom (#1788). It is Tailwind's `md`, in rem as Tailwind has it: 768px, and
 * more with a larger text size set in the browser. In px the two came apart
 * there: the phone bar showed and its menu button opened nothing. The styles
 * that say it in numbers are held to it by phone.test.ts.
 */
export const PHONE_WIDTH_REM = 48;
/** 0.02px of 16px a rem: under the width, and no gap a zoomed window falls in. */
export const PHONE_QUERY = `(max-width: ${PHONE_WIDTH_REM - 0.02 / 16}rem)`;
/** A phone on its side, also one too wide for the phone layout: no room for a box beside the rail. */
export const LYING_PHONE_QUERY = "(max-height: 500px) and (pointer: coarse)";
