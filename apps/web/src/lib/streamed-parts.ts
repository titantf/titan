/**
 * React holds a streamed part of a page back until 0.3 s after the part before
 * it was shown, and up to 2.3 s after the page was asked for. A phone runs the
 * page's scripts in that time, so the content, already there, came up to a
 * second later (#1459). React keeps the time of the last part in `$RT`; while
 * that has no value, it shows a part with the next frame.
 *
 * Runs in the head, before React's own scripts. streamed-parts.test.tsx checks
 * it against the React in use.
 */
export const STREAMED_PARTS_SCRIPT =
	'Object.defineProperty(window,"$RT",{configurable:true,get:function(){},set:function(){}})';
