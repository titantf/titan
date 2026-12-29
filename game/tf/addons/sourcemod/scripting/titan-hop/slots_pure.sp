// titan-hop: the free slots of a server, with no game state (titantf/titan#4819). Included by titan-hop.sp and
// by tests/test-titan-hop.sp. The last `reserved` free slots are kept for Titan+ members and staff (#1479).

/** Free slots that anyone may take. */
int Slots_Open(int free, int reserved)
{
	return free > reserved ? free - reserved : 0;
}

/** Only kept slots are left. */
bool Slots_OnlyPlus(int free, int reserved)
{
	return free > 0 && Slots_Open(free, reserved) == 0;
}
