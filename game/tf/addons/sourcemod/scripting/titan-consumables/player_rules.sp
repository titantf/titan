// titan-consumables: the refusals of the oldest items, which had none of their own: dead or
// in spectator, or already on. Asked by Slots_CheckBatch; the item is not spent.

/** Items that act from where the user stands or aims; Thanos Snap also needs a side. */
static bool Player_NeedsLife(const char[] fn)
{
	return StrEqual(fn, "Item_Nuke") || StrEqual(fn, "Item_DudNuke") || StrEqual(fn, "Item_ThanosSnap") || StrEqual(fn, "Item_MerasmusEgg")
		|| StrEqual(fn, "Item_MonoculusEgg") || StrEqual(fn, "Item_SkeletonHordeEgg") || StrEqual(fn, "Item_GlowingDust")
		|| StrEqual(fn, "Item_PocketRTD");
}

bool Player_CheckUsable(int client, const char[] fn)
{
	bool playing = GetClientTeam(client) >= 2;
	if (Player_NeedsLife(fn) && (!playing || !IsPlayerAlive(client)))
	{
		Cons_Refuse(client, fn, false, "dead", "You must be alive to use this. The item was not consumed.");
	}
	else if (StrEqual(fn, "Item_Reanimate") && !playing)
	{
		Cons_Refuse(client, fn, false, "spectator", "Join a team first. The item was not consumed.");
	}
	else if (StrEqual(fn, "Item_Reanimate") && Reanimate_IsHeld(client))
	{
		Cons_Refuse(client, fn, false, "no_respawns", "This run is played without respawns. The item was not consumed.");
	}
	else if (StrEqual(fn, "Item_Saxxy") && g_bSaxxy[client])
	{
		Cons_Refuse(client, fn, false, "active", "Your kills already turn to gold. The item was not consumed.");
	}
	else if (Player_IsInflated(client, fn))
	{
		Cons_Refuse(client, fn, false, "active", "You have already inflated this. The item was not consumed.");
	}
	else if (StrEqual(fn, "Item_TheDesigner") && Megaphone_Gagged(client))
	{
		Cons_Refuse(client, fn, false, "gagged", "You are gagged. The item was not consumed.");
	}
	else if (StrEqual(fn, "Item_TheDesigner") && (g_bDesignerWaiting[client] || Megaphone_IsArmed(client)))
	{
		Cons_Refuse(client, fn, false, "active", "Send the message of your last item first. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}
