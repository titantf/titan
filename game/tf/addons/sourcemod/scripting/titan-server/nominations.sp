// titan-server: more nominations in a map vote on a server with a high boost level (titantf/titan#6311).
// titan.tf says how many more (`boosts.server.nominations` of the bootstrap); 0 is as ever.
//
// Ultimate Mapchooser (the x1000 Hub) reads `titan_extra_nominations`: a player keeps that many more
// nominations. The stock map vote takes one nomination of a player and as many as the vote has
// maps, so there `sm_mapvote_include` goes up by it: the vote is that many maps longer.

static ConVar s_cvExtra;
/** What sm_mapvote_include had from the server's config, and what it was set to; 0: not changed. */
static int s_iBase;
static int s_iSet;
/** The most the stock plugin allows, put back at the end; 0: not changed. */
static float s_fMost;

void Nominations_Init()
{
	s_cvExtra = CreateConVar("titan_extra_nominations", "0",
		"Maps more that can be nominated per map vote, from the server's boost level. Set by the plugin.", FCVAR_DONTRECORD);
}

/** The configs run at each map start and set the value of the server again. */
void Nominations_OnConfigsExecuted()
{
	Nominations_Apply();
}

void Nominations_OnBootstrap()
{
	int extra;
	if (!TitanAPI_GetServerInt("boosts.server.nominations", extra) || extra < 0)
	{
		extra = 0;
	}
	if (extra != s_cvExtra.IntValue)
	{
		s_cvExtra.SetInt(extra);
		LogMessage("Map vote: %d more nominations from the server's boost level", extra);
	}
	Nominations_Apply();
}

void Nominations_OnPluginEnd()
{
	s_cvExtra.SetInt(0);
	Nominations_Apply();
}

static void Nominations_Apply()
{
	ConVar include = FindConVar("sm_mapvote_include");
	if (include == null)
	{
		return; // Ultimate Mapchooser, or no map vote
	}
	int base = Nominations_Base(include.IntValue, s_iSet, s_iBase);
	int extra = s_cvExtra.IntValue;
	float most;
	if (extra > 0 && include.GetBounds(ConVarBound_Upper, most) && most < float(base + extra))
	{
		if (s_fMost == 0.0)
		{
			s_fMost = most;
		}
		include.SetBounds(ConVarBound_Upper, true, float(base + extra));
	}
	if (include.IntValue != base + extra)
	{
		include.SetInt(base + extra);
	}
	s_iBase = extra > 0 ? base : 0;
	s_iSet = extra > 0 ? base + extra : 0;
	if (extra == 0 && s_fMost > 0.0)
	{
		include.SetBounds(ConVarBound_Upper, true, s_fMost);
		s_fMost = 0.0;
	}
}
