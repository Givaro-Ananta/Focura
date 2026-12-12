import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { getHomePath } from "../../constants/onboarding.js";
import { createAuthOptions, focura } from "../../server/auth.js";
import { getPageGuardRedirect } from "../../server/guards.js";
import FocusThemeSeed from "../../components/focus-theme-seed.js";
import SessionHeartbeat from "../../components/session-heartbeat.js";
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
  const guardRedirect = getPageGuardRedirect(user, { page: "profil" });
  if (guardRedirect) redirect(guardRedirect);

  const details = await loadProfileDetails(user);
  return <>
    <FocusThemeSeed timer={user.role === "student" ? details.activeTimer : null} />
    <SessionHeartbeat />
    <ProfileView
      user={user}
      kelas={details.kelas}
      schoolName={details.schoolName}
      activeTimer={details.activeTimer}
      homePath={getHomePath(user)}
    />
  </>;
}
