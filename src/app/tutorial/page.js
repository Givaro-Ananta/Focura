import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { hasValidConsent } from "../../constants/consent.js";
import { getHomePath, isTutorialPending, safeReturnPath } from "../../constants/onboarding.js";
import { getTourStepsForUser } from "../../constants/tour-steps.js";
import { createAuthOptions } from "../../server/auth.js";
import LaunchTour from "./launch-tour.js";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Tutorial | Focura",
  description: "Memulai tur interaktif fitur ruang belajar Focura.",
};

export default async function TutorialPage({ searchParams }) {
  const session = process.env.NEXTAUTH_SECRET ? await getServerSession(createAuthOptions()) : null;
  const user = session?.user;
  if (!user) redirect("/");
  if (user.mustChangePassword) redirect(getHomePath(user));
  if (!user.welcome_seen_at) redirect("/selamat-datang");
  if (!isTutorialPending(user) && !hasValidConsent(user)) redirect("/persetujuan");

  const steps = getTourStepsForUser(user);
  if (!steps.length) redirect(hasValidConsent(user) ? getHomePath(user) : "/persetujuan");

  const query = await searchParams;
  const fromSidebar = query?.sumber === "sidebar";
  const returnTo = fromSidebar ? safeReturnPath(query?.kembali, getHomePath(user)) : null;

  return <LaunchTour user={user} targetRoute={steps[0].route} fromSidebar={fromSidebar} returnTo={returnTo} />;
}
