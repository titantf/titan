// titan-seasonal: the timed event effects (#381, #391, #392, #338). The
// bootstrap server section `eventEffects` lists what the events of titan.tf
// switch on here, running now or up to 7 days ahead, and the weekend's item
// boxes. A look every second starts and ends each entry at its own time:
//   supply, itemBoxes  titan-supply asks TitanSeasonal_EffectPercent
//   allCrits           allcrits.sp, Orange maps only
//   bossFight          boss.sp (Boss_EventTick), Orange maps only
//   armageddon         the API gives each player the Nuke; here only the chat line
// Everyone gets one chat line when an effect starts, or some seconds into a map
// while it runs, and one when it ends. One log line per map holds the list.
// Natives: TitanSeasonal_EffectPercent, TitanSeasonal_EffectAt (`!events`).

#include <titan/common/time>

/** EVENT_EFFECTS_MAX of the game contract (presentation-gamemodes/event-effects.ts). */
#define EFFECTS_MAX 10
/** Seconds into a map before the chat lines and the log line: the players are in by then. */
#define EFFECTS_TELL_AFTER 40.0

enum struct SeasonalEffect
{
	char kind[16];
	char title[96];
	int percent;
	int startsAt;
	int endsAt;
	bool told; // its start was in chat on this map
}

static SeasonalEffect s_Effects[EFFECTS_MAX]; // soonest first
static int s_iEffects;
static bool s_bEffectsOrange;
static bool s_bEffectsLogged;
static float s_flEffectsTellAt; // engine time

void Effects_Init()
{
	s_flEffectsTellAt = GetEngineTime() + EFFECTS_TELL_AFTER;
	CreateTimer(1.0, Timer_Effects, _, TIMER_REPEAT);
}

void Effects_OnMapStart()
{
	s_bEffectsOrange = Seasonal_MapContains("cp_orange_");
	s_bEffectsLogged = false;
	s_flEffectsTellAt = GetEngineTime() + EFFECTS_TELL_AFTER;
	for (int i = 0; i < s_iEffects; i++)
	{
		s_Effects[i].told = false;
	}
}

/** Nothing for Orange maps until the next map is known. */
void Effects_OnMapEnd()
{
	s_bEffectsOrange = false;
	AllCrits_Set(false);
}

static int Effects_Now()
{
	return g_bApi ? TitanAPI_Now() : GetTime();
}

/** One entry of the section; false when it is not whole or of a kind this plugin does not know. */
static bool Effects_ReadOne(int index, SeasonalEffect effect)
{
	char path[64], what[192];
	int percent, startsAt, endsAt;
	FormatEx(path, sizeof(path), "eventEffects.list.%d.kind", index);
	if (!TitanAPI_GetServerString(path, effect.kind, sizeof(SeasonalEffect::kind)))
	{
		return false;
	}
	FormatEx(path, sizeof(path), "eventEffects.list.%d.percent", index);
	if (!TitanAPI_GetServerInt(path, percent) || !Effect_What(effect.kind, percent, what, sizeof(what)))
	{
		return false;
	}
	FormatEx(path, sizeof(path), "eventEffects.list.%d.startsAt", index);
	if (!TitanAPI_GetServerInt(path, startsAt))
	{
		return false;
	}
	FormatEx(path, sizeof(path), "eventEffects.list.%d.endsAt", index);
	if (!TitanAPI_GetServerInt(path, endsAt))
	{
		return false;
	}
	effect.percent = percent;
	effect.startsAt = startsAt;
	effect.endsAt = endsAt;
	FormatEx(path, sizeof(path), "eventEffects.list.%d.title", index);
	TitanAPI_GetServerString(path, effect.title, sizeof(SeasonalEffect::title));
	TitanAPI_SanitizeRemoteText(effect.title, sizeof(SeasonalEffect::title));
	return true;
}

