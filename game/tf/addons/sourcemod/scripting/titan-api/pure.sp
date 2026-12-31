// titan-api: pure logic with no game, SQLite or HTTP state: the grammars,
// remote text sanitising, retry backoff, event ids, chain keys, the bootstrap
// type entry, batch result statuses and the counters.delta payload. Included
// by titan-api.sp before globals.sp, and by tests/test-titan-api.sp, which
// runs these functions inside SourceMod (`bun run game:test:sm`).
// Needs <sourcemod>, <ripext> and <titan/api> (TitanEventStatus) included first.

#define TYPE_LEN 64
#define KEY_LEN 128
#define BACKOFF_CAP_SECONDS 60
#define SERVER_ERROR_WAIT_CAP 5
#define MISSING_WAIT_SECONDS 20
#define MISSING_WAIT_CAP 160

/* -------------------------------- grammars --------------------------------- */

static bool IsLower(int c) { return c >= 'a' && c <= 'z'; }
static bool IsAlpha(int c) { return IsLower(c) || (c >= 'A' && c <= 'Z'); }
static bool IsDigit(int c) { return c >= '0' && c <= '9'; }

/** ^[a-z]+(\.[a-zA-Z]+){1,3}$ */
bool IsValidEventType(const char[] type)
{
	int len = strlen(type);
	if (len < 3 || len >= TYPE_LEN || !IsLower(type[0]))
	{
		return false;
	}
	int dots = 0;
	bool inHead = true;
	bool segmentEmpty = false;
	for (int i = 0; i < len; i++)
	{
		int c = type[i];
		if (c == '.')
		{
			if (segmentEmpty)
			{
				return false;
			}
			dots++;
			inHead = false;
			segmentEmpty = true;
			continue;
		}
		if (inHead ? !IsLower(c) : !IsAlpha(c))
		{
			return false;
		}
		segmentEmpty = false;
	}
	return dots >= 1 && dots <= 3 && !segmentEmpty;
}

/** ^[a-z]+(:[A-Za-z0-9_-]{1,64}){0,6}$ (the API's COUNTER_KEY_RE) */
bool IsValidCounterKey(const char[] key)
{
	int len = strlen(key);
	if (len < 1 || len >= KEY_LEN || !IsLower(key[0]))
	{
		return false;
	}
	int parts = 0;
	int segLen = 0;
	bool inHead = true;
	for (int i = 0; i < len; i++)
	{
		int c = key[i];
		if (c == ':')
		{
			if (!inHead && segLen == 0)
			{
				return false;
			}
			parts++;
			inHead = false;
			segLen = 0;
			continue;
		}
		if (inHead)
		{
			if (!IsLower(c))
			{
				return false;
			}
		}
		else
		{
			if (!(IsAlpha(c) || IsDigit(c) || c == '_' || c == '-'))
			{
				return false;
			}
			segLen++;
			if (segLen > 64)
			{
				return false;
			}
		}
	}
	return parts <= 6 && (inHead || segLen > 0);
}

/* --------------------------------- text ----------------------------------- */

/**
 * Strip {color} tags and control bytes (incl. SayText2 color codes 0x01-0x10)
 * from text that came from the website.
 */
void SanitizeRemoteText(char[] text, int maxlen)
{
	int len = strlen(text);
	if (len >= maxlen)
	{
		len = maxlen - 1;
	}
	int out = 0;
	for (int i = 0; i < len; i++)
	{
		int c = text[i] & 0xFF;
		if (c == '{')
		{
			int close = -1;
			for (int j = i + 1; j < len && j <= i + 32; j++)
			{
				if (text[j] == '}')
				{
					close = j;
					break;
				}
				if (text[j] == '{' || text[j] == ' ')
				{
					break;
				}
			}
			if (close != -1)
			{
				i = close;
				continue;
			}
		}
		if (c < 0x20 || c == 0x7F)
		{
			continue;
		}
		text[out++] = text[i];
	}
	text[out] = '\0';
}

/* --------------------------------- lists ---------------------------------- */

/** Append `item` to the comma-separated `list`. */
void ListAppend(char[] list, int maxlen, const char[] item)
{
	if (list[0] != '\0')
	{
		StrCat(list, maxlen, ",");
	}
	StrCat(list, maxlen, item);
}

