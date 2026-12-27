// A chat line that is a private message, or meant to be one (titantf/titan#1967):
// "!dm Bob hi", "/r hi", but also "! dm Bob hi", ".dm Bob hi" and "!dmm Bob hi".
// The same for a line to the player's party, "!pc hi" (#2202, titan-chat/dm_party.sp).
// Every plugin that shows, stores or sends on what players type asks here first.
// titan-chat owns the commands (titan-chat/dm.sp) and stops the line before
// anybody sees it. No game calls, so tests/test-titan-chat-private.sp includes it.
#if defined _titan_common_private_line_included
 #endinput
#endif
#define _titan_common_private_line_included

enum TitanPrivateLine
{
	/** An ordinary line. */
	PrivateLine_No = 0,
	/** "!dm ..." or "!r ..." typed right. */
	PrivateLine_Command,
	/** A slip in one: nobody may see it, and nothing is sent. */
	PrivateLine_Typo
}

/** Longest word that is compared: longer ones are cut. */
#define PRIVATE_WORD_LEN 16

/** The commands (titan-chat/dm.sp registers each as sm_<word>). `r` and `reply` answer, `pc` is the party. */
static const char g_sPrivateWords[][] = { "dm", "pm", "msg", "w", "whisper", "tell", "r", "reply", "pc" };

/** Slips in them. Only after "!" or "/", and only when no plugin has a command of that name. */
static const char g_sPrivateSlips[][] =
{
	"md", "mp", "ddm", "dmm", "dms", "dn", "sdm", "fm", "ppm", "pmm", "pms", "mgs", "mssg", "msgs", "message", "messages",
	"mesage", "ww", "wisper", "whisp", "wispher", "whsiper", "telll", "rr", "re", "rep1y", "repy", "rply", "relpy", "replay", "replly",
	"ppc"
};

/** Bytes of a "!" or "/" at `text[i]`, also the wide ones of Asian keyboards. 0: none. */
static stock int PrivateLine_Sign(const char[] text, int i)
{
	if (text[i] == '!' || text[i] == '/')
	{
		return 1;
	}
	if ((text[i] & 0xFF) == 0xEF && (text[i + 1] & 0xFF) == 0xBC
		&& ((text[i + 2] & 0xFF) == 0x81 || (text[i + 2] & 0xFF) == 0x8F))
	{
		return 3;
	}
	return 0;
}

static stock bool PrivateLine_IsLetter(int c)
{
	return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_';
}

static stock bool PrivateLine_IsSpace(int c)
{
	return c > 0 && c <= ' ';
}

/** `word` is one of the commands: 1 to write, 2 to answer, 3 to the party. 0: none. */
stock int Titan_PrivateWord(const char[] word)
{
	int skip = strncmp(word, "sm_", 3, false) == 0 ? 3 : 0;
	for (int i = 0; i < sizeof(g_sPrivateWords); i++)
	{
		if (StrEqual(word[skip], g_sPrivateWords[i], false))
		{
			if (StrEqual(g_sPrivateWords[i], "pc"))
			{
				return 3;
			}
			return g_sPrivateWords[i][0] == 'r' ? 2 : 1;
		}
	}
	return 0;
}

/** The slip was meant for the party: "!pcc hi", "!pchi". */
stock bool Titan_IsPartySlip(const char[] word)
{
	int skip = strncmp(word, "sm_", 3, false) == 0 ? 3 : 0;
	return strncmp(word[skip], "pc", 2, false) == 0 || StrEqual(word[skip], "ppc", false);
}

static stock bool PrivateLine_IsSlip(const char[] word)
{
	for (int i = 0; i < sizeof(g_sPrivateSlips); i++)
	{
		if (StrEqual(word, g_sPrivateSlips[i], false))
		{
			return true;
		}
	}
	// The space was left out: "!dmBob hi". "!pcolor" is a command (titan-plus).
	if (strlen(word) > 2 && strncmp(word, "pc", 2, false) == 0)
	{
		return strncmp(word, "pcol", 4, false) != 0;
	}
	return strlen(word) > 2 && (strncmp(word, "dm", 2, false) == 0 || strncmp(word, "pm", 2, false) == 0
		|| strncmp(word, "msg", 3, false) == 0);
}

/**
 * What the typed line `text` is. `word` gets the command word without its sign
 * and `rest` the position of what follows it. A PrivateLine_Typo after "!" or
 * "/" can also be a command of another plugin ("!dmg"): the caller asks
 * IsChatTrigger() for that.
 */
stock TitanPrivateLine Titan_ParsePrivateLine(const char[] text, char word[PRIVATE_WORD_LEN], int &rest)
{
	word[0] = '\0';
	rest = 0;
	int i = 0;
	while (PrivateLine_IsSpace(text[i]) || text[i] == '"')
	{
		i++;
	}
	bool sign = false;  // a "!" or "/"
	bool clean = true;  // exactly one, right before the word
	bool other = false; // the key next to it: ".dm", ",dm", "1dm"
	int bytes = PrivateLine_Sign(text, i);
	if (bytes > 0)
	{
		sign = true;
		clean = bytes == 1;
		i += bytes;
		while (text[i] != '\0')
		{
			bytes = PrivateLine_Sign(text, i);
			if (bytes == 0 && !PrivateLine_IsSpace(text[i]) && FindCharInString(".,\\|`~1\"", text[i]) == -1)
			{
				break;
			}
			clean = false;
			i += bytes > 0 ? bytes : 1;
		}
	}
	else if (text[i] != '\0' && FindCharInString(".,\\|`~;?1", text[i]) != -1)
	{
		other = true;
		clean = false;
		i++;
	}
	if (!sign && !other)
	{
		return PrivateLine_No;
	}
	int start = i;
	int len = 0;
	while (PrivateLine_IsLetter(text[i]))
	{
		if (len < sizeof(word) - 1)
		{
			word[len++] = text[i];
		}
		i++;
	}
	word[len] = '\0';
	if (len == 0)
	{
		return PrivateLine_No;
	}
	rest = i;
	bool ends = text[i] == '\0' || PrivateLine_IsSpace(text[i]);
	int kind = Titan_PrivateWord(word);
	if (sign)
	{
		if (kind > 0)
		{
			return clean && ends ? PrivateLine_Command : PrivateLine_Typo;
		}
		return PrivateLine_IsSlip(word) ? PrivateLine_Typo : PrivateLine_No;
	}
	// Without "!" or "/" only a whole line like ".dm Bob hi" counts, and "1pm" is a time.
	if (kind == 0 || !ends || text[i] == '\0' || (text[start - 1] == '1' && (StrEqual(word, "pm", false) || StrEqual(word, "w", false) || StrEqual(word, "pc", false))))
	{
		return PrivateLine_No;
	}
	return PrivateLine_Typo;
}

/** `text` may be private: do not show it, store it or send it on. */
stock bool Titan_IsPrivateLine(const char[] text)
{
	char word[PRIVATE_WORD_LEN];
	int rest;
	return Titan_ParsePrivateLine(text, word, rest) != PrivateLine_No;
}
