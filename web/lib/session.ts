import "server-only";
import { cookies } from "next/headers";

export const COOKIE = "otm_sid";

export async function getSid() {
  return (await cookies()).get(COOKIE)?.value || "";
}

export async function setSid(sid: string) {
  (await cookies()).set(COOKIE, sid, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false",
    path: "/", maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSid() {
  (await cookies()).delete(COOKIE);
}
