import Link from "next/link";

/** Address shown on the public pages for privacy and support questions. */
export const CONTACT_EMAIL = "support@pocketpirate.com";

/**
 * Frame for the pages a signed-out visitor can read (landing, privacy):
 * wordmark + Sign in on top, Privacy + contact underneath. Deliberately not
 * `AppHeader` — no tabs, no account menu, no bottom bar, so `main` needs no
 * `--bottom-nav-space` padding.
 */
export function PublicPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between px-4 sm:h-16">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-sm font-bold text-white">
              P
            </span>
            <span className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              PocketPirate
            </span>
          </Link>
          <Link
            href="/login"
            className="rounded-lg px-3 py-2 text-sm font-medium text-emerald-700 transition hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
          >
            Sign in
          </Link>
        </div>
      </header>

      {children}

      <PublicFooter />
    </div>
  );
}

/** Privacy link + contact address; also used under the login card. */
export function PublicFooter() {
  return (
    <footer className="border-t border-zinc-200 dark:border-zinc-800">
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-6 text-sm text-zinc-500 dark:text-zinc-400">
        <span>© 2026 PocketPirate</span>
        <Link
          href="/privacy"
          className="underline-offset-4 hover:text-zinc-900 hover:underline dark:hover:text-zinc-100"
        >
          Privacy policy
        </Link>
        <a
          href={`mailto:${CONTACT_EMAIL}`}
          className="break-all underline-offset-4 hover:text-zinc-900 hover:underline dark:hover:text-zinc-100"
        >
          {CONTACT_EMAIL}
        </a>
      </div>
    </footer>
  );
}
