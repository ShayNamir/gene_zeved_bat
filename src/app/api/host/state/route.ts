import { getHostState } from "@/lib/game";
import { json, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => json(await getHostState()), { host: true });
