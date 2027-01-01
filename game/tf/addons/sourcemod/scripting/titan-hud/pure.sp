// titan-hud: pure text logic with no game state: ranks,
// the AFK line, the level bar, the spectator block and the right panel's
// lines (its pages are in pages.sp). Included by titan-hud.sp before globals.sp, and by
// tests/test-titan-hud.sp, which runs these functions inside SourceMod
// (`bun run game:test:sm`). Needs <sourcemod> first.

#define PANEL_MAX_TEXT   1024    // one owner line: titan-challenges sends all its challenges as one
#define PANEL_MAX_OWNER  32
#define ORDER_SPECTATORS 150     // legacy order: after contracts/faucets/reanimators, before challenges

enum struct PanelLine
{
	int order;
	char owner[PANEL_MAX_OWNER];
	char text[PANEL_MAX_TEXT];
}

/** Legacy Client_TargetHud_FormatAFK text for `idle` seconds. */
void Hud_FormatIdle(int idle, char[] out, int maxlen)
{
	if (idle > 3660)
	{
		// Whole numbers: "%.0f" rounded 1 h 45 min up to "2 hour 45 mins".
		int hours = idle / 3600;
		int mins = (idle % 3600) / 60;
		Format(out, maxlen, "AFK for %d hour%s %d min%s", hours, hours >= 2 ? "s" : "", mins, mins >= 2 ? "s" : "");
	}
	else if (idle > 60)
	{
		Format(out, maxlen, "AFK for %d min%s", idle / 60, idle >= 120 ? "s" : "");
	}
	else
	{
		Format(out, maxlen, "AFK for %d secs", idle);
	}
}

/** "<current> " then ten cells, filled up to `part` percent. */
void Level_FormatBar(const char[] currentText, float part, char[] bar, int maxlen)
{
	Format(bar, maxlen, "%s ", currentText);
	for (int i = 0; i < 100; i += 10)
	{
		StrCat(bar, maxlen, float(i) <= part ? "▬" : "  ");
	}
}

/**
 * The spectator block of the panel: `count` spectators with their `names`
 * (one per line), of the client (alive) or of its spectate target. Setting
 * `spectators` mode 2 shows the count only.
 */
void Panel_FormatSpectators(int count, const char[] names, bool alive, int mode, char[] out, int maxlen)
{
	out[0] = '\0';
	if (count == 0)
	{
		return;
	}
	if (alive)
	{
		if (mode == 2)
		{
			Format(out, maxlen, "%d %s \n", count, count > 1 ? "Spectators" : "Spectator");
		}
		else
		{
			Format(out, maxlen, "%d %s\n%s \n", count, count > 1 ? "Spectators" : "Spectator", names);
		}
	}
	else if (mode == 2)
	{
		Format(out, maxlen, "%d Spectating \n", count);
	}
	else
	{
		Format(out, maxlen, "%d Spectating\n%s \n", count, names);
	}
}

/**
 * Cut the panel text to the KeyHintText limit (`limit` bytes with the end
 * mark) after its last whole block (or line), so a full panel drops whole
 * blocks instead of ending in half a block or half a UTF-8 character (#889,
 * #748).
 */
void Panel_Clip(char[] text, int limit)
{
	if (strlen(text) < limit)
	{
		return;
	}
	int cut = limit - 1;
	while (cut > 0 && (text[cut] & 0xC0) == 0x80)
	{
		cut--;
	}
	text[cut] = '\0';
	// Every block (a contract, a challenge) ends in a blank " \n" line: keep
	// whole blocks, so a block that does not fit is left out instead of cut in
	// half (#748). Text without blocks keeps its whole lines.
	for (int i = cut - 3; i >= 0; i--)
	{
		if (text[i] == '\n' && text[i + 1] == ' ' && text[i + 2] == '\n')
		{
			text[i + 3] = '\0';
			return;
		}
	}
	int newline = FindCharInString(text, '\n', true);
	if (newline > 0)
	{
		text[newline + 1] = '\0';
	}
}

int Panel_Find(ArrayList lines, const char[] owner, int order)
{
	PanelLine line;
	for (int i = 0; i < lines.Length; i++)
	{
		lines.GetArray(i, line, sizeof(line));
		if (line.order == order && StrEqual(line.owner, owner))
		{
			return i;
		}
	}
	return -1;
}

int Panel_Compare(int index1, int index2, Handle array, Handle hndl)
{
	ArrayList lines = view_as<ArrayList>(array);
	PanelLine a, b;
	lines.GetArray(index1, a, sizeof(a));
	lines.GetArray(index2, b, sizeof(b));
	if (a.order != b.order)
	{
		return a.order < b.order ? -1 : 1;
	}
	return strcmp(a.owner, b.owner);
}

// --- The worn title above the head (#945, overhead.sp) ---

