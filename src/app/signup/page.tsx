import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm } from "@/components/auth/auth-form";
import { serverEnv } from "@/lib/env";
export const metadata = { title: "Create account" };
export default function Page() { return <AuthShell><Suspense><AuthForm mode="signup" trialDays={serverEnv.proTrialDays} /></Suspense></AuthShell>; }
