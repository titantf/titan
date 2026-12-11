// titan-server: small helpers (ISO dates from the API, sv_tags editing).

/** Days since 1970-01-01 of a civil date (Howard Hinnant's algorithm). */
static int Util_DaysFromCivil(int y, int m, int d)
{
	y -= m <= 2 ? 1 : 0;
	int era = (y >= 0 ? y : y - 399) / 400;
	int yoe = y - era * 400;
	int doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
	int doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
	return era * 146097 + doe - 719468;
}

/** Unix seconds of an ISO-8601 UTC timestamp ("2026-10-23T05:00:00.000Z"); 0 when invalid. */
int Util_ParseIsoTime(const char[] iso)
{
	if (strlen(iso) < 19 || iso[4] != '-' || iso[7] != '-' || iso[13] != ':')
	{
		return 0;
	}
	char part[8];
	strcopy(part, 5, iso);
	int year = StringToInt(part);
	strcopy(part, 3, iso[5]);
	int month = StringToInt(part);
	strcopy(part, 3, iso[8]);
	int day = StringToInt(part);
	strcopy(part, 3, iso[11]);
	int hour = StringToInt(part);
	strcopy(part, 3, iso[14]);
	int minute = StringToInt(part);
	strcopy(part, 3, iso[17]);
	int second = StringToInt(part);
	if (year < 1970 || month < 1 || month > 12 || day < 1 || day > 31)
	{
		return 0;
	}
	return Util_DaysFromCivil(year, month, day) * 86400 + hour * 3600 + minute * 60 + second;
}

/** Legacy AddServerTag2: append a tag to sv_tags when missing. */
void Util_AddServerTag(const char[] tag)
{
	ConVar tags = FindConVar("sv_tags");
	if (tags == null)
	{
		return;
	}
	char value[256];
	tags.GetString(value, sizeof(value));
	if (Util_HasTag(value, tag))
	{
		return;
	}
	if (value[0] != '\0')
	{
		StrCat(value, sizeof(value), ",");
	}
	StrCat(value, sizeof(value), tag);
	tags.SetString(value);
}

/** Legacy RemoveServerTag2: drop a tag from sv_tags. */
void Util_RemoveServerTag(const char[] tag)
{
	ConVar tags = FindConVar("sv_tags");
	if (tags == null)
	{
		return;
	}
	char value[256], parts[32][32], rebuilt[256];
	tags.GetString(value, sizeof(value));
	int count = ExplodeString(value, ",", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		TrimString(parts[i]);
		if (parts[i][0] == '\0' || StrEqual(parts[i], tag, false))
		{
			continue;
		}
		if (rebuilt[0] != '\0')
		{
			StrCat(rebuilt, sizeof(rebuilt), ",");
		}
		StrCat(rebuilt, sizeof(rebuilt), parts[i]);
	}
	tags.SetString(rebuilt);
}

static bool Util_HasTag(const char[] tags, const char[] tag)
{
	char parts[32][32];
	int count = ExplodeString(tags, ",", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		TrimString(parts[i]);
		if (StrEqual(parts[i], tag, false))
		{
			return true;
		}
	}
	return false;
}
