import { isSameOriginCall, isOwnerRequest, listDevices, revokeDevice, MAX_DEVICES } from "@/lib/pairing";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!isOwnerRequest(req.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  return Response.json({ devices: listDevices(), max: MAX_DEVICES }, { headers: { "cache-control": "no-store" } });
}

export async function DELETE(req: Request) {
  if (!isOwnerRequest(req.headers) || !isSameOriginCall(req.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  return revokeDevice(id) ? Response.json({ ok: true }) : Response.json({ error: "not found" }, { status: 404 });
}
