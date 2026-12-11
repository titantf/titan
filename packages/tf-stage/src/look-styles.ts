// The painted looks past TF2's own shading: each one a recipe for one
// shared shader step laid over a lit (Lambert) twin of every material. The
// step reads how much light reached a pixel against the scene's full light
// (look-level.ts), cuts it into flat tones, tints the shadow, adds a rim of
// light, and can lay hatching, halftone dots, a few-colour dither, a two-ink
// print (or a cast in gold) or wobbly low-res polygons on top. Ink lines come from the outline
// pass. TF2's paint and tints stay, unless the look prints in two inks.

/** A look drawn by the style shader, and what it does. */
export interface LookStyle {
	/** Flat tones the light is cut into (1 is lit or shadow). */
	bands: number;
	/** Darkens the silhouette's inner edge, as a comic inker would. */
	contour: number;
	/** Pop-art dots in the shadow: their size in pixels at 720p, 0 for none. */
	dots: number;
	/** Diagonal hatching in the shadow: line spacing at 720p, 0 for none. */
	hatch: number;
	/** Ink lines round each merc and item; null for none. */
	ink: { color: readonly [number, number, number]; thickness: number } | null;
	/** Colour levels a channel keeps, 0 for all (a retro dither below). */
	levels: number;
	/** Colour of the lit tone (multiplies the surface). */
	light: readonly [number, number, number];
	/** The share of the scene's full light that counts as fully lit. */
	lit: number;
	rim: {
		color: readonly [number, number, number];
		strength: number;
		width: number;
	};
	saturation: number;
	/** Colour of the deepest shadow tone (multiplies the surface). */
	shadow: readonly [number, number, number];
	/** How soft a tone's edge is, 0 hard to 0.5 smooth. */
	soft: number;
	/** Prints in two inks: dark to light by brightness, `amount` of the way
	 * from the surface's own colour, with `peak` on the brightest quarter (a
	 * metal's shine); null keeps the colours. */
	tint: {
		amount: number;
		dark: readonly [number, number, number];
		light: readonly [number, number, number];
		peak?: readonly [number, number, number];
	} | null;
	/** Snaps corners to a coarse screen grid (lines at 720p), 0 for none. */
	wobble: number;
}

const NO_EFFECTS = {
	contour: 0,
	dots: 0,
	hatch: 0,
	levels: 0,
	tint: null,
	wobble: 0,
};

