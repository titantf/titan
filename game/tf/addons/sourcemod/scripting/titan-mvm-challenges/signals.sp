// Signals and the challenge state machine. A signal is a string: an entity
// output key `class:name#hammer.Output`, `kill:<robot>` / `kill:<robot>#<n>`,
// `spawn:<robot>`, `giant_spawn`, `death:<inflictor name>` / `death:#<hammer>`,
// `red_death`, `wave_start`, `wave_complete`, `wave_failed`, `tank_destroyed`,
// `finish` (once per map: mission complete or the config's "finish" signals)
// and `sword`. Config patterns are case-insensitive globs (`*`).

enum struct KillInfo
{
	char name[64];
	char icon[64];
	char weapon[64];
	int item;
	int ordinal;
	bool melee;
	bool crit;
	bool headshot;
	bool giant;
}

bool Sig_IsSpecial(const char[] sig)
{
	return StrContains(sig, "kill:", false) == 0 || StrContains(sig, "spawn:", false) == 0
		|| StrContains(sig, "death:", false) == 0;
}

/** Case-insensitive glob: `*` matches any run of characters. */
bool Sig_Glob(const char[] p, const char[] s)
{
	int pi, si, star = -1, mark;
	int pl = strlen(p), sl = strlen(s);
	while (si < sl)
	{
		if (pi < pl && p[pi] != '*' && CharToLower(p[pi]) == CharToLower(s[si]))
		{
			pi++;
			si++;
		}
		else if (pi < pl && p[pi] == '*')
		{
			star = pi++;
			mark = si;
		}
		else if (star != -1)
		{
			pi = star + 1;
			si = ++mark;
		}
		else
		{
			return false;
		}
	}
	while (pi < pl && p[pi] == '*')
	{
		pi++;
	}
	return pi == pl;
}

/** Index of the first '|' entry of `list` matching `sig`, or -1. */
int Sig_ListIndex(const char[] list, const char[] sig)
{
	if (list[0] == '\0')
	{
		return -1;
	}
	if (FindCharInString(list, '|') == -1)
	{
		return Sig_Glob(list, sig) ? 0 : -1;
	}
	char parts[MVMC_MAX_NEED][MVMC_SIG];
	int n = ExplodeString(list, "|", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < n; i++)
	{
		if (parts[i][0] != '\0' && Sig_Glob(parts[i], sig))
		{
			return i;
		}
	}
	return -1;
}

int Sig_ListCount(const char[] list)
{
	if (list[0] == '\0')
	{
		return 0;
	}
	int n = 1;
	for (int i = 0; list[i] != '\0'; i++)
	{
		if (list[i] == '|')
		{
			n++;
		}
	}
	return n > MVMC_MAX_NEED ? MVMC_MAX_NEED : n;
}

void Sig_Arm(Challenge c)
{
	c.armed = true;
	c.failed = false;
	c.dirty = false;
	c.armedAt = GetGameTime();
	c.progress = 0;
	c.fails = 0;
	c.needSeen = 0;
	c.watching = false;
	c.seen.Clear();
}

/** A new try after a lost wave: `retry` challenges start again, as at map load. */
void Sig_Retry()
{
	Challenge c;
	for (int i = 0; i < g_Challenges.Length; i++)
	{
		g_Challenges.GetArray(i, c);
		if (c.retry && !c.done)
		{
			Sig_Arm(c);
			c.armed = c.start[0] == '\0';
			g_Challenges.SetArray(i, c);
		}
	}
}

/** Deliver one signal to every open challenge. */
void Sig_Fire(const char[] sig, int activator = 0)
{
	if (!g_bLoaded)
	{
		return;
	}
	Challenge c;
	for (int i = 0; i < g_Challenges.Length; i++)
	{
		g_Challenges.GetArray(i, c);
		if (c.done)
		{
			continue;
		}
		if (c.start[0] != '\0' && !(c.once && c.armed) && Sig_Glob(c.start, sig))
		{
			Sig_Arm(c);
		}
		if (c.armed && !c.failed)
		{
			Sig_Step(c, sig, activator);
		}
		g_Challenges.SetArray(i, c);
		if (c.done)
		{
			Report_Complete(c);
		}
	}
	if (Sig_ListIndex(g_sFinish, sig) != -1)
	{
		Sig_Finish();
	}
}

/** The map's end: delivered once, whichever of its signals comes first. */
void Sig_Finish()
{
	if (!g_bFinished)
	{
		g_bFinished = true;
		Area_Check(); // the map changes soon: a dead player no longer holds up the team
		Sig_Fire("finish");
	}
}

void Sig_Step(Challenge c, const char[] sig, int activator)
{
	if (c.skip[0] != '\0' && Sig_Glob(c.skip, sig))
	{
		c.failed = true;
		return;
	}
	if (Sig_ListIndex(c.fail, sig) != -1 && ++c.fails > c.lives)
	{
		c.failed = true;
		return;
	}
	int need = Sig_ListIndex(c.need, sig);
	if (need != -1)
	{
		c.needSeen |= (1 << need);
	}
	if (c.streak > 0)
	{
		Sig_Streak(c, sig);
		return;
	}
	if (c.goal[0] == '\0' || Sig_ListIndex(c.goal, sig) == -1 || (c.wave > 0 && g_iWave < c.wave))
	{
		return;
	}
	if (c.everyone || c.activators > 0)
	{
		c.watching = true;
		if (!Mvmc_IsRedHuman(activator))
		{
			return;
		}
		char key[16];
		IntToString(GetClientUserId(activator), key, sizeof(key));
		c.seen.SetValue(key, true);
		c.progress = c.seen.Size;
	}
	else
	{
		c.progress++;
	}
	Sig_Check(c);
}

