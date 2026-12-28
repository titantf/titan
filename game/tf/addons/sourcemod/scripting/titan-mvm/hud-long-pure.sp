// titan-mvm: the pure part of hud-long.sp (#3504), no game state. Included before hud-long.sp by titan-mvm.sp and by
// tests/test-titan-mvm-hud-long.sp. Needs <titan/common/fit>.

/** TF2 refuses a message with more bytes than this. */
#define HUD_LONG_MESSAGE 255

/**
 * Leaves the last lines out until the text fits `limit` bytes. A first line that is too long by itself is cut at a
 * whole character. Returns how many lines are left out.
 */
stock int HudLong_Cut(char[] text, int maxlen, int limit)
{
	if (strlen(text) <= limit)
	{
		return 0;
	}
	int end, lines;
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (text[i] == '\n' && i <= limit)
		{
			end = i; // the line break itself is not needed at the end
		}
	}
	if (end == 0)
	{
		Titan_FitText(text, maxlen, limit, "mvm hud line");
		return 0;
	}
	for (int i = end + 1; text[i] != '\0'; i++)
	{
		if (text[i] != '\n' && text[i - 1] == '\n')
		{
			lines++;
		}
	}
	text[end] = '\0';
	return lines;
}
