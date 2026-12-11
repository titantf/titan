// A "New" badge that this browser has already opened must not flash while the
// page loads. The server cannot read localStorage, so its HTML may still
// carry the badge. This script runs in <head>, before the first paint: it
// reads the saved list and hides those badges (elements marked
// `data-new-badge="<id>"`) with one style rule. React takes them out of the
// page when it starts. Only ids that are plain slugs are used, so nothing
// from storage can end a selector.

import { BADGE_ID_RE, SEEN_BADGES_KEY } from "./store";

/** Id of the style element the script adds. */
export const SEEN_BADGES_STYLE_ID = "seen-new-badges";

/** The inline script. Plain ES5 on purpose: it is not compiled. */
export const SEEN_BADGES_SCRIPT = [
	"(function(){try{",
	`var a=JSON.parse(localStorage.getItem(${JSON.stringify(SEEN_BADGES_KEY)})||"[]"),c=[];`,
	"if(!Array.isArray(a))return;",
	`for(var i=0;i<a.length;i++)if(typeof a[i]=="string"&&${BADGE_ID_RE}.test(a[i]))`,
	`c.push('[data-new-badge="'+a[i]+'"]');`,
	"if(!c.length)return;",
	`var s=document.createElement("style");s.id=${JSON.stringify(SEEN_BADGES_STYLE_ID)};`,
	`s.textContent=c.join(",")+"{display:none!important}";`,
	"document.head.appendChild(s)",
	"}catch(e){}})()",
].join("");
