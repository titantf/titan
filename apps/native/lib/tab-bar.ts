/** The tab bar's own height, without the space for the phone's buttons. */
const BAR = 49;
/** One line of the tab name, at normal text size. */
const LABEL_LINE = 14;

/**
 * Height of the tab bar with large system text. The bar has a fixed height,
 * so at 200% the tab names would run into the phone's own buttons.
 */
export const tabBarHeight = (bottomInset: number, fontScale: number) =>
	BAR + bottomInset + Math.ceil(LABEL_LINE * Math.max(0, fontScale - 1));
