import type { Env, MiddlewareHandler } from "hono";

const CSP_HEADER = "content-security-policy";

/**
 * `secureHeaders` writes its headers after the handler ran and replaces the
 * handler's own. The API's policy is `default-src 'none'`, right for JSON but
 * it leaves an HTML page with no styles and no pictures.
 *
 * This wraps a `secureHeaders` middleware and puts one page's own policy back:
 * only on `page.path`, and only when the handler sent exactly `page.csp`. Any
 * other response, also on that path, keeps the API's policy, and every other
 * header `secureHeaders` sets stays as it is.
 */
export function keepPageCsp<E extends Env>(
	headers: MiddlewareHandler<E>,
	page: { csp: string; path: string }
): MiddlewareHandler<E> {
	return async (c, next) => {
		let own = false;
		await headers(c, async () => {
			await next();
			own =
				c.req.path === page.path && c.res.headers.get(CSP_HEADER) === page.csp;
		});
		if (own) {
			c.res.headers.set(CSP_HEADER, page.csp);
		}
	};
}
