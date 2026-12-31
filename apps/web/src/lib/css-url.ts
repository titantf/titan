/**
 * A CSS `url()` for a picture address (https or a site path). What the address
 * already has escaped (`%20`, `%23`) stays as it is: escaped twice, the picture
 * is not found.
 */
export const cssUrl = (src: string) =>
	`url("${encodeURI(src).replaceAll("%25", "%")}")`;