export const STYLES = {
	/** Soft two-tone anime shading with warm, coloured shadows and a bright
	 * rim, like the big open-world anime RPGs. */
	anime: {
		...NO_EFFECTS,
		bands: 1,
		ink: { color: [0.22, 0.12, 0.1], thickness: 0.0028 },
		light: [1.06, 1.03, 1.0],
		lit: 0.42,
		rim: { color: [1.0, 0.95, 0.88], strength: 0.55, width: 0.22 },
		saturation: 1.18,
		shadow: [0.66, 0.56, 0.74],
		soft: 0.12,
	},
	/** A drafting sheet: pale lines and flat washes on blueprint blue. */
	blueprint: {
		...NO_EFFECTS,
		bands: 2,
		ink: { color: [0.86, 0.94, 1.0], thickness: 0.0034 },
		light: [1.15, 1.15, 1.15],
		lit: 0.46,
		rim: { color: [0.8, 0.92, 1.0], strength: 0.3, width: 0.16 },
		saturation: 1,
		shadow: [0.5, 0.5, 0.5],
		soft: 0.02,
		tint: { amount: 1, dark: [0.03, 0.13, 0.36], light: [0.34, 0.62, 0.95] },
	},
	/** Thick black ink, hard shade and hatched shadows, like a comic-book
	 * looter shooter. */
	comic: {
		...NO_EFFECTS,
		bands: 2,
		contour: 0.85,
		hatch: 11,
		ink: { color: [0.02, 0.02, 0.02], thickness: 0.0085 },
		light: [1.04, 1.0, 0.94],
		lit: 0.48,
		rim: { color: [1.0, 0.92, 0.75], strength: 0.18, width: 0.2 },
		saturation: 1.25,
		shadow: [0.42, 0.4, 0.5],
		soft: 0.02,
	},
	/** Solid Australium: the whole merc cast in gold, as a Saxxy is. */
	gold: {
		...NO_EFFECTS,
		bands: 3,
		ink: null,
		light: [1.35, 1.35, 1.35],
		lit: 0.46,
		rim: { color: [1.0, 1.0, 1.0], strength: 0.6, width: 0.3 },
		saturation: 1,
		shadow: [0.42, 0.42, 0.42],
		soft: 0.35,
		tint: {
			amount: 1,
			dark: [0.2, 0.08, 0.0],
			light: [1.0, 0.8, 0.26],
			peak: [1.0, 0.97, 0.72],
		},
	},
	/** Black and white with one hard shadow, like a crime comic. */
	noir: {
		...NO_EFFECTS,
		bands: 1,
		contour: 0.6,
		ink: { color: [0.0, 0.0, 0.0], thickness: 0.006 },
		light: [1.5, 1.5, 1.5],
		lit: 0.5,
		rim: { color: [1.0, 1.0, 1.0], strength: 0.5, width: 0.14 },
		saturation: 0,
		shadow: [0.07, 0.07, 0.08],
		soft: 0.01,
	},
	/** Loud flat colour with halftone dots in the shadow, like a printed
	 * comic page. */
	pop: {
		...NO_EFFECTS,
		bands: 2,
		contour: 0.4,
		dots: 10,
		ink: { color: [0.05, 0.03, 0.1], thickness: 0.006 },
		light: [1.1, 1.08, 1.02],
		lit: 0.44,
		rim: { color: [1.0, 1.0, 1.0], strength: 0.25, width: 0.18 },
		saturation: 1.55,
		shadow: [0.7, 0.62, 0.86],
		soft: 0.02,
	},
	/** A two-ink screen print, red on cream, with a halftone shadow: a
	 * recruiting poster. */
	poster: {
		...NO_EFFECTS,
		bands: 2,
		contour: 0.5,
		dots: 9,
		ink: { color: [0.2, 0.03, 0.03], thickness: 0.005 },
		light: [1.4, 1.4, 1.4],
		lit: 0.46,
		rim: { color: [1.0, 1.0, 1.0], strength: 0, width: 0.2 },
		saturation: 1,
		shadow: [0.45, 0.45, 0.45],
		soft: 0.02,
		tint: { amount: 1, dark: [0.5, 0.07, 0.05], light: [0.97, 0.91, 0.78] },
	},
	/** A 32-bit console: corners that wobble on a coarse grid, few colours
	 * with a dither, no ink. */
	retro: {
		...NO_EFFECTS,
		bands: 4,
		ink: null,
		levels: 12,
		light: [1.05, 1.03, 1.0],
		lit: 0.54,
		rim: { color: [1.0, 1.0, 1.0], strength: 0, width: 0.2 },
		saturation: 1.1,
		shadow: [0.35, 0.33, 0.4],
		soft: 0.25,
		wobble: 150,
	},
	/** Pencil on paper: graphite lines, hatched shade, a little colour. */
	sketch: {
		...NO_EFFECTS,
		bands: 2,
		contour: 0.35,
		hatch: 8,
		ink: { color: [0.14, 0.13, 0.15], thickness: 0.0044 },
		light: [1.7, 1.7, 1.7],
		lit: 0.46,
		rim: { color: [1.0, 1.0, 1.0], strength: 0, width: 0.2 },
		saturation: 0.6,
		shadow: [0.75, 0.75, 0.78],
		soft: 0.04,
		tint: { amount: 0.88, dark: [0.2, 0.19, 0.21], light: [0.98, 0.96, 0.9] },
	},
} as const satisfies Record<string, LookStyle>;

export type StyleId = keyof typeof STYLES;

/** The style step's uniforms, laid on before the shader is compiled. */
export const STYLE_UNIFORMS = `uniform float styleBands;
uniform float styleContour;
uniform float styleDots;
uniform float styleFull;
uniform float styleHatch;
uniform float styleLevels;
uniform float styleLit;
uniform float styleSaturation;
uniform float styleScale;
uniform float styleSoft;
uniform float styleRimStrength;
uniform float styleRimWidth;
uniform float styleRoom;
uniform float styleTint;
uniform vec3 styleLight;
uniform vec3 styleRimColor;
uniform vec3 styleShadow;
uniform vec3 styleTintDark;
uniform vec3 styleTintLight;
uniform vec3 styleTintPeak;
`;

