import type { Metadata } from "next";

import { CONTACT_EMAIL, PublicPage } from "@/components/public-page";

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "What PocketPirate collects, who can see it, where it is stored and how to have it deleted.",
  alternates: { canonical: "/privacy" },
};

const LAST_UPDATED = "18 December 2026";

/**
 * Public privacy policy. Linked from the landing page, the login card and
 * Google's OAuth consent screen (Branding → privacy policy link), which is
 * what lets the OAuth app be published and brand-verified. Static.
 *
 * Keep it true to the code: if the app starts collecting something new
 * (analytics, notifications, SMS parsing in Phase 3), this page changes in
 * the same step, along with LAST_UPDATED.
 */
export default function PrivacyPage() {
  return (
    <PublicPage>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:py-12">
        <article className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm leading-6 text-zinc-700 shadow-sm sm:p-8 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Privacy policy
          </h1>
          <p className="mt-1 text-zinc-500 dark:text-zinc-400">
            Last updated {LAST_UPDATED}
          </p>

          <p className="mt-6">
            PocketPirate (pocketpirate.com) is an expense tracker for
            individuals and small groups such as flatmates or friends on a
            trip. This page explains what we collect, why, who can see it and
            how to get it deleted. Questions go to{" "}
            <Mail />.
          </p>

          <Section title="What we collect">
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                  From your Google account, when you sign in:
                </strong>{" "}
                your name, email address and profile picture. We ask Google
                for nothing else — no contacts, no Drive, no Gmail.
              </li>
              <li>
                <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                  What you enter:
                </strong>{" "}
                expenses (amount, currency, date, description, category),
                your categories, the groups you create or join, how shared
                expenses are split and who paid, and payments you record
                between members.
              </li>
              <li>
                <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                  A history of changes in groups:
                </strong>{" "}
                who added, edited or deleted a group expense or payment, and
                what changed, so members can see what happened to the shared
                balances.
              </li>
            </ul>
            <p className="mt-3">
              We do not use analytics or advertising trackers, and we do not
              read SMS, email or bank data.
            </p>
          </Section>

          <Section title="How we use it">
            <p>
              Only to run PocketPirate for you: to sign you in, store and show
              your expenses, compute group balances and spending summaries, and
              let you invite people to your groups. We do not sell your data,
              show ads, or share it with anyone for their own marketing.
            </p>
            <p className="mt-3">
              PocketPirate&rsquo;s use of information received from Google
              APIs adheres to the{" "}
              <a
                href="https://developers.google.com/terms/api-services-user-data-policy"
                className="font-medium text-emerald-700 underline underline-offset-4 dark:text-emerald-400"
              >
                Google API Services User Data Policy
              </a>
              , including the Limited Use requirements.
            </p>
          </Section>

          <Section title="Who can see your data">
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Your personal expenses and your categories are visible only
                to you.
              </li>
              <li>
                Members of a group you belong to can see your name, email
                address and profile picture, and every expense, split, payment
                and change history in that group.
              </li>
              <li>
                Anyone holding a group&rsquo;s invite link (after signing in)
                can see the group&rsquo;s name, how many members it has and the
                name of the person who created the link — never their email.
              </li>
            </ul>
            <p className="mt-3">
              Access is enforced by the database itself, not only by the app.
            </p>
          </Section>

          <Section title="Where it is stored">
            <p>
              Your data is stored with{" "}
              <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                Supabase
              </strong>{" "}
              (database and sign-in) in its Mumbai, India region. The website
              is served by{" "}
              <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                Vercel
              </strong>
              , whose servers may process your requests outside India. Sign-in
              is handled by{" "}
              <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                Google
              </strong>
              . These providers process data on our behalf and only to provide
              their service. Data is encrypted in transit (HTTPS).
            </p>
          </Section>

          <Section title="Cookies and storage on your device">
            <p>
              We set only the cookies needed to keep you signed in. Your
              browser also remembers the last currency you used and keeps a
              copy of the app&rsquo;s code so it opens quickly and can show an
              offline notice. Your expenses are not stored on the device.
            </p>
          </Section>

          <Section title="Keeping and deleting your data">
            <p>
              We keep your data while you have an account. You can edit or
              delete your expenses, categories and groups at any time in the
              app; deleting a group deletes its expenses and payments for
              everyone in it.
            </p>
            <p className="mt-3">
              To delete your account, email <Mail />{" "}
              from the address you sign in with. Expenses you shared in a group are also part of the
              other members&rsquo; balances, so before deleting we will tell
              you what happens to those. You can also ask us for a copy of
              your data or to correct it.
            </p>
          </Section>

          <Section title="Children">
            <p>PocketPirate is not intended for anyone under 18.</p>
          </Section>

          <Section title="Changes">
            <p>
              If this policy changes, we will update this page and the date at
              the top. Significant changes will be announced in the app.
            </p>
          </Section>
        </article>
      </main>
    </PublicPage>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-8">
      <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
        {title}
      </h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Mail() {
  return (
    <a
      href={`mailto:${CONTACT_EMAIL}`}
      className="whitespace-nowrap font-medium text-emerald-700 underline underline-offset-4 dark:text-emerald-400"
    >
      {CONTACT_EMAIL}
    </a>
  );
}
