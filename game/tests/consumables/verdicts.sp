// consumables-test.sp and slender-items-test.sp: what the plugin said about each use, and whether the website heard the same.

/** "<p> <code>": the contract progress the plugin sent; null while there was none. */
static StringMap s_law;

void Result(bool good, const char[] format, any ...)
{
	char text[640];
	VFormat(text, sizeof(text), format, 3);
	if (!good)
	{
		g_iBad++;
	}
	LogMessage("CTEST %s %.1f: %s", good ? "ok" : "FAILED", GetEngineTime() - g_flBase, text);
}

/** titan-consumables' own log line about a use (the test's copy calls this). */
public void CTest_OnLog(int client, const char[] fn, const char[] what)
{
	int number = NumberOf(client);
	if (number == 0 || strncmp(what, "inventory use", 13) == 0 || strncmp(what, "room freed", 10) == 0)
	{
		return;
	}
	char key[64];
	FormatEx(key, sizeof(key), "%d %s", number, fn);
	if (StrEqual(what, "progress")) // the test's copy of Cons_LawProgress
	{
		if (s_law == null)
		{
			s_law = new StringMap();
		}
		Add(s_law, key, 1);
		return;
	}
	if (strncmp(what, "use path=", 9) == 0 && !StrEqual(what, "use path=menu"))
	{
		Add(g_spent, key, 1);
	}
	else if (StrContains(what, "reason=server:rejected") != -1)
	{
		Add(g_spent, key, -1);
	}
	else if (strncmp(what, "undelivered", 11) == 0)
	{
		Add(g_back, key, 1);
	}
	for (int i = g_uses.Length - 1; i >= 0; i--)
	{
		Use use;
		g_uses.GetArray(i, use);
		if (use.person == number && StrEqual(use.fn, fn))
		{
			Format(use.lines, sizeof(use.lines), "%s[%s]", use.lines, what);
			g_uses.SetArray(i, use);
			return;
		}
	}
}

stock void Counted(int number, const char[] code, int wanted)
{
	char key[64];
	int count = 0;
	FormatEx(key, sizeof(key), "%d %s", number, code);
	if (s_law != null)
	{
		s_law.GetValue(key, count);
	}
	Result(count == wanted, "Person %d: %s counted %d times, %d wanted", number, code, count, wanted);
}

void Add(StringMap map, const char[] key, int by)
{
	int count = 0;
	map.GetValue(key, count);
	map.SetValue(key, count + by);
}

void Judge(const Use use)
{
	bool spent = StrContains(use.lines, "[use path=") != -1, back = StrContains(use.lines, "[undelivered") != -1;
	bool fizzled = StrContains(use.lines, "[use failed=1]") != -1, refused = StrContains(use.lines, "[refuse ") != -1;
	bool good, works;
	char wanted[64];
	if (StrEqual(use.expect, "use"))
	{
		works = true;
		good = spent && !back && !fizzled && !refused;
	}
	else if (StrEqual(use.expect, "back"))
	{
		good = spent && back;
	}
	else if (StrEqual(use.expect, "failed"))
	{
		good = spent && fizzled && !back;
	}
	else if (StrEqual(use.expect, "ask"))
	{
		good = !spent && StrContains(use.lines, "[ask fail_chance]") != -1;
	}
	else if (StrEqual(use.expect, "armed"))
	{
		works = true;
		good = strncmp(use.lines, "[armed", 6) == 0;
	}
	else if (strncmp(use.expect, "refused:", 8) == 0)
	{
		FormatEx(wanted, sizeof(wanted), "server:rejected:%s]", use.expect[8]);
		good = spent && !back && StrContains(use.lines, wanted) != -1;
	}
	else
	{
		strcopy(wanted, sizeof(wanted), "reason=");
		if (strncmp(use.expect, "no:", 3) == 0)
		{
			StrCat(wanted, sizeof(wanted), use.expect[3]);
		}
		good = !spent && !back && StrContains(use.lines, wanted) != -1;
	}
	if (good && use.on > 0.0 && use.saw != works)
	{
		Result(false, "Person %d uses %s: %s after %.1f s: %s%s", use.person, use.fn, works ? "nothing of the effect" : "there is an effect", use.on, use.probe, use.state);
		return;
	}
	if (good && use.stayed)
	{
		Result(false, "Person %d uses %s: still there after %.1f s: %s", use.person, use.fn, use.off, use.probe);
		return;
	}
	if (good)
	{
		Result(true, "Person %d uses %s: %s", use.person, use.fn, use.expect);
		return;
	}
	Result(false, "Person %d uses %s: %s, but the plugin says %s", use.person, use.fn, use.expect, use.lines);
}

/** What the plugin said it spent and gave back is what reached the website, no more and no less. */
void Count()
{
	StringMap spent = new StringMap(), back = new StringMap();
	File file = OpenFile("consumables-api/events", "r");
	char line[96];
	while (file != null && file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (strncmp(line, "consume ", 8) == 0)
		{
			Add(spent, line[8], 1);
		}
		else if (strncmp(line, "undelivered ", 12) == 0)
		{
			Add(back, line[12], 1);
		}
	}
	delete file;
	int bad = Differ(g_spent, spent, "spent", false) + Differ(spent, g_spent, "spent", true)
		+ Differ(g_back, back, "given back", false) + Differ(back, g_back, "given back", true);
	Result(bad == 0 && spent.Size > 0, "the website heard of the same uses (%d) and refunds (%d) as the plugin logged", spent.Size, back.Size);
	delete spent;
	delete back;
	LogMessage("CTEST done: %d wrong", g_iBad);
}

int Differ(StringMap here, StringMap there, const char[] what, bool website)
{
	int bad = 0;
	StringMapSnapshot keys = here.Snapshot();
	char key[64];
	for (int i = 0; i < keys.Length; i++)
	{
		int one = 0, other = 0;
		keys.GetKey(i, key, sizeof(key));
		here.GetValue(key, one);
		there.GetValue(key, other);
		if (website ? other == 0 && one != 0 && !there.ContainsKey(key) : one != other)
		{
			bad++;
			LogMessage("CTEST differs, %s, Person %s: %d by the %s, %d by the other", what, key, one, website ? "website" : "plugin", other);
		}
	}
	delete keys;
	return bad;
}