/** In place of three's opaque step: the light cut into tones, then the
 * style's effects, then the opaque step itself. */
export const STYLE_FRAGMENT = `vec3 styleBase = max( diffuseColor.rgb, vec3( 0.02 ) );
	vec3 styleGot = outgoingLight / styleBase;
	float styleLum = dot( styleGot, vec3( 0.299, 0.587, 0.114 ) );
	float styleX = clamp( styleLum / ( styleLit * styleFull ), 0.0, 0.999 ) * styleBands;
	float styleTone = ( floor( styleX ) + smoothstep( 1.0 - styleSoft * 2.0, 1.0, fract( styleX ) ) ) / styleBands;
	vec3 styled = styleBase * mix( styleShadow, styleLight, styleTone );
	vec3 styleEye = normalize( vViewPosition );
	float styleFacing = max( dot( normalize( normal ), styleEye ), 0.0 );
	float styleEdge = 1.0 - styleFacing;
	styled += styleRimColor * smoothstep( 1.0 - styleRimWidth, 1.0 - styleRimWidth * 0.4, styleEdge ) * styleRimStrength * ( 0.35 + 0.65 * styleTone );
	styled *= 1.0 - styleContour * smoothstep( 0.72, 0.9, styleEdge );
	vec2 stylePx = gl_FragCoord.xy / styleScale;
	if ( styleHatch > 0.0 ) {
		float styleLine = step( 0.55, fract( ( stylePx.x + stylePx.y ) / styleHatch ) );
		float styleCross = step( 0.55, fract( ( stylePx.x - stylePx.y ) / styleHatch ) );
		float styleDark = 1.0 - styleTone;
		styled *= 1.0 - 0.55 * styleLine * step( 0.3, styleDark ) - 0.45 * styleCross * step( 0.8, styleDark );
	}
	if ( styleDots > 0.0 ) {
		vec2 styleCell = fract( mat2( 0.7071, -0.7071, 0.7071, 0.7071 ) * stylePx / styleDots ) - 0.5;
		float styleRadius = sqrt( 1.0 - styleTone ) * 0.62;
		float styleDot = 1.0 - smoothstep( styleRadius - 0.06, styleRadius + 0.06, length( styleCell ) );
		styled = mix( styled, styled * 0.35, styleDot );
	}
	float styleGrey = dot( styled, vec3( 0.299, 0.587, 0.114 ) );
	styled = mix( vec3( styleGrey ), styled, styleSaturation );
	if ( styleTint > 0.0 ) {
		float styleInk = clamp( dot( styled, vec3( 0.299, 0.587, 0.114 ) ), 0.0, 1.0 );
		vec3 stylePrint = mix( styleTintDark, styleTintLight, styleInk );
		stylePrint = mix( stylePrint, styleTintPeak, smoothstep( 0.75, 1.0, styleInk ) );
		styled = mix( styled, stylePrint, styleTint );
	}
	styled *= styleRoom;
	if ( styleLevels > 0.0 ) {
		vec2 styleBayer = mod( floor( stylePx * 0.5 ), 2.0 );
		float styleDither = mod( styleBayer.x * 2.0 + styleBayer.y * 3.0, 4.0 ) / 4.0 - 0.375;
		styled = floor( styled * styleLevels + 0.5 + styleDither ) / styleLevels;
	}
	outgoingLight = styled;
	#include <opaque_fragment>`;

/** After three projects a corner: snaps it to a coarse grid of the screen,
 * so polygons jitter as a 32-bit console drew them. */
export const STYLE_VERTEX = `#include <project_vertex>
	if ( styleWobble > 0.0 ) {
		vec2 styleGrid = vec2( styleWobble * styleAspect, styleWobble ) * 0.5;
		gl_Position.xy = floor( gl_Position.xy / gl_Position.w * styleGrid + 0.5 ) / styleGrid * gl_Position.w;
	}`;

export const STYLE_VERTEX_UNIFORMS = `uniform float styleWobble;
uniform float styleAspect;
`;
