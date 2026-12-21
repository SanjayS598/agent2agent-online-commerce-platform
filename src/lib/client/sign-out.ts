/** Ends the session server-side, then does a full page load so no signed-in UI or cache survives. */
export async function signOut() {
  try { await fetch("/auth/signout", { method: "POST", credentials: "same-origin", redirect: "manual" }); } finally { window.location.assign("/login"); }
}
