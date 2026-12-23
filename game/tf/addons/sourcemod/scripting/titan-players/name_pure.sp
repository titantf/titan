// titan-players: the AFK name tag as pure text (#1451). TF2 keeps 31 bytes of a
// name, so "AFK | " in front of a long name cuts its end, maybe inside a UTF-8
// character. The full name is remembered when the tag goes on (name.sp); a
// tagged name that is exactly the tagged, cut form of it is that name again.
// Any other name is a real rename. Tested by tests/test-titan-players.sp.

#define AFK_PREFIX "AFK | "
/** Bytes of a name TF2 keeps (MAX_PLAYER_NAME_LENGTH 32, with the NUL). */
#define NAME_ENGINE_BYTES 31

bool Name_HasTag(const char[] name)
{
	return StrContains(name, AFK_PREFIX) == 0;
}

/** Cuts `name` the way TF2 does, then drops a character left in half. */
static void Name_Fit(char[] name)
{
	if (strlen(name) > NAME_ENGINE_BYTES)
	{
		name[NAME_ENGINE_BYTES] = '\0';
	}
	Name_DropInvalidUtf8(name);
	TrimString(name);
}

/** The name to set while AFK: "AFK | " and as much of `full` as fits. */
void Name_Tag(const char[] full, char[] tagged, int maxlen)
{
	FormatEx(tagged, maxlen, "%s%s", AFK_PREFIX, full);
	Name_Fit(tagged);
}

/**
 * Takes the AFK tag off `name`, in place. `full` is the name remembered when the
 * tag went on, or "": it comes back whole when `name` is its tagged form. Else
 * only the tag goes. False when `name` has no tag (left as it is).
 */
bool Name_Untag(char[] name, int maxlen, const char[] full)
{
	if (!Name_HasTag(name))
	{
		return false;
	}
	if (full[0] != '\0')
	{
		char expected[MAX_NAME_LENGTH], seen[MAX_NAME_LENGTH];
		Name_Tag(full, expected, sizeof(expected));
		strcopy(seen, sizeof(seen), name);
		Name_Fit(seen);
		if (StrEqual(seen, expected))
		{
			strcopy(name, maxlen, full);
			return true;
		}
	}
	ReplaceString(name, maxlen, AFK_PREFIX, "");
	return true;
}

/** The real name behind `name`, safe for JSON: untagged, whole characters, trimmed. */
void Name_Resolve(char[] name, int maxlen, const char[] full)
{
	Name_Untag(name, maxlen, full);
	ReplaceString(name, maxlen, AFK_PREFIX, "");
	Name_DropInvalidUtf8(name);
	TrimString(name);
}

/**
 * Drop every byte that is not part of a whole, valid UTF-8 character. A name
 * cut at the buffer end or with stray bytes can not go into JSON: SetString
 * then fails and `players.name` went out with no name (#825).
 */
static void Name_DropInvalidUtf8(char[] name)
{
	int read = 0;
	int write = 0;
	while (name[read] != '\0')
	{
		int len = Name_Utf8Length(name, read);
		if (len == 0)
		{
			read++;
			continue;
		}
		for (int i = 0; i < len; i++)
		{
			name[write] = name[read];
			write++;
			read++;
		}
	}
	name[write] = '\0';
}

/** Bytes of the valid UTF-8 character at `at`, or 0 when it is not one. */
static int Name_Utf8Length(const char[] text, int at)
{
	int c = text[at] & 0xFF;
	if (c < 0x80)
	{
		return 1;
	}
	int len = 0;
	int low = 0x80;
	int high = 0xBF;
	if (c >= 0xC2 && c <= 0xDF)
	{
		len = 2;
	}
	else if (c >= 0xE0 && c <= 0xEF)
	{
		len = 3;
		// No overlong forms and no UTF-16 surrogates.
		if (c == 0xE0)
		{
			low = 0xA0;
		}
		else if (c == 0xED)
		{
			high = 0x9F;
		}
	}
	else if (c >= 0xF0 && c <= 0xF4)
	{
		len = 4;
		// No overlong forms and nothing above U+10FFFF.
		if (c == 0xF0)
		{
			low = 0x90;
		}
		else if (c == 0xF4)
		{
			high = 0x8F;
		}
	}
	else
	{
		return 0;
	}
	int second = text[at + 1] & 0xFF;
	if (second < low || second > high)
	{
		return 0;
	}
	for (int i = 2; i < len; i++)
	{
		if ((text[at + i] & 0xC0) != 0x80)
		{
			return 0;
		}
	}
	return len;
}
