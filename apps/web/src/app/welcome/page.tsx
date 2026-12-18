import Link from "next/link";
import type { Metadata } from "next";

import {
  BanknoteIcon,
  ChartIcon,
  ReceiptIcon,
  TagIcon,
  UsersIcon,
} from "@/components/icons";
import { PublicPage } from "@/components/public-page";

const DESCRIPTION =
  "A free expense tracker for you and your flatmates: log what you spend, split shared costs any way you like, and see who owes whom.";

export const metadata: Metadata = {
  // The root title template would give "PocketPirate · PocketPirate".
  title: { absolute: "PocketPirate — track and split expenses" },
  description: DESCRIPTION,
  // Served at `/` (the middleware rewrites signed-out visitors here).
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "PocketPirate",
    title: "PocketPirate — track and split expenses",
    description: DESCRIPTION,
  },
};

const FEATURES = [
  {
    icon: ReceiptIcon,
    title: "Log every expense",
    body: "Amount, date, a note and a category. Each expense keeps its own currency, so a trip abroad stays exact.",
  },
  {
    icon: TagIcon,
    title: "Your own categories",
    body: "Start with Food, Rent, Travel and the rest, then rename, recolour or add your own.",
  },
  {
    icon: UsersIcon,
    title: "Groups for flatmates and trips",
    body: "Invite people with a link. Split equally, by exact amounts, shares or percentages, even when several people paid.",
  },
  {
    icon: BanknoteIcon,
    title: "Settle up",
    body: "See who owes whom, record payments as they happen, and simplify debts into fewer transfers.",
  },
  {
    icon: ChartIcon,
    title: "Spending at a glance",
    body: "Today, this week, this month and this year, broken down by category.",
  },
] as const;

/**
 * Public landing page. Signed-out visitors to `/` see this (the middleware
 * rewrites them here, so the URL stays `/`); signed-in users get the
 * expense list instead. Static: no cookies, nothing per-user, so it renders
 * fully in the HTML for crawlers and link previews.
 */
export default function WelcomePage() {
  return (
    <PublicPage>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:py-16">
        <section className="text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl dark:text-zinc-50">
            Know where your money goes — solo or with your flatmates
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-zinc-600 dark:text-zinc-400">
            PocketPirate is a free expense tracker. Log what you spend, share
            the costs of a flat or a trip, and settle up without a
            spreadsheet.
          </p>
          <div className="mt-8 flex flex-col items-center gap-3">
            <Link
              href="/login"
              className="w-full rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 sm:w-auto dark:focus:ring-offset-zinc-950"
            >
              Get started with Google
            </Link>
            <p className="text-xs text-zinc-500 dark:text-zinc-500">
              Free. Installs on your phone like an app.
            </p>
          </div>
        </section>

        <ul className="mt-12 grid grid-cols-1 gap-3 sm:mt-16 sm:grid-cols-2 sm:gap-4">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <li
              key={title}
              className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5 sm:last:odd:col-span-2 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Icon className="h-5 w-5" />
              </span>
              <h2 className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                {title}
              </h2>
              <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                {body}
              </p>
            </li>
          ))}
        </ul>

        <p className="mt-10 text-center text-sm leading-6 text-zinc-500 dark:text-zinc-400">
          We store only what you enter and what Google shares when you sign in
          (your name, email and picture). No ads, and your data is never sold.{" "}
          <Link
            href="/privacy"
            className="font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
          >
            Read the privacy policy
          </Link>
          .
        </p>
      </main>
    </PublicPage>
  );
}
