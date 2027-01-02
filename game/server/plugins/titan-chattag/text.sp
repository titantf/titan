// titan-chattag: the colours of a chat line (titantf/titan#682), and cutting one that is too long.

/** Copies the text with "{titanblue}" and the like as "\x074BDEFF"; true when there was one. */
bool AddColours(const char[] from, char[] to, int maxlength)
{
	strcopy(to, maxlength, from);
	if (StrContains(from, "{titan", false) == -1)
	{
		return false;
	}
	char name[24], code[10];
	int replaced;
	for (int i = 0; i < sizeof(g_sColours); i++)
	{
		FormatEx(name, sizeof(name), "{%s}", g_sColours[i][0]);
		FormatEx(code, sizeof(code), "\x07%s", g_sColours[i][1]);
		replaced += ReplaceString(to, maxlength, name, code, false);
	}
	return replaced > 0;
}

/** Bytes of the colour code at the start of the text, 0 when there is none. */
int ColourSize(const char[] text)
{
	switch (text[0])
	{
		case 0x01, 0x02, 0x03, 0x04, 0x05, 0x06: return 1;
		case 0x07: return HexDigits(text[1], 6) ? 7 : 1;
		case 0x08: return HexDigits(text[1], 8) ? 9 : 1;
	}
	return 0;
}

bool HexDigits(const char[] text, int count)
{
	for (int i = 0; i < count; i++)
	{
		if (!IsCharNumeric(text[i]) && !(text[i] >= 'a' && text[i] <= 'f') && !(text[i] >= 'A' && text[i] <= 'F'))
		{
			return false;
		}
	}
	return true;
}

/** Skips the spaces and colours after the tag; keeps the last colour unless it only resets or is white. */
int LastColour(const char[] text, int at, char[] colour, int maxlength)
{
	int size;
	while ((size = ColourSize(text[at])) > 0 || text[at] == ' ')
	{
		if (size)
		{
			strcopy(colour, size + 1 < maxlength ? size + 1 : maxlength, text[at]);
		}
		at += size ? size : 1;
	}
	if (colour[0] == 0x01 || StrEqual(colour, TITAN_TAG_TEXT_COLOR, false))
	{
		colour[0] = '\0';
	}
	return at;
}

/** Removes the hex colours ("\x07FFFFFF", "\x08FFFFFFFF") the text ends with, unless it is only colours. */
void DropEndColour(char[] text)
{
	int at, end;
	while (text[at] != '\0')
	{
		int size = text[at] == 0x07 || text[at] == 0x08 ? ColourSize(text[at]) : 0;
		if (size > 1)
		{
			at += size;
			continue;
		}
		end = ++at;
	}
	if (end > 0)
	{
		text[end] = '\0';
	}
}

/** Cuts the text to `room` bytes, not inside a colour code or a UTF-8 character. */
void Cut(char[] text, int room)
{
	int at, size;
	while (text[at] != '\0')
	{
		size = ColourSize(text[at]);
		if (!size)
		{
			size = IsCharMB(text[at]);
		}
		if (!size)
		{
			size = 1;
		}
		if (at + size > room)
		{
			text[at] = '\0';
			return;
		}
		at += size;
	}
}
