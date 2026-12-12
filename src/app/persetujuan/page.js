import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { CONSENT_VERSION, hasValidConsent } from "../../constants/consent.js";
import { getHomePath, getNextOnboardingStep, safeReturnPath } from "../../constants/onboarding.js";
import { createAuthOptions, focura } from "../../server/auth.js";
import SessionHeartbeat from "../../components/session-heartbeat.js";
import ConsentForm from "./consent-form.js";
import ConsentHistory from "./consent-history.js";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Persetujuan Pengguna | Focura",
  description: "Persetujuan penggunaan aplikasi dan pelindungan data pribadi di Focura.",
};

export default async function PersetujuanPage({ searchParams }) {
  const session = process.env.NEXTAUTH_SECRET ? await getServerSession(createAuthOptions()) : null;
  const user = session?.user;
  if (!user) redirect("/");
  if (user.mustChangePassword) redirect(getHomePath(user));
  if (!user.welcome_seen_at) redirect("/selamat-datang");

  const query = await searchParams;
  const viewHistory = query?.riwayat === "1";

  if (hasValidConsent(user)) {
    if (!viewHistory) redirect(getNextOnboardingStep(user));
    const { consents } = await focura.listConsents({ actor: user });
    const returnTo = safeReturnPath(query?.kembali, getHomePath(user));
    return <><SessionHeartbeat /><ConsentHistory user={user} consents={consents} returnTo={returnTo} /></>;
  }

  return <>
    <SessionHeartbeat />
    <ConsentForm
      user={user}
      currentVersion={CONSENT_VERSION}
      previousVersion={user.latest_consent?.consent_version || null}
    />
  </>;
}
