// Low performance mode's "Auto" before any of the site's own code. That code
// is there after 8 to 11 seconds on a slow phone, and the page drew 20 to 50
// pictures a second until then, against 45 to 60 with the mode on from the
// start (#5179). So a small script in the page's head looks at the device, and
// lite-watch.ts writes down what it found.
import { ASK_RENDERER } from "./renderer-name";
import { EARLY_LITE, SOFTWARE } from "./slow-device";

/**
 * The same rules as `isWeakDevice` (early-lite.test.ts compares them). What
 * draws 3D is asked once per page: `rendererName` takes the answer from here.
 */
export const EARLY_LITE_SCRIPT = `(function(){try{
var n=navigator,c=n.hardwareConcurrency,m=n.deviceMemory,d=document.documentElement;
if(n.webdriver)return;
function weak(){if(!d.hasAttribute("data-lite-choice")&&!d.hasAttribute("data-lite")){d.setAttribute("data-lite","");d.setAttribute("${EARLY_LITE}","")}}
if((n.connection&&n.connection.saveData===true)||(c<=4&&m<=4)||c<=2||m<=2){weak();return}
if(typeof Worker==="undefined"||typeof OffscreenCanvas==="undefined")return;
var a=URL.createObjectURL(new Blob([${JSON.stringify(ASK_RENDERER)}],{type:"text/javascript"})),w=new Worker(a);
globalThis.__titanRenderer=new Promise(function(done){
function end(name){w.terminate();URL.revokeObjectURL(a);if(name!==null&&${SOFTWARE}.test(name))weak();done(name)}
w.onmessage=function(e){end(e.data)};
w.onerror=function(){end(null)};
});
}catch(e){}})()`;
