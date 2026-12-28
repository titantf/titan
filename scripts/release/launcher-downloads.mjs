// downloads.titan.tf for launcher-blocked.ps1: one update feed and one setup,
// with the certificate the script made. For a throwaway runner only.
//
//   node scripts/release/launcher-downloads.mjs <pfx> <its password> <latest.json> <setup.exe>
import { readFileSync } from "node:fs";
import { createServer } from "node:https";

const [pfx, passphrase, feed, setup] = process.argv.slice(2);
const files = {
	"/launcher/latest.json": [readFileSync(feed), "application/json"],
	"/setup.exe": [readFileSync(setup), "application/octet-stream"],
};

createServer({ passphrase, pfx: readFileSync(pfx) }, (request, response) => {
	const [body, type] = files[request.url] ?? [];
	console.log(
		`downloads: ${request.method} ${request.url}, ${body ? 200 : 404}`
	);
	if (!body) {
		response.writeHead(404).end();
		return;
	}
	response.writeHead(200, {
		"content-length": body.length,
		"content-type": type,
	});
	response.end(body);
}).listen(443, "127.0.0.1");
