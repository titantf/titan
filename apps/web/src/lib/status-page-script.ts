import { API_DOWN_ANSWER_S } from "./api-recheck";

/**
 * The inline scripts of the proxy's API-down page (lib/status-html.ts), as
 * plain ES5 strings (the page has no bundle). They do in the page what the
 * React screen does with lib/api-down-copy.ts and use-reload-when-api-back.ts;
 * status-page-script.test.ts runs them and checks they agree.
 */

/**
 * In <head>: the site's theme setting (next-themes, `localStorage.theme`:
 * light, dark or system; the site's default is dark) before the first paint.
 */
export const THEME_SCRIPT = `(function(){var t=null;try{t=localStorage.getItem("theme")}catch(e){}var light=t==="light"||(t==="system"&&window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches);if(light){document.documentElement.classList.add("light")}})();`;

/**
 * At the end of <body>:
 *   - the visitor's own time after the SGT time (`#back[data-until]`), left
 *     out when their clock reads the same as SGT (as `localTimePart`);
 *   - "Back soon." once that time has passed while the page is open;
 *   - "Checking again in N s." counting down; at 0 it asks `/readyz` and
 *     reloads once that answers 200 (the API is back), else starts again. A
 *     hidden tab does not ask; it does at once when it is shown again. An ask
 *     without an answer counts as failed after a while (`API_DOWN_ANSWER_S`).
 */
export const statusPageScript = (everySeconds: number): string =>
	`(function(){var d=document;var back=d.getElementById("back");var iso=back&&back.getAttribute("data-until");var at=null;if(iso){at=new Date(iso);var clock=function(z){return new Intl.DateTimeFormat("en-GB",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:z}).format(at)};if(!isNaN(at.getTime())&&clock(undefined)!==clock("Asia/Singapore")){var local=d.getElementById("local");if(local){local.textContent=" ("+new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit"}).format(at)+" your time)"}}}var line=d.getElementById("recheck");var every=${Math.max(1, Math.round(everySeconds))};var left=every;var busy=false;var waited=0;var asks=0;var show=function(){if(line){line.textContent="Checking again in "+left+" s."}};var again=function(n){if(!busy||n!==asks){return}busy=false;left=every;show()};var ask=function(){busy=true;waited=0;asks+=1;var n=asks;if(line){line.textContent="Checking now."}fetch("/readyz",{cache:"no-store"}).then(function(r){if(r.ok){location.reload();return}again(n)},function(){again(n)})};d.addEventListener("visibilitychange",function(){if(!busy&&!d.hidden){ask()}});setInterval(function(){if(back&&at&&!isNaN(at.getTime())&&Date.now()>=at.getTime()){at=null;back.textContent="Back soon."}if(busy){waited+=1;if(waited>=${API_DOWN_ANSWER_S}){again(asks)}return}if(d.hidden){return}left-=1;if(left>0){show();return}ask()},1000)})();`;
