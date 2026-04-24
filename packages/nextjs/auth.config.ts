import type { NextAuthConfig } from "next-auth";

/**
 * Edge-compatible auth config — no Node.js imports (no mongodb, no bcrypt).
 * Used by proxy.ts (middleware). Full auth.ts extends this with the adapter + provider.
 */
export const authConfig: NextAuthConfig = {
  pages: {
    signIn: "/auth/signin",
  },
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user;
      const isProtected =
        nextUrl.pathname.startsWith("/intake") ||
        nextUrl.pathname.startsWith("/run") ||
        nextUrl.pathname.startsWith("/runs");
      if (isProtected && !isLoggedIn) {
        const url = new URL("/auth/signin", nextUrl.origin);
        url.searchParams.set("callbackUrl", nextUrl.pathname);
        return Response.redirect(url);
      }
      return true;
    },
  },
  providers: [],
};
