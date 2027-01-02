/** The analytics script, Plausible on our own server (lib/csp.ts allows it). */
export const COUNTER_SRC = "https://data.amajor.ai/js/script.outbound-links.js";
export const COUNTER_DOMAIN = "titan.tf";

/**
 * Loads the analytics script for a signed-out visitor (#7045). Scrapers that
 * run a full browser open one page, without a source, and never touch it: they
 * were nearly all of the "visitors". So a visit that no other site sent is
 * counted from the first real input on, every other visit at once.
 *
 * `isTrusted` leaves out input that a script on the page made up. A scroll
 * event is no input: the browser sends one when it restores a place.
 */
export const VISIT_COUNTER_SCRIPT = [
	"(function(){",
	'var d=document,k=["pointermove","pointerdown","touchstart","wheel","keydown"],done=false,from="";',
	"function load(){if(done)return;done=true;",
	"k.forEach(function(e){removeEventListener(e,input,true)});",
	'var s=d.createElement("script");s.async=true;',
	`s.setAttribute("data-domain","${COUNTER_DOMAIN}");s.src="${COUNTER_SRC}";`,
	"d.head.appendChild(s)}",
	"function input(e){if(e.isTrusted)load()}",
	"try{from=new URL(d.referrer).host}catch(e){}",
	"if(from&&from!==location.host)load();",
	"else k.forEach(function(e){addEventListener(e,input,{capture:true,passive:true})})",
	"})()",
].join("");
