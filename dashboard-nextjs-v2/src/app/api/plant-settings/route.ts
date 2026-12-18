import { SSMClient, PutParameterCommand, DeleteParameterCommand, GetParameterCommand } from "@aws-sdk/client-ssm";
import { isOwnerRequest, isSameOriginCall } from "@/lib/pairing";

export const dynamic = "force-dynamic";

const STAGES = ["Germination", "Seedling", "Vegetative", "Flowering", "Fruiting", "Ripening"];
const PLANTING = "/twincare/planting-date";
const OVERRIDE = "/twincare/manual-growth-stage-override";

/**
 * Writes the planting date (and optionally a stage override) to AWS Systems Manager, where the analysis
 * engine reads them for every reading. This is the only write path from the dashboard to AWS; the data API
 * stays read-only. Credentials: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY of an IAM user that may only
 * ssm:PutParameter / ssm:DeleteParameter on the two parameters above.
 */
export async function POST(req: Request) {
  if (!isOwnerRequest(req.headers) || !isSameOriginCall(req.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY)
    return Response.json({ error: "Cloud settings are not configured on this dashboard (AWS keys missing)." }, { status: 503 });
  const body = await req.json().catch(() => null);
  const date: unknown = body?.plantingDate;
  const stage: unknown = body?.stageOverride;
  const today = new Date().toISOString().slice(0, 10);
  if (date !== undefined && (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date > today))
    return Response.json({ error: "plantingDate must be a past date in yyyy-mm-dd form" }, { status: 400 });
  if (stage !== undefined && stage !== "" && !STAGES.includes(stage as string))
    return Response.json({ error: "unknown stage" }, { status: 400 });
  const ssm = new SSMClient({ region: process.env.AWS_REGION || "eu-west-1" });
  try {
    if (typeof date === "string") await ssm.send(new PutParameterCommand({ Name: PLANTING, Value: date, Type: "String", Overwrite: true }));
    if (stage === "") await ssm.send(new DeleteParameterCommand({ Name: OVERRIDE })).catch((e: { name?: string }) => { if (e?.name !== "ParameterNotFound") throw e; });
    else if (typeof stage === "string") await ssm.send(new PutParameterCommand({ Name: OVERRIDE, Value: stage, Type: "String", Overwrite: true }));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "AWS error" }, { status: 502 });
  }
  return Response.json({ ok: true, plantingDate: date ?? null, stageOverride: stage ?? null }, { headers: { "cache-control": "no-store" } });
}

/** Current planting date and observed stage, so the dashboard shows the settings even before any reading exists. */
export async function GET() {
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) return Response.json({ configured: false });
  const ssm = new SSMClient({ region: process.env.AWS_REGION || "eu-west-1" });
  const read = (Name: string) =>
    ssm.send(new GetParameterCommand({ Name })).then((r) => r.Parameter?.Value ?? null, (e: { name?: string }) => {
      if (e?.name === "ParameterNotFound") return null;
      throw e;
    });
  try {
    const [plantingDate, stageOverride] = await Promise.all([read(PLANTING), read(OVERRIDE)]);
    return Response.json({ configured: true, plantingDate, stageOverride }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ configured: true, error: e instanceof Error ? e.message : "AWS error" }, { status: 502 });
  }
}
