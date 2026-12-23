// The text and timing of a helper's revive box (box.sp, #1438). Pure logic,
// tested by tests/test-titan-revives.sp. Needs <titan/common/utf8>.

/** Bytes of one box text; TF2 reads 256, a user message holds 255 with the icon. */
#define REVIVE_BOX_LEN 192
/** Least seconds between two texts, so the numbers can be read. */
#define REVIVE_BOX_STEP 0.45
/** TF2 takes the box down 3 s after the last message: one that did not change goes again. */
#define REVIVE_BOX_REFRESH 2.0

/** "Reviving Scout  40 / 75", with the marker's health and who else helps. */
void Box_Text(const char[] name, int others, int health, int maxHealth, char[] text, int maxlen)
{
	if (health > maxHealth)
	{
		health = maxHealth;
	}
	if (health < 0)
	{
		health = 0;
	}
	if (others > 0)
	{
		FormatEx(text, maxlen, "Reviving %s with %d other %s  %d / %d", name, others, others == 1 ? "merc" : "mercs", health, maxHealth);
	}
	else
	{
		FormatEx(text, maxlen, "Reviving %s  %d / %d", name, health, maxHealth);
	}
	// The box reads "%name%" as a key bind.
	Titan_HintSafe(text, maxlen);
}

/** The last text: the server can not take the box down, so it says how it ended. */
void Box_EndText(const char[] name, bool revived, char[] text, int maxlen)
{
	if (revived)
	{
		FormatEx(text, maxlen, "Revive over: %s is back up", name);
	}
	else
	{
		FormatEx(text, maxlen, "Stopped reviving %s", name);
	}
	Titan_HintSafe(text, maxlen);
}

/** Whether to send now, `since` seconds after the last message. */
bool Box_Due(float since, bool changed)
{
	return since >= (changed ? REVIVE_BOX_STEP : REVIVE_BOX_REFRESH);
}
