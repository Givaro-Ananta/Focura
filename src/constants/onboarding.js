import { CONSENT_VERSION, hasValidConsent } from "./consent.js";
import { getTourStepsForUser } from "./tour-steps.js";

export const ONBOARDING_ROUTES = {
  welcome: "/selamat-datang",
  tutorial: "/tutorial",
  consent: "/persetujuan",
};

export function getHomePath(user) {
  if (user?.role === "admin") return "/admin";
  if (user?.role === "bk") return "/bk";
  return "/";
}

export function isTutorialPending(user, routes = ONBOARDING_ROUTES) {
  if (!user || !routes.tutorial) return false;
  return getTourStepsForUser(user).length > 0 && !user.tutorial_completed_at && !user.tutorial_hidden;
}

export function getNextOnboardingStep(user, routes = ONBOARDING_ROUTES, consentVersion = CONSENT_VERSION) {
  if (!user) return "/";
  if (!user.welcome_seen_at) return routes.welcome;
  if (isTutorialPending(user, routes)) return routes.tutorial;
  if (routes.consent && !hasValidConsent(user, consentVersion)) return routes.consent;
  return getHomePath(user);
}

export function safeReturnPath(value, fallback = "/") {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  return trimmed;
}
