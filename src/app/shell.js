import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Script from "next/script";
import { getPageGuardRedirect } from "../server/guards.js";
import { createAuthOptions, focura } from "../server/auth.js";
import { demoEnabled } from "../server/demo.js";
import FocusThemeSeed from "../components/focus-theme-seed.js";
import SessionHeartbeat from "../components/session-heartbeat.js";
import Initialize from "./initialize.js";

export default async function FocuraShell({ workspace, section, adminLogin = false }) {
  const session = process.env.NEXTAUTH_SECRET ? await getServerSession(createAuthOptions()) : null;
  const user = session?.user;
  const guardRedirect = getPageGuardRedirect(user, { workspace, section, adminLogin });
  if (guardRedirect) redirect(guardRedirect);
  const oauthTesting = process.env.NODE_ENV !== "production" && !demoEnabled && !["0", "false", "production"].includes(
    String(process.env.FOCURA_OAUTH_TESTING ?? "1").trim().toLowerCase(),
  );
  const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const studentPreview = workspace === "admin" && section === "pratinjau-siswa";
  const studentWorkspace = user?.role === "student" && !user.mustChangePassword && !workspace && !adminLogin;
  const [template, studentProfile] = await Promise.all([
    readFile(join(process.cwd(), "src", "templates", "index.html"), "utf8"),
    studentWorkspace ? focura.profile({ actor: user }).catch(() => null) : null,
  ]);
  const [login, student, monitor, shared] = template.split("<body>")[1].split("</body>")[0]
    .split(/<!-- workspace:(?:student|monitor|shared) -->/);
  return <>
    <FocusThemeSeed timer={studentProfile?.activeTimer} />
    {user && <SessionHeartbeat />}
    <div id="focura" data-demo={demoEnabled || undefined} data-oauth-testing={oauthTesting || undefined}
      data-google-configured={googleConfigured || undefined} data-admin-login={adminLogin || undefined}
      data-workspace={workspace} data-section={section}
      dangerouslySetInnerHTML={{ __html: login + (adminLogin ? "" : studentPreview || !workspace ? student : monitor) + shared }} />
    <div id="workspace-loading" className="workspace-loading" role="status" aria-live="polite">
      <div className="workspace-loading-group">
        <img src="/assets/svg/logo-focura.svg" alt="" width="56" height="56" />
        <p id="workspace-loading-text">Memuat Focura...</p>
      </div>
      <span className="loading-spinner" aria-hidden="true"></span>
      <button id="workspace-loading-reload" type="button" className="btn btn-outline workspace-loading-reload" hidden>Muat ulang</button>
    </div>
    {(!adminLogin && (!workspace || studentPreview || section === "siswa" || section === "database")) &&
      <Script src="/assets/vendor/sheetjs" strategy="lazyOnload"
        integrity="sha384-gx12pQMMYnabkTgbCHqqrT65RwDnXI/f/dU2H9JUmT0KUeiMF5bf+yroQBmX0Nuk" crossOrigin="anonymous" />}
    <Initialize workspace={workspace} section={section} />
  </>;
}
