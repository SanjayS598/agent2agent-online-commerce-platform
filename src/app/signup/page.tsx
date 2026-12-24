import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm } from "@/components/auth/auth-form";
export const metadata = { title: "Create account" };
export default function Page() { return <AuthShell><Suspense><AuthForm mode="signup" /></Suspense></AuthShell>; }
