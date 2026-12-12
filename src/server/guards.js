import { hasValidConsent } from "../constants/consent.js";
import { getHomePath, getNextOnboardingStep, ONBOARDING_ROUTES } from "../constants/onboarding.js";

/**
 * Guard halaman sisi server untuk urutan onboarding (selamat datang -> persetujuan -> tutorial -> beranda)
 * serta pembatasan akses workspace berdasarkan peran (F-02, F-08).
 * Mengembalikan path redirect jika akses harus diarahkan, atau null jika boleh dirender.
 */
export function getPageGuardRedirect(user, { workspace, section, adminLogin = false, page } = {}) {
  if (!user) return workspace ? "/" : null;
  const wrongWorkspace = (workspace === "admin" && user.role !== "admin") ||
    (workspace === "bk" && user.role === "student");
  if (user.mustChangePassword) {
    return page || wrongWorkspace ? getHomePath(user) : null;
  }
  if (!user.welcome_seen_at) {
    return ONBOARDING_ROUTES.welcome;
  }
  if (!hasValidConsent(user)) {
    return ONBOARDING_ROUTES.consent;
  }
  if (adminLogin) {
    const nextStep = getNextOnboardingStep(user);
    return nextStep === ONBOARDING_ROUTES.tutorial ? getHomePath(user) : nextStep;
  }
  if (wrongWorkspace) {
    return getHomePath(user);
  }
  if (!workspace && !page && user.role !== "student") {
    return getHomePath(user);
  }
  return null;
}