/** Where `item` starts in the comma-separated `list`, -1 when it is not there. Part of a longer name does not count. */
int ListFind(const char[] list, const char[] item)
{
	int len = strlen(item);
	int from = 0;
	while (len > 0)
	{
		int at = StrContains(list[from], item);
		if (at == -1)
		{
			return -1;
		}
		at += from;
		if ((at == 0 || list[at - 1] == ',') && (list[at + len] == ',' || list[at + len] == '\0'))
		{
			return at;
		}
		from = at + 1;
	}
	return -1;
}

/** Take `item` out of the comma-separated `list`. */
void ListRemove(char[] list, const char[] item)
{
	int at = ListFind(list, item);
	if (at == -1)
	{
		return;
	}
	int next = at + strlen(item);
	if (list[next] == ',')
	{
		next++;
	}
	else if (at > 0)
	{
		at--; // the last one: the comma before it goes too
	}
	while (list[next] != '\0')
	{
		list[at++] = list[next++];
	}
	list[at] = '\0';
}

/* --------------------------------- retry ---------------------------------- */

/** Upper bound of the full-jitter backoff: min(cap, 2^attempts) seconds. */
int BackoffCeiling(int attempts)
{
	int ceiling = 1;
	for (int i = 0; i < attempts && ceiling < BACKOFF_CAP_SECONDS; i++)
	{
		ceiling *= 2;
	}
	if (ceiling > BACKOFF_CAP_SECONDS)
	{
		ceiling = BACKOFF_CAP_SECONDS;
	}
	return ceiling;
}

/** Full-jitter backoff: random(0, min(cap, 2^attempts)) seconds. */
int BackoffSeconds(int attempts)
{
	return GetRandomInt(0, BackoffCeiling(attempts));
}

/**
 * Seconds until a part (section) that was missing in a snapshot answer is asked
 * for again after `tries` tries (#3454): about 20, the time of a check for news,
 * then 40, 80 and at most 160, each a quarter more or less, so that the players
 * of one slow moment do not ask together.
 */
int MissingWait(int tries)
{
	int wait = MISSING_WAIT_SECONDS;
	for (int i = 0; i < tries && wait < MISSING_WAIT_CAP; i++)
	{
		wait *= 2;
	}
	return wait * 3 / 4 + GetRandomInt(0, wait / 2);
}

/**
 * Seconds of a failed batch's Retry-After to obey. A 5xx answer often comes
 * from a proxy in front of the API while a release takes over, and asks for a
 * minute although the API is back in a second (#635): obey at most
 * SERVER_ERROR_WAIT_CAP. When the API stays away, the chain's own backoff and
 * the breaker slow the retries down. A 429 is the API's own and counts in full.
 */
int BatchRetryAfter(int status, int retryAfter)
{
	return status >= 500 && retryAfter > SERVER_ERROR_WAIT_CAP ? SERVER_ERROR_WAIT_CAP : retryAfter;
}

/**
 * Seconds until the next bootstrap: `every`, or sooner when the community week
 * the server holds ends before that (`left` seconds from now, negative when it
 * is over). The next week starts at that moment, so points of players count
 * again `spread` seconds later instead of up to `every`.
 */
int BootstrapWait(int left, int spread, int every)
{
	return left >= 0 && left + spread < every ? left + spread : every;
}

/** Whether `value` of a held answer needs a new bootstrap: not in the one in hand (`known`), and not asked for yet. */
bool Revs_IsNews(const char[] value, const char[] known, const char[] asked)
{
	return value[0] != '\0' && !StrEqual(value, known) && !StrEqual(value, asked);
}

/**
 * Retry answers that say nothing about the chain's health: the server ran
 * out of its time budget (BATCH_TIME_BUDGET), an earlier row of the chain is
 * still retrying (BLOCKED_BY_PREVIOUS) or another request of this install is
 * being applied (BATCH_IN_PROGRESS). They wait only their retryAfter and never
 * escalate the chain's exponential backoff (which would make an immediate
 * purchase behind a counters backlog miss its deadline).
 */
bool Sync_IsBenignRetry(const char[] code)
{
	return StrEqual(code, "BATCH_TIME_BUDGET") || StrEqual(code, "BLOCKED_BY_PREVIOUS")
		|| StrEqual(code, "BATCH_IN_PROGRESS");
}

/* ------------------------------ ids and chains ------------------------------ */

