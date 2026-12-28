// titan-consumables: no truce in Mann vs. Machine (titantf/titan#2461).
//
// While Merasmus or a Monoculus without a team is alive, TF2 calls a truce between RED and BLU on every map made by
// Valve. It stops the players from hurting robots, but not the robots from capturing a point or carrying the bomb.
// tf_halloween_allow_truce_during_boss_event does not turn it off on those maps. The game works the truce out only in
// its own "recalculate_truce" event, so in MvM that event is stopped, for the bosses of every plugin.

static bool s_bTruceMapRuns; // the game rules can be read: from OnMapStart to OnMapEnd

void Truce_Init()
{
	HookEventEx("recalculate_truce", Truce_OnRecalculate, EventHookMode_Pre);
}

public Action Truce_OnRecalculate(Event event, const char[] name, bool dontBroadcast)
{
	// The event can also come while a map still loads. Its tf_gamerules is there by then, the rules are not (#3598).
	return s_bTruceMapRuns && Titan_IsMvM() ? Plugin_Handled : Plugin_Continue;
}

void Truce_OnMapStart()
{
	s_bTruceMapRuns = true;
}

void Truce_OnMapEnd()
{
	s_bTruceMapRuns = false;
}
