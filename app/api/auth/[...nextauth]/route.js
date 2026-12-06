import NextAuth from "next-auth";
import { createAuthOptions } from "../../../../server/auth.js";

const nextAuth = typeof NextAuth === "function" ? NextAuth : NextAuth.default;

function auth(request, context) {
  if (!process.env.NEXTAUTH_SECRET) {
    return Response.json({ error: "Konfigurasi autentikasi belum tersedia." }, { status: 503 });
  }
  return nextAuth(request, context, createAuthOptions());
}

export { auth as GET, auth as POST };
