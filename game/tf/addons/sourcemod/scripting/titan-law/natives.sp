// Natives of include/titan/law.inc (legacy Native_ProgressLaw).

void Natives_Register()
{
	CreateNative("Law_Progress", Native_LawProgress);
	CreateNative("Law_GetEventWeapon", Native_GetEventWeapon);
	CreateNative("Law_GetEventCrit", Native_GetEventCrit);
	CreateNative("Law_GetSide", Native_GetSide); // round.sp
	CreateNative("Law_GetTeam", Native_GetTeam); // round.sp
}

/** native bool Law_Progress(int client, int client2, const char[] code, int points = 1, int additional = -1); */
public any Native_LawProgress(Handle plugin, int numParams)
{
	char code[64];
	GetNativeString(3, code, sizeof(code));
	if (code[0] == '\0')
	{
		return false;
	}
	if (StrEqual(code, LAW_KILL_SKELETON))
	{
		Misc_SkeletonTold(GetNativeCell(1));
	}
	return Law_Fire(GetNativeCell(1), GetNativeCell(2), code, GetNativeCell(4), GetNativeCell(5));
}
