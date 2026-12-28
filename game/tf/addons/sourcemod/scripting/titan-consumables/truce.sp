// titan-consumables: no truce in Mann vs. Machine (titantf/titan#2461).
//
// While Merasmus or a Monoculus without a team is alive, TF2 calls a truce between RED and BLU on every map made by
// Valve. It stops the players from hurting robots, but not the robots from capturing a point or carrying the bomb.
// tf_halloween_allow_truce_during_boss_event does not turn it off on those maps. The game works the truce out only in
// its own "recalculate_truce" event, so in MvM that event is stopped, for the bosses of every plugin.

void Truce_Init()
{
	HookEventEx("recalculate_truce", Truce_OnRecalculate, EventHookMode_Pre);
}

public Action Truce_OnRecalculate(Event event, const char[] name, bool dontBroadcast)
{
	if (FindEntityByClassname(-1, "tf_gamerules") == -1) // at a map start the event can come before the game rules (#3598)
	{
		return Plugin_Continue;
	}
	return Titan_IsMvM() ? Plugin_Handled : Plugin_Continue;
}
