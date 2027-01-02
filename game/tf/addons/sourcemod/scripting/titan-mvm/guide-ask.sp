// titan-mvm: !hint, the help of the Machine Attacks guide (guide.sp, #1603) that a player asks for.
// One request helps the whole team, at once: what to do and a marker at the exact place. Every
// further !hint, and every 45 s the goal stays undone after it, gives one more: the way there, a
// trail with arrows, then exactly what to do. The step's end takes it away. Every request is logged.

#define GUIDE_ASK_TEAM 4.0 // seconds in which another !hint of the team only draws the marker again
#define GUIDE_ASK_OWN 1.0

static const char s_sGuideKind[][] = { "nothing", "chat", "marker", "marker and way", "marker and trail", "marker, trail and exact action" }; // by stage

static int s_iGuideAsked;        // the help this step's requests have reached
static float s_fGuideAskedFor;   // seconds since then without progress, pauses left out
static float s_fGuideAskTeam;
static float s_fGuideAskOwn[MAXPLAYERS + 1];

void Guide_AskForget(int client)
{
	s_fGuideAskOwn[client] = 0.0;
}

/** Another step. */
void Guide_AskStep()
{
	s_iGuideAsked = GUIDE_QUIET;
	s_fGuideAskedFor = 0.0;
	s_fGuideAskTeam = 0.0;
}

void Guide_AskProgress()
{
	s_fGuideAskedFor = 0.0;
}

/** One second without progress. True when the team asked in this step: then its help goes on from there. */
bool Guide_AskTick(GuideStep step, float seconds)
{
	if (s_iGuideAsked == GUIDE_QUIET)
	{
		return false;
	}
	s_fGuideAskedFor += seconds;
	if (s_fGuideAskedFor >= (s_iGuideAsked < GUIDE_ACTION ? g_cvGuideChat : g_cvGuideRepeat).FloatValue)
	{
		Guide_AskRaise(step, 0);
	}
	return true;
}

/** The next help for the team; `asker` is 0 when it comes because the team is still stuck. */
static void Guide_AskRaise(GuideStep step, int asker)
{
	int had = s_iGuideAsked > g_iGuideShown ? s_iGuideAsked : g_iGuideShown;
	s_iGuideAsked = Guide_NextAsk(had);
	bool robots = Guide_LiveCount() > 0; // they have the markers, so there is no way to show (#7009)
	if (robots && s_iGuideAsked > GUIDE_MARK && s_iGuideAsked < GUIDE_ACTION)
	{
		s_iGuideAsked = GUIDE_ACTION;
	}
	s_fGuideAskedFor = 0.0;
	Guide_AskGive(step, s_iGuideAsked, asker, asker > 0 ? "" : ", still stuck");
	static const char more[][] = { "", "", "the way there", "a trail on the ground", "exactly what to do" };
	if (asker > 0 && s_iGuideAsked < GUIDE_ACTION && Guide_OpenCount() > 0)
	{
		Titan_PrintToChat(asker, "Type !hint again for %s.", more[robots ? GUIDE_TRAIL : s_iGuideAsked]);
	}
}

static void Guide_AskGive(GuideStep step, int stage, int asker, const char[] why)
{
	int players = 0;
	Guide_SpotsLook(step);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client == asker || (!Guide_IsOff(client) && Guide_Plays(client) && !TitanAfk_Is(client)))
		{
			Guide_Give(client, step, stage, true, players == 0);
			players++;
		}
	}
	Guide_AskLog(step.id, stage, players, why);
}

static void Guide_AskLog(const char[] step, int stage, int players, const char[] why)
{
	LogMessage("titan-mvm: guide ask: map %s, step %s, %s%s, marker drawn for %d players at %d places", g_sGuideMap, step,
		s_sGuideKind[stage], why, players, players > 0 ? Guide_OpenCount() : 0);
}