/** The section into `list`, soonest first. Returns how many. */
static int Effects_Read(SeasonalEffect list[EFFECTS_MAX])
{
	int length;
	if (!TitanAPI_GetServerInt("eventEffects.list.length", length))
	{
		return 0;
	}
	int count = 0;
	for (int i = 0; i < length && count < EFFECTS_MAX; i++)
	{
		SeasonalEffect effect;
		if (!Effects_ReadOne(i, effect))
		{
			continue;
		}
		int at = count++;
		while (at > 0 && list[at - 1].startsAt > effect.startsAt)
		{
			list[at] = list[at - 1];
			at--;
		}
		list[at] = effect;
	}
	return count;
}

/** The place of the same entry in `list`, or -1: one kind starts once at a time. */
static int Effects_Find(SeasonalEffect list[EFFECTS_MAX], int count, SeasonalEffect effect)
{
	for (int i = 0; i < count; i++)
	{
		if (list[i].startsAt == effect.startsAt && StrEqual(list[i].kind, effect.kind) && StrEqual(list[i].title, effect.title))
		{
			return i;
		}
	}
	return -1;
}

/** Reads the section again (bootstrap). Without titan-api the last list stays and ends on time. */
void Effects_Refresh()
{
	if (!g_bApi)
	{
		return;
	}
	SeasonalEffect fresh[EFFECTS_MAX];
	int count = Effects_Read(fresh);
	bool changed = count != s_iEffects;
	for (int i = 0; i < count; i++)
	{
		int old = Effects_Find(s_Effects, s_iEffects, fresh[i]);
		if (old == -1)
		{
			changed = true;
			continue;
		}
		fresh[i].told = s_Effects[old].told;
		if (fresh[i].percent != s_Effects[old].percent || fresh[i].endsAt != s_Effects[old].endsAt)
		{
			changed = true;
		}
	}
	for (int i = 0; i < s_iEffects; i++)
	{
		if (s_Effects[i].told && Effects_Find(fresh, count, s_Effects[i]) == -1)
		{
			Effects_SayEnd(s_Effects[i]); // it ended, or staff took it off
		}
	}
	for (int i = 0; i < count; i++)
	{
		s_Effects[i] = fresh[i];
	}
	s_iEffects = count;
	if (changed && s_bEffectsLogged)
	{
		Effects_LogList(); // before the line of the map: that one has it
	}
	Effects_Tick();
}

public Action Timer_Effects(Handle timer)
{
	Effects_Tick();
	return Plugin_Continue;
}

/** Starts and ends what is due. */
static void Effects_Tick()
{
	int now = Effects_Now();
	bool tell = GetEngineTime() >= s_flEffectsTellAt;
	if (tell && !s_bEffectsLogged)
	{
		s_bEffectsLogged = true;
		Effects_LogList();
	}
	tell = tell && s_iEffects > 0 && Seasonal_HumanCount() > 0; // an empty server waits for its first player
	for (int i = 0; i < s_iEffects; i++)
	{
		bool runs = Effect_RunsAt(s_Effects[i].startsAt, s_Effects[i].endsAt, now);
		if (runs && tell && !s_Effects[i].told && Effects_WorksHere(s_Effects[i].kind))
		{
			s_Effects[i].told = true;
			Effects_SayStart(s_Effects[i], now);
		}
		else if (!runs && s_Effects[i].told)
		{
			s_Effects[i].told = false;
			Effects_SayEnd(s_Effects[i]);
		}
	}
	AllCrits_Set(Effects_Percent(EFFECT_ALL_CRITS) > 0);
	Boss_EventTick(Effects_Percent(EFFECT_BOSS_FIGHT) > 0);
}

static bool Effects_WorksHere(const char[] kind)
{
	return (s_bEffectsOrange || !Effect_OrangeOnly(kind))
		&& !(Effect_LootOnly(kind) && (Seasonal_IsFarmMode() || Seasonal_IsDodgeball()));
}

