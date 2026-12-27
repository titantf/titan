// A proxy that loses the connection in the middle of the update's download
// (#854): everything passes, only downloads.titan.tf stops after half a
// megabyte, once: the launcher's next try gets through. The feed (latest.json) is far smaller, the installer far bigger.
// launcher-shots.yml starts it before the launcher and points HTTPS_PROXY at it.
import { createServer } from "node:http";
import { connect } from "node:net";

const PORT = 8899;
const CUT_HOST = "downloads.titan.tf";
const CUT_AFTER = 512 * 1024;

let cut = false;

const server = createServer((_request, response) => {
	response.writeHead(501).end();
});

server.on("connect", (request, client, head) => {
	const [host, port] = request.url.split(":");
	const upstream = connect(Number(port), host, () => {
		client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
		upstream.write(head);
		client.pipe(upstream);
		upstream.pipe(client);
	});
	const close = () => {
		client.destroy();
		upstream.destroy();
	};
	let received = 0;
	upstream.on("data", (chunk) => {
		received += chunk.length;
		if (!cut && host === CUT_HOST && received > CUT_AFTER) {
			cut = true;
			console.log(`cut ${host} after ${received} bytes`);
			close();
		}
	});
	client.on("error", close).on("close", close);
	upstream.on("error", close).on("close", close);
});

server.listen(PORT, "127.0.0.1", () => console.log(`listening on ${PORT}`));