/** One help of the ladder for one player. `asked`: after !hint, when the goal was not said before. */
void Guide_Give(int client, GuideStep step, int stage, bool asked, bool log)
{
	float seconds = g_cvGuideSeconds.FloatValue;
	bool way = Guide_OpenCount() > 0 && Guide_LiveCount() == 0; // no: the step's robots are out, or not yet
	if (stage >= GUIDE_ACTION)
	{
		Guide_Say(client, step, true);
	}
	else if (stage == GUIDE_CHAT || (asked && stage == GUIDE_MARK) || (stage > GUIDE_MARK && !way))
	{
		Guide_Say(client, step, false);
	}
	else if (stage == GUIDE_TRAIL)
	{
		Titan_PrintToChat(client, "Hint: Follow the arrows on the ground.");
	}
	if (stage == GUIDE_CHAT)
	{
		Titan_PrintToChat(client, "!hint shows you where. !hint off stops these hints.");
	}
	if (stage >= GUIDE_MARK)
	{
		Guide_Mark(client, seconds);
	}
	if (stage >= GUIDE_ROUTE && way)
	{
		Guide_RouteAsk(client, seconds, stage >= GUIDE_TRAIL, stage == GUIDE_ROUTE, log);
	}
}

/** What a stage of the ladder gives, for the server log. */
void Guide_KindName(int stage, char[] name, int maxlen)
{
	strcopy(name, maxlen, s_sGuideKind[stage > GUIDE_ACTION ? GUIDE_ACTION : stage]);
}

public Action Command_GuideHint(int client, int args)
{
	if (!Mvm_IsHuman(client))
	{
		ReplyToCommand(client, "[titan-mvm] Players ask for a hint in game.");
		return Plugin_Handled;
	}
	char arg[8];
	GetCmdArg(1, arg, sizeof(arg));
	bool off = StrEqual(arg, "off", false);
	if (off || StrEqual(arg, "on", false))
	{
		Guide_SetOff(client, off);
		Titan_PrintToChat(client, "%s", off ? "Hints are off. !hint still shows the goal, !hint on brings them back." : "Hints are on.");
		return Plugin_Handled;
	}
	if (arg[0] != '\0')
	{
		Titan_PrintToChat(client, "Type !hint for a hint, or !hint on or !hint off.");
		return Plugin_Handled;
	}
	if (!Guide_Plays(client))
	{
		Titan_PrintToChat(client, "Only players on the team can ask for a hint.");
		return Plugin_Handled;
	}
	float now = GetGameTime();
	if (now < s_fGuideAskOwn[client] && s_fGuideAskOwn[client] - now <= GUIDE_ASK_OWN)
	{
		return Plugin_Handled;
	}
	s_fGuideAskOwn[client] = now + GUIDE_ASK_OWN;
	GuideStep step;
	GuideWhere where = Guide_Where(step);
	switch (where)
	{
		case GuideWhere_None:
		{
			Titan_PrintToChat(client, "There is no guide for this map.");
		}
		case GuideWhere_Unknown:
		{
			Titan_PrintToChat(client, "The guide starts with the next round.");
			Guide_AskLog("unknown until the next round", GUIDE_QUIET, 0, "");
		}
		case GuideWhere_Done:
		{
			Titan_PrintToChat(client, "Every goal of this map is done.");
			Guide_AskLog("all done", GUIDE_QUIET, 0, "");
		}
		default:
		{
			if (now < s_fGuideAskTeam && s_fGuideAskTeam - now <= GUIDE_ASK_TEAM)
			{
				Guide_Mark(client, g_cvGuideSeconds.FloatValue);
				Guide_AskLog(step.id, GUIDE_MARK, 1, ", asked again at once");
				return Plugin_Handled;
			}
			s_fGuideAskTeam = now + GUIDE_ASK_TEAM;
			if (where == GuideWhere_Soon)
			{
				Titan_PrintToChat(client, "The next goal opens in a moment:");
				Guide_AskGive(step, GUIDE_MARK, client, ", not open yet");
			}
			else
			{
				Guide_AskRaise(step, client);
			}
		}
	}
	return Plugin_Handled;
}