/** seq of an event id '<installId>:<seq>' of the install `installId`, 0 when it is not one. */
int SeqFromEventIdOf(const char[] installId, const char[] id)
{
	int len = strlen(installId);
	if (strncmp(id, installId, len) != 0 || id[len] != ':')
	{
		return 0;
	}
	return StringToInt(id[len + 1]);
}

/**
 * Ordering chain of a row: the player's steamid, or '#<type>' for a
 * server-scoped row, so a retrying heartbeat never blocks a jackpot draw.
 * The end of an MvM mission shares the chain of its waves: the API pays the run
 * from the waves it has, so the end must never overtake a wave that is resent.
 * So does the money picked up after a wave: it is added to the saved wave (#4723).
 */
void Outbox_ChainKey(const char[] steamid, const char[] type, char[] chain, int maxlen)
{
	if (steamid[0] != '\0')
	{
		strcopy(chain, maxlen, steamid);
	}
	else if (StrEqual(type, "mvm.mission.complete") || StrEqual(type, "mvm.wave.cash"))
	{
		strcopy(chain, maxlen, "#mvm.wave");
	}
	else
	{
		Format(chain, maxlen, "#%s", type);
	}
}

/**
 * One bootstrap type table entry 'class|immediate|serverScoped|v' (trailing
 * fields optional): class, immediacy, scope and version (at least 1).
 */
void Types_ParseEntry(const char[] entry, char[] cls, int clsLen, bool &immediate, bool &serverScoped, int &v)
{
	char parts[4][32];
	int n = ExplodeString(entry, "|", parts, sizeof(parts), sizeof(parts[]));
	if (n >= 1)
	{
		strcopy(cls, clsLen, parts[0]);
	}
	if (n >= 2)
	{
		immediate = StringToInt(parts[1]) != 0;
	}
	if (n >= 3)
	{
		serverScoped = StringToInt(parts[2]) != 0;
	}
	if (n >= 4)
	{
		v = StringToInt(parts[3]);
		if (v < 1)
		{
			v = 1;
		}
	}
}

/* ------------------------------ batch results ------------------------------- */

TitanEventStatus StatusFromString(const char[] status)
{
	if (StrEqual(status, "applied"))
	{
		return TitanEvent_Applied;
	}
	if (StrEqual(status, "duplicate"))
	{
		return TitanEvent_Duplicate;
	}
	if (StrEqual(status, "rejected"))
	{
		return TitanEvent_Rejected;
	}
	if (StrEqual(status, "expired"))
	{
		return TitanEvent_Expired;
	}
	return TitanEvent_Retry;
}

/**
 * Effective outcome of a result: a `duplicate` of an event the server first
 * REJECTED or EXPIRED (a lost response) is that outcome, never a success.
 */
void EffectiveStatus(JSONObject r, char[] status, int maxlen)
{
	r.GetString("status", status, maxlen);
	if (StrEqual(status, "duplicate") && r.HasKey("original"))
	{
		char original[16];
		r.GetString("original", original, sizeof(original));
		if (StrEqual(original, "rejected") || StrEqual(original, "expired"))
		{
			strcopy(status, maxlen, original);
		}
	}
}

/* ---------------------------- counters.delta ------------------------------ */

/**
 * The counters.delta payload {"counters":[{"delta","key"}, …],"from","to"}
 * (compact, sorted keys) of at most 200 non-zero counters. Every visited key,
 * zero or not, is pushed to `included`. False when there is no non-zero
 * counter or the text does not fit `out`.
 */
bool Counters_BuildPayload(StringMap counters, int from, int to, ArrayList included, char[] out, int maxlen)
{
	JSONObject payload = new JSONObject();
	JSONArray list = new JSONArray();
	StringMapSnapshot snap = counters.Snapshot();
	char key[KEY_LEN];
	int entries = 0;
	for (int i = 0; i < snap.Length && entries < 200; i++)
	{
		snap.GetKey(i, key, sizeof(key));
		int delta;
		counters.GetValue(key, delta);
		included.PushString(key);
		if (delta == 0)
		{
			continue;
		}
		JSONObject entry = new JSONObject();
		entry.SetString("key", key);
		entry.SetInt("delta", delta);
		list.Push(entry);
		delete entry;
		entries++;
	}
	delete snap;
	payload.Set("counters", list);
	delete list;
	payload.SetInt("from", from);
	payload.SetInt("to", to);
	bool ok = entries > 0 && payload.ToString(out, maxlen, JSON_COMPACT | JSON_SORT_KEYS);
	delete payload;
	return ok;
}
