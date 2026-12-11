// Live stream transport over XMLHttpRequest (what react-native-sse does):
// React Native has no EventSource and its fetch cannot stream a body, but
// XMLHttpRequest reports the growing `responseText` on every chunk. The
// shared connection (`@hype/contracts/live-connection`) parses, resumes and
// backs off. Platform-free (bun-tested with a fake XMLHttpRequest).
import type {
	LiveTransport,
	LiveTransportEnd,
} from "@hype/contracts/live-connection";

/**
 * `responseText` keeps the whole body, so a long connection grows without
 * end: past this many characters the connection ends and the shared
 * connection reopens it from the last event id (nothing is lost).
 */
export const LIVE_XHR_MAX_TEXT = 1_000_000;

const HEADERS_RECEIVED = 2;
const LOADING = 3;
const DONE = 4;

/** An XMLHttpRequest event handler (the event itself is not read). */
type XhrHandler = ((event: never) => unknown) | null;

/** The part of XMLHttpRequest the transport uses. */
export interface XhrLike {
	abort: () => void;
	getResponseHeader: (name: string) => string | null;
	onerror: XhrHandler;
	onreadystatechange: XhrHandler;
	open: (method: string, url: string) => void;
	readonly readyState: number;
	readonly responseText: string;
	send: () => void;
	setRequestHeader: (name: string, value: string) => void;
	readonly status: number;
	timeout: number;
	withCredentials: boolean;
}

export interface XhrTransportOptions {
	createXhr: () => XhrLike;
	/** Session and client headers, read again for every connect (sign-in, sign-out). */
	headers: () => Promise<Record<string, string>>;
	url: string;
	/** Send the browser's cookies (Expo web); native sends the cookie header instead. */
	withCredentials: boolean;
}

const isEventStream = (xhr: XhrLike) =>
	xhr.status >= 200 &&
	xhr.status < 300 &&
	(xhr.getResponseHeader("content-type") ?? "").includes("text/event-stream");

export function createXhrTransport(
	options: XhrTransportOptions
): LiveTransport {
	return {
		open(lastEventId, handlers) {
			let xhr: XhrLike | null = null;
			let done = false;
			let opened = false;
			let offset = 0;

			const detach = () => {
				done = true;
				if (xhr) {
					xhr.onreadystatechange = null;
					xhr.onerror = null;
					xhr.abort();
				}
			};
			const finish = (end: LiveTransportEnd) => {
				if (done) {
					return;
				}
				detach();
				handlers.onEnd(end);
			};
			const endOf = (request: XhrLike): LiveTransportEnd => ({
				retryAfter: request.getResponseHeader("retry-after"),
				status: request.status,
			});

			/** Hands the new part of the body on; false once the body is past the cap. */
			const takeText = (request: XhrLike): boolean => {
				const text = request.responseText;
				if (text.length > offset) {
					const piece = text.slice(offset);
					offset = text.length;
					handlers.onText(piece);
				}
				return offset <= LIVE_XHR_MAX_TEXT;
			};

			const onChange = (request: XhrLike) => {
				const state = request.readyState;
				if (state >= HEADERS_RECEIVED && !opened) {
					if (!isEventStream(request)) {
						finish(endOf(request));
						return;
					}
					opened = true;
					handlers.onOpen();
				}
				if (state >= LOADING && !takeText(request)) {
					finish({ retryAfter: null, status: request.status });
					return;
				}
				if (state === DONE) {
					finish(endOf(request));
				}
			};

			options
				.headers()
				.then((headers) => {
					if (done) {
						return;
					}
					const request = options.createXhr();
					xhr = request;
					request.open("GET", options.url);
					request.setRequestHeader("Accept", "text/event-stream");
					request.setRequestHeader("Cache-Control", "no-cache");
					if (lastEventId) {
						request.setRequestHeader("Last-Event-ID", lastEventId);
					}
					for (const [name, value] of Object.entries(headers)) {
						request.setRequestHeader(name, value);
					}
					request.withCredentials = options.withCredentials;
					// The shared connection's idle check replaces a request timeout.
					request.timeout = 0;
					// Set before send: React Native only streams progress to
					// requests that listen for it.
					request.onreadystatechange = () => onChange(request);
					request.onerror = () => finish({ retryAfter: null, status: 0 });
					request.send();
				})
				.catch(() => finish({ retryAfter: null, status: 0 }));

			return detach;
		},
	};
}
