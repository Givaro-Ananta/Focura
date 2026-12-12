import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { getHomePath, getNextOnboardingStep, ONBOARDING_ROUTES } from "../../constants/onboarding.js";
import { createAuthOptions, focura } from "../../server/auth.js";
import ProfileView from "./profile-view.js";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Profil | Focura",
  description: "Informasi akun, pengaturan password, panduan tutorial, dan persetujuan pengguna di Focura.",
};

async function loadProfileDetails(user) {
  if (typeof focura.profile === "function") {
    return focura.profile({ actor: user });
  }
  // Fallback aman bila server dev sudah berjalan sebelum metode focura.profile ditambahkan (cache globalThis HMR).
  if (user.role === "student" && typeof focura.learning === "function") {
    const learning = await focura.learning({ actor: user });
    const timer = learning?.data?.timer || null;
    return {
      schoolName: "",
      kelas: learning?.kelas || "Belum memiliki kelas",
      activeTimer: timer ? {
        durationMinutes: timer.durationMinutes,
        deadline: timer.deadline,
        remainingMs: timer.remainingMs,
        serverNow: timer.serverNow,
      } : null,
    };
  }
  return { schoolName: "", kelas: "", activeTimer: null };
}

export default async function ProfilPage() {
  const session = process.env.NEXTAUTH_SECRET ? await getServerSession(createAuthOptions()) : null;
  const user = session?.user;
  if (!user) redirect("/");
  if (user.mustChangePassword) redirect(getHomePath(user));

  const nextStep = getNextOnboardingStep(user);
  if (nextStep === ONBOARDING_ROUTES.welcome || nextStep === ONBOARDING_ROUTES.consent) {
    redirect(nextStep);
  }

  const details = await loadProfileDetails(user);
  return (
    <ProfileView
      user={user}
      kelas={details.kelas}
      schoolName={details.schoolName}
      activeTimer={details.activeTimer}
      homePath={getHomePath(user)}
    />
  );
}
