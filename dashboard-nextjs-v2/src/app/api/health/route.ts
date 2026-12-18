import { NextResponse } from "next/server";
import { getApiBaseUrl, getDefaultDeviceId } from "@/lib/api";

/**
 * Basic health-check for the Next.js app itself (roadmap Phase 3, step 2
 * test criteria). Confirms the server is up and that the Phase 2 API base
 * URL env var is actually configured - it does not call the Phase 2 API
 * yet, that wiring is the next roadmap step ("Dashboard-to-API
 * integration").
 */
export async function GET() {
  let apiBaseUrlConfigured = true;
  try {
    getApiBaseUrl();
  } catch {
    apiBaseUrlConfigured = false;
  }

  return NextResponse.json({
    status: "ok",
    service: "twincare-dashboard",
    timestamp: new Date().toISOString(),
    apiBaseUrlConfigured,
    defaultDeviceId: getDefaultDeviceId(),
  });
}
