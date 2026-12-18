import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { safeRelativePath } from "@/lib/safe-path";
import { createClient } from "@/lib/supabase/server";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to PocketPirate with your Google account.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  // `next` is where to go after signing in (an invite link, say). Only a
  // relative path is honoured, so it cannot bounce anyone off-site.
  const next = safeRelativePath((await searchParams).next) ?? "/";

  // Someone who already has a session has no business on the login page.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();

  if (data?.claims) {
    redirect(next);
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-zinc-50 px-4 py-12 font-sans dark:bg-zinc-950">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-base font-bold text-white">
            P
          </span>
          <span className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            PocketPirate
          </span>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          {/* LoginForm reads searchParams for callback errors, which needs
              a Suspense boundary during prerender. */}
          <Suspense fallback={<div className="h-[196px]" />}>
            <LoginForm />
          </Suspense>
        </div>

        <p className="mt-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
          By continuing you agree to how we handle your data, set out in our{" "}
          <Link
            href="/privacy"
            className="font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
          >
            privacy policy
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
