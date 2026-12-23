/**
 * Phones: a tap target of at least 40px around a smaller button, which looks
 * the same (an invisible layer centred on it, #1239). In pixels, because the
 * page's rem is under 16px on a phone (`h-10` is 35px there). For the areas
 * not to overlap, neighbours need 40px from centre to centre:
 * `max-md:gap-[16px]` between small icon buttons. Not inside a box that cuts
 * off what sticks out.
 */
export const TAP_AREA =
	"max-md:relative max-md:after:absolute max-md:after:top-1/2 max-md:after:left-1/2 max-md:after:h-[40px] max-md:after:w-full max-md:after:min-w-[40px] max-md:after:-translate-x-1/2 max-md:after:-translate-y-1/2";
