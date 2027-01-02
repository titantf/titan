// The columns of a campaign's steps. Its head uses them too, so the bar over all
// steps and the bar of each step begin and end at the same place (#5267).

/** One step: its mark, then its card. */
export const STEP_ROW = "flex gap-3";
/** The column of the marks, with the line from one to the next. */
export const STEP_MARK = "flex w-7 shrink-0 flex-col items-center";
/** The inner edge of the card, where its bar begins and ends. */
export const STEP_INNER = "px-3";
