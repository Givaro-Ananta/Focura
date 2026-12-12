import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { getHomePath, getNextOnboardingStep } from "../../constants/onboarding.js";
import { createAuthOptions } from "../../server/auth.js";
import SessionHeartbeat from "../../components/session-heartbeat.js";
import WelcomeCard from "./welcome-card.js";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Selamat Datang | Focura",
  description: "Pengenalan singkat ruang fokus dan layanan bimbingan belajar Focura.",
};

export default async function SelamatDatangPage() {
  const session = process.env.NEXTAUTH_SECRET ? await getServerSession(createAuthOptions()) : null;
  const user = session?.user;
  if (!user) redirect("/");
  if (user.mustChangePassword) redirect(getHomePath(user));
  if (user.welcome_seen_at) redirect(getNextOnboardingStep(user));

  return <><SessionHeartbeat /><WelcomeCard user={user} /></>;
}