/** The strongest entry of `kind` that runs now and works on this map, 0 for none. */
int Effects_Percent(const char[] kind)
{
	int best = 0;
	int now = Effects_Now();
	if (!Effects_WorksHere(kind))
	{
		return best;
	}
	for (int i = 0; i < s_iEffects; i++)
	{
		if (s_Effects[i].percent > best && StrEqual(s_Effects[i].kind, kind)
			&& Effect_RunsAt(s_Effects[i].startsAt, s_Effects[i].endsAt, now))
		{
			best = s_Effects[i].percent;
		}
	}
	return best;
}

/** Whole minutes: "42m", never "42m 13s". */
static void Effects_Left(int seconds, char[] out, int maxlen)
{
	Titan_DurationToString(seconds < 60 ? 60 : seconds - seconds % 60, out, maxlen);
}

static void Effects_SayStart(SeasonalEffect effect, int now)
{
	char what[192], left[32];
	// The Nuke's modes: Slots_ModeAllows (titan-consumables/slots_rules.sp).
	Effect_What(effect.kind, effect.percent, what, sizeof(what), Seasonal_IsMvM() || Seasonal_IsNormalMode());
	Effects_Left(effect.endsAt - now, left, sizeof(left));
	Titan_PrintPlainAll("%s%s%s (%s left): %s", TITAN_COLOR_GOLD, effect.title, TITAN_COLOR_DEFAULT, left, what);
	LogMessage("effects: %s %d%% runs (%s), %s left", effect.kind, effect.percent, effect.title, left);
}

static void Effects_SayEnd(SeasonalEffect effect)
{
	char over[96];
	Effect_Over(effect.kind, over, sizeof(over));
	Titan_PrintPlainAll("%s%s%s is over: %s", TITAN_COLOR_GOLD, effect.title, TITAN_COLOR_DEFAULT, over);
	LogMessage("effects: %s ended (%s)", effect.kind, effect.title);
}

/** The list in one line: once a map, and when it changes. */
static void Effects_LogList()
{
	char list[768], left[32];
	int now = Effects_Now();
	for (int i = 0; i < s_iEffects; i++)
	{
		bool coming = s_Effects[i].startsAt > now;
		bool ended = s_Effects[i].endsAt <= now;
		Effects_Left(coming ? s_Effects[i].startsAt - now : s_Effects[i].endsAt - now, left, sizeof(left));
		Format(list, sizeof(list), "%s%s %s %d%% %s%s", list, i == 0 ? ":" : ",", s_Effects[i].kind, s_Effects[i].percent,
			coming ? "in " : ended ? "ended" : "running, left ", ended ? "" : left);
	}
	LogMessage("effects: %d event effects%s (Orange map: %s)", s_iEffects, list, s_bEffectsOrange ? "yes" : "no");
}

/** Native TitanSeasonal_EffectPercent(kind). */
public any Native_EffectPercent(Handle plugin, int numParams)
{
	char kind[16];
	GetNativeString(1, kind, sizeof(kind));
	return Effects_Percent(kind);
}

/** Native TitanSeasonal_EffectAt(index, kind, kindLen, title, titleLen, percent, startsAt, endsAt). */
public any Native_EffectAt(Handle plugin, int numParams)
{
	int left = GetNativeCell(1);
	int now = Effects_Now();
	for (int i = 0; i < s_iEffects; i++)
	{
		if (s_Effects[i].endsAt <= now || left-- != 0)
		{
			continue;
		}
		SetNativeString(2, s_Effects[i].kind, GetNativeCell(3));
		SetNativeString(4, s_Effects[i].title, GetNativeCell(5));
		SetNativeCellRef(6, s_Effects[i].percent);
		SetNativeCellRef(7, s_Effects[i].startsAt);
		SetNativeCellRef(8, s_Effects[i].endsAt);
		return true;
	}
	return false;
}
