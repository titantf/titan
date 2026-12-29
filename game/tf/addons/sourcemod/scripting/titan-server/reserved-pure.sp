// titan-server: the arithmetic of the reserved slots (titantf/titan#3457), with no game state. Included by
// titan-server.sp and by tests/test-titan-server.sp.

/** Reserved slots still kept (#3457): members and staff on the server fill them first. */
int Reserved_Left(int reserved, int members)
{
	return reserved > members ? reserved - members : 0;
}

/** May anyone take a slot? `others` are the people who are in, and the last `kept` of `capacity` are not for everyone. */
bool Reserved_IsOpen(int others, int capacity, int kept)
{
	return kept <= 0 || others < capacity - kept;
}

/** The website has another number of kept slots than the server (#4821). `told` -1: no snapshot was sent yet. */
bool Reserved_IsStale(int told, int kept)
{
	return told >= 0 && told != kept;
}
