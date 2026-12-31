// The hits of law-test.sp that a boss mode or a bot has a part in: lt_building and lt_stab.

Action Command_Building(int args)
{
	int owner = Find("Dummy 1");
	int attacker = Find("Dummy 2");
	int helper = Find("Person 1");
	Event event = CreateEvent("object_destroyed", true);
	if (owner == 0 || attacker == 0 || helper == 0 || event == null)
	{
		LogMessage("LT nobody to destroy a building");
		return Plugin_Handled;
	}
	event.SetInt("userid", GetClientUserId(owner));
	event.SetInt("attacker", GetClientUserId(attacker));
	event.SetInt("assister", GetClientUserId(helper));
	event.Fire(true);
	return Plugin_Handled;
}

Action Command_Stab(int args)
{
	int victim = Find("Dummy 1");
	int spy = Find("Person 1");
	if (victim == 0 || spy == 0 || !IsPlayerAlive(victim))
	{
		LogMessage("LT nobody to stab");
		return Plugin_Handled;
	}
	int health = GetCmdArgInt(1);
	SetEntityHealth(victim, health);
	SDKHook(victim, SDKHook_OnTakeDamage, OnBossStabbed); // after titan-law's, as a boss mode's can be
	char code[128];
	FormatEx(code, sizeof(code), "self.TakeDamageCustom(activator, activator, null, Vector(), Vector(), %d.0, %d, %d)", health * 2,
		DMG_CLUB, TF_CUSTOM_BACKSTAB);
	SetVariantString(code);
	AcceptEntityInput(victim, "RunScriptCode", spy, spy);
	SDKUnhook(victim, SDKHook_OnTakeDamage, OnBossStabbed);
	int left = IsPlayerAlive(victim) ? GetClientHealth(victim) : 0;
	LogMessage("LT stab %d", health - (left > 0 ? left : 0));
	return Plugin_Handled;
}

Action OnBossStabbed(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	damage = 500.0;
	return Plugin_Changed;
}