/** A wave that does not follow a won one, such as after a wave vote: no waves "in a row" any more. */
void Sig_BreakStreaks()
{
	Challenge c;
	for (int i = 0; i < g_Challenges.Length; i++)
	{
		g_Challenges.GetArray(i, c);
		if (c.streak > 0 && !c.done)
		{
			c.progress = 0;
			g_Challenges.SetArray(i, c);
		}
	}
}

void Sig_Streak(Challenge c, const char[] sig)
{
	if (StrEqual(sig, "red_death"))
	{
		c.dirty = true;
	}
	else if (StrEqual(sig, "wave_start"))
	{
		c.dirty = false;
	}
	else if (StrEqual(sig, "wave_failed"))
	{
		c.progress = 0;
	}
	else if (StrEqual(sig, "wave_complete"))
	{
		c.progress = c.dirty ? 0 : c.progress + 1;
		c.dirty = false;
		if (c.progress >= c.streak)
		{
			c.done = true;
		}
	}
}

/** Robot death: kill-filter challenges count it; then the generic kill signals. */
void Sig_Kill(KillInfo k)
{
	if (!g_bLoaded)
	{
		return;
	}
	Challenge c;
	for (int i = 0; i < g_Challenges.Length; i++)
	{
		g_Challenges.GetArray(i, c);
		if (c.done || !c.armed || c.failed || !Config_IsKill(c) || !Sig_KillMatches(c, k))
		{
			continue;
		}
		if (c.distinct)
		{
			char lower[64];
			strcopy(lower, sizeof(lower), k.name);
			Sig_Lower(lower);
			c.seen.SetValue(lower, true);
			c.progress = c.seen.Size;
		}
		else
		{
			c.progress++;
		}
		Sig_Check(c);
		g_Challenges.SetArray(i, c);
		if (c.done)
		{
			Report_Complete(c);
		}
	}
	char sig[MVMC_SIG];
	FormatEx(sig, sizeof(sig), "kill:%s", k.name);
	Sig_Fire(sig);
	FormatEx(sig, sizeof(sig), "kill:%s#%d", k.name, k.ordinal);
	Sig_Fire(sig);
}

bool Sig_KillMatches(Challenge c, KillInfo k)
{
	if ((c.robot[0] != '\0' && Sig_ListIndex(c.robot, k.name) == -1)
		|| (c.icon[0] != '\0' && !Sig_Glob(c.icon, k.icon))
		|| (c.giant && !k.giant) || (c.melee && !k.melee) || (c.crit && !k.crit)
		|| (c.headshot && !k.headshot) || (c.ordinal > 0 && c.ordinal != k.ordinal)
		|| (c.weapon[0] != '\0' && StrContains(k.weapon, c.weapon, false) == -1))
	{
		return false;
	}
	if (c.items[0] == '\0')
	{
		return true;
	}
	char items[8][8];
	int n = ExplodeString(c.items, " ", items, sizeof(items), sizeof(items[]));
	for (int i = 0; i < n; i++)
	{
		if (items[i][0] != '\0' && StringToInt(items[i]) == k.item)
		{
			return true;
		}
	}
	return false;
}

/** Goal reached: count, required hooks, time limit and "every active RED player". */
void Sig_Check(Challenge c)
{
	if (c.fromstart && g_bSkipped)
	{
		c.failed = true;
		return;
	}
	if (c.within > 0.0 && GetGameTime() - c.armedAt > c.within)
	{
		c.failed = true;
		return;
	}
	int needAll = (1 << Sig_ListCount(c.need)) - 1;
	if ((c.needSeen & needAll) != needAll)
	{
		return;
	}
	if (c.everyone)
	{
		char key[16];
		bool any;
		for (int client = 1; client <= MaxClients; client++)
		{
			if (!Mvmc_IsActive(client) || (g_bFinished && !IsPlayerAlive(client)))
			{
				continue;
			}
			any = true;
			IntToString(GetClientUserId(client), key, sizeof(key));
			if (!c.seen.ContainsKey(key))
			{
				return;
			}
		}
		c.done = any;
		return;
	}
	if (c.activators > 0)
	{
		Sig_CheckActivators(c);
		return;
	}
	c.done = c.progress >= c.count;
}

/** `activators`: who did it and is still on RED. A smaller team is done when each of its active players did (#6495). */
static void Sig_CheckActivators(Challenge c)
{
	char key[16];
	int here, active, missing;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mvmc_IsRedHuman(client))
		{
			continue;
		}
		IntToString(GetClientUserId(client), key, sizeof(key));
		bool did = c.seen.ContainsKey(key);
		here += did ? 1 : 0;
		if (Mvmc_IsActive(client))
		{
			active++;
			missing += did ? 0 : 1;
		}
	}
	c.progress = here;
	c.done = here >= c.activators || (active > 0 && missing == 0);
}

void Sig_Lower(char[] s)
{
	for (int i = 0; s[i] != '\0'; i++)
	{
		s[i] = CharToLower(s[i]);
	}
}
