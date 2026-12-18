import { isSameOriginCall, createPairToken, isOwnerRequest, publicOrigin } from "@/lib/pairing";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isOwnerRequest(req.headers) || !isSameOriginCall(req.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  const { token, expiresAt } = createPairToken();
  const port = (req.headers.get("host") ?? "").split(":")[1] ?? "3000";
  let { url, mode } = publicOrigin(port);
  // A tunnel URL saved by an earlier `npm run share` is dead once that run ends: probe it, and fall back to the LAN address.
  if (mode === "tunnel") {
    const alive = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(3000) }).then((r) => r.status < 530, () => false);
    if (!alive) ({ url, mode } = publicOrigin(port, true));
  }
  return Response.json({ url: `${url}/pair?t=${token}`, expiresAt, mode }, { headers: { "cache-control": "no-store" } });
}
