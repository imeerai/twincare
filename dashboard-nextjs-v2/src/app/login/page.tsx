import type { Metadata } from "next";
import LoginForm from "./LoginForm";
import { MAX_SESSIONS } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in · TwinCare" };
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <LoginForm siteKey={process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY?.trim() ?? ""} slots={MAX_SESSIONS} />;
}