#define TITLE_MIN_CONTRAST 4.5   // WCAG AA against black: the text's outline and dark maps

static bool Hud_IsHexChar(int c)
{
	return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

/**
 * The first colour of a title's `color` ("RRGGBB", an optional '#', anything
 * after the first six digits ignored: a gradient's first run) as r, g, b.
 * False when it does not start with six hex digits.
 */
bool Hud_ParseRgb(const char[] hex, int rgb[3])
{
	int start = hex[0] == '#' ? 1 : 0;
	char six[7];
	for (int i = 0; i < 6; i++)
	{
		if (!Hud_IsHexChar(hex[start + i]))
		{
			return false;
		}
		six[i] = hex[start + i];
	}
	six[6] = '\0';
	int value = StringToInt(six, 16);
	rgb[0] = (value >> 16) & 0xFF;
	rgb[1] = (value >> 8) & 0xFF;
	rgb[2] = value & 0xFF;
	return true;
}

static float Hud_Linear(int channel)
{
	float v = channel / 255.0;
	return v <= 0.03928 ? v / 12.92 : Pow((v + 0.055) / 1.055, 2.4);
}

/** WCAG contrast ratio of r, g, b against black (1 to 21). */
float Hud_ContrastOnBlack(const int rgb[3])
{
	float lum = 0.2126 * Hud_Linear(rgb[0]) + 0.7152 * Hud_Linear(rgb[1]) + 0.0722 * Hud_Linear(rgb[2]);
	return (lum + 0.05) / 0.05;
}

static void Hud_RgbToHsl(const int rgb[3], float &h, float &s, float &l)
{
	float r = rgb[0] / 255.0, g = rgb[1] / 255.0, b = rgb[2] / 255.0;
	float hi = r > g ? (r > b ? r : b) : (g > b ? g : b);
	float lo = r < g ? (r < b ? r : b) : (g < b ? g : b);
	l = (hi + lo) / 2.0;
	if (hi == lo)
	{
		h = 0.0;
		s = 0.0;
		return;
	}
	float d = hi - lo;
	s = l > 0.5 ? d / (2.0 - hi - lo) : d / (hi + lo);
	if (hi == r)
	{
		h = (g - b) / d + (g < b ? 6.0 : 0.0);
	}
	else if (hi == g)
	{
		h = (b - r) / d + 2.0;
	}
	else
	{
		h = (r - g) / d + 4.0;
	}
	h /= 6.0;
}

static float Hud_HueToRgb(float p, float q, float t)
{
	if (t < 0.0)
	{
		t += 1.0;
	}
	if (t > 1.0)
	{
		t -= 1.0;
	}
	if (t < 1.0 / 6.0)
	{
		return p + (q - p) * 6.0 * t;
	}
	if (t < 0.5)
	{
		return q;
	}
	if (t < 2.0 / 3.0)
	{
		return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
	}
	return p;
}

static void Hud_HslToRgb(float h, float s, float l, int rgb[3])
{
	if (s == 0.0)
	{
		rgb[0] = rgb[1] = rgb[2] = RoundToNearest(l * 255.0);
		return;
	}
	float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
	float p = 2.0 * l - q;
	rgb[0] = RoundToNearest(Hud_HueToRgb(p, q, h + 1.0 / 3.0) * 255.0);
	rgb[1] = RoundToNearest(Hud_HueToRgb(p, q, h) * 255.0);
	rgb[2] = RoundToNearest(Hud_HueToRgb(p, q, h - 1.0 / 3.0) * 255.0);
}

/**
 * A title colour that reads over the head: kept when it already has 4.5:1
 * against black, else made lighter in small steps (same hue and saturation)
 * until it does. White always passes, so it ends.
 */
void Hud_ReadableOnBlack(int rgb[3])
{
	if (Hud_ContrastOnBlack(rgb) >= TITLE_MIN_CONTRAST)
	{
		return;
	}
	float h, s, l;
	Hud_RgbToHsl(rgb, h, s, l);
	int out[3];
	for (int step = 1; step <= 50; step++)
	{
		float lighter = l + step * 0.02;
		Hud_HslToRgb(h, s, lighter > 1.0 ? 1.0 : lighter, out);
		if (Hud_ContrastOnBlack(out) >= TITLE_MIN_CONTRAST || lighter >= 1.0)
		{
			break;
		}
	}
	rgb[0] = out[0];
	rgb[1] = out[1];
	rgb[2] = out[2];
}

/** The overhead title colour from a title's `color`: its first run made readable, white without one. */
void Hud_TitleColor(const char[] hex, int rgb[3])
{
	if (!Hud_ParseRgb(hex, rgb))
	{
		rgb[0] = rgb[1] = rgb[2] = 255;
		return;
	}
	Hud_ReadableOnBlack(rgb);
}
