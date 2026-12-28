import { generateDummyPassword } from "./db/utils";

export const isProductionEnvironment = process.env.NODE_ENV === "production";
export const isDevelopmentEnvironment = process.env.NODE_ENV === "development";
// Match Auth.js on explicitly configured HTTP loopback development servers,
// including a local "next start" used to verify the production bundle.
const authOrigin = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? "";
export const secureSessionCookie =
  !isDevelopmentEnvironment &&
  !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/?$/u.test(
    authOrigin
  );

export const isTestEnvironment = Boolean(
  process.env.PLAYWRIGHT_TEST_BASE_URL ||
    process.env.PLAYWRIGHT ||
    process.env.CI_PLAYWRIGHT
);

export const guestRegex = /^guest-(?:\d+|[a-f0-9-]{36})$/;
export const guestProbeCookie = "terra-guest-probe";

export const DUMMY_PASSWORD = generateDummyPassword();
