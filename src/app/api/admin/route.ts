import { z } from "zod";
import { route, zText, forbidden, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { resolveDispute, refundReturn } from "@/lib/domain/transactions";
import { emergencyStop } from "@/lib/domain/account";
import { decideVerification, resolveReport } from "@/lib/domain/trust";
import { notify } from "@/lib/domain/activity";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("resolve_dispute"), disputeId: z.string().uuid(), outcome: z.enum(["resolved_buyer", "resolved_seller"]), resolution: zText(1000).min(10) }),
  z.object({ action: z.literal("review_dispute"), disputeId: z.string().uuid() }),
  z.object({ action: z.literal("takedown_listing"), listingId: z.string().uuid(), reason: zText(300).min(3) }),
  z.object({ action: z.literal("restore_listing"), listingId: z.string().uuid() }),
  z.object({ action: z.literal("suspend_user"), userId: z.string().uuid(), reason: zText(300).min(3) }),
  z.object({ action: z.literal("unsuspend_user"), userId: z.string().uuid() }),
  z.object({ action: z.literal("set_role"), userId: z.string().uuid(), role: z.enum(["user", "support", "admin"]) }),
  z.object({ action: z.literal("sign_out_user"), userId: z.string().uuid() }),
  z.object({ action: z.literal("set_flag"), key: z.string().max(60), enabled: z.boolean() }),
  z.object({ action: z.literal("add_term"), term: zText(60).min(2), reason: zText(200).min(3) }),
  z.object({ action: z.literal("remove_term"), id: z.string().uuid() }),
  z.object({ action: z.literal("refund_return"), returnId: z.string().uuid() }),
  z.object({ action: z.literal("resolve_report"), reportId: z.string().uuid(), outcome: z.enum(["actioned", "dismissed"]), resolution: zText(500).min(3) }),
  z.object({ action: z.literal("resolve_risk"), id: z.string().uuid(), outcome: z.enum(["cleared", "confirmed"]) }),
  z.object({ action: z.literal("decide_verification"), userId: z.string().uuid(), ok: z.boolean() }),
]);
const SUPPORT_ALLOWED = new Set(["resolve_dispute", "review_dispute", "takedown_listing", "restore_listing", "refund_return", "resolve_report", "resolve_risk"]);

/** Admin actions. Every mutation is written to admin_audit; role-based: support < admin. */
export const POST = route({ auth: "admin", rate: [60, 60], body: Body }, async ({ user, body }) => {
  const admin = user!;
  if (admin.role !== "admin" && !SUPPORT_ALLOWED.has(body.action)) throw forbidden("Admins only");
  const audit = (target_type: string, target_id: string, detail: object = {}) => db().from("admin_audit").insert({ admin_user_id: admin.id, action: body.action, target_type, target_id, detail });
  switch (body.action) {
    case "resolve_dispute": await resolveDispute(body.disputeId, admin.id, body.outcome, body.resolution); break; // audited inside
    case "review_dispute":
      await db().from("disputes").update({ status: "under_review", assigned_admin: admin.id }).eq("id", body.disputeId).in("status", ["open", "awaiting_response"]);
      await audit("dispute", body.disputeId); break;
    case "takedown_listing": {
      const { data: l } = await db().from("listings").update({ flagged: true, flag_reason: body.reason, status: "withdrawn" }).eq("id", body.listingId).in("status", ["active", "draft", "withdrawn"]).select("seller_user_id, title").maybeSingle();
      if (!l) throw notFound("Listing (or it's mid-transaction)");
      await db().from("negotiations").update({ status: "CANCELED", status_reason: "Listing removed by moderation" }).eq("listing_id", body.listingId).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]);
      await notify({ userId: l.seller_user_id, priority: "important", title: `Listing removed: ${l.title}`, body: body.reason, link: "/inventory" });
      await audit("listing", body.listingId, { reason: body.reason }); break;
    }
    case "restore_listing":
      await db().from("listings").update({ flagged: false, flag_reason: null }).eq("id", body.listingId);
      await audit("listing", body.listingId); break;
    case "suspend_user":
      if (body.userId === admin.id) throw forbidden("You can't suspend yourself.");
      { const { data: t } = await db().from("profiles").select("role").eq("id", body.userId).maybeSingle(); if (t?.role === "admin") throw forbidden("Admins can't be suspended."); }
      await emergencyStop(body.userId).catch(() => {});
      await db().from("profiles").update({ suspended_at: new Date().toISOString() }).eq("id", body.userId);
      await db().from("agents").update({ status: "suspended", pause_reason: body.reason }).eq("user_id", body.userId);
      await db().from("external_agent_credentials").update({ revoked_at: new Date().toISOString(), revoked_reason: "Account suspended" }).eq("user_id", body.userId).is("revoked_at", null);
      await db().from("listings").update({ status: "withdrawn" }).eq("seller_user_id", body.userId).eq("status", "active");
      await audit("user", body.userId, { reason: body.reason }); break;
    case "unsuspend_user":
      await db().from("profiles").update({ suspended_at: null }).eq("id", body.userId);
      await db().from("agents").update({ status: "paused", pause_reason: "Restored by an admin. Resume when you're ready." }).eq("user_id", body.userId);
      await audit("user", body.userId); break;
    case "set_role": {
      if (body.userId === admin.id) throw forbidden("You can't change your own role.");
      const { data: before } = await db().from("profiles").select("role").eq("id", body.userId).maybeSingle();
      if (!before) throw notFound("User");
      if (before.role === body.role) break;
      if (before.role === "admin") throw forbidden("Admins can't be demoted.");
      // The database refuses this too, so two admins acting at once can't get around it.
      const { data: changed } = await db().from("profiles").update({ role: body.role }).eq("id", body.userId).neq("role", "admin").select("id").maybeSingle();
      if (!changed) throw forbidden("Admins can't be demoted.");
      await notify({ userId: body.userId, priority: "important", title: body.role === "user" ? "Your staff access was removed" : `You now have ${body.role} access`, body: body.role === "admin" ? "You can manage users, listings, disputes and platform controls." : body.role === "support" ? "You can review disputes, returns and listings." : "Your account is a regular member account.", link: body.role === "user" ? "/home" : "/admin" });
      await audit("user", body.userId, { from: before.role, to: body.role }); break;
    }
    case "sign_out_user": {
      // Revoke every refresh token: existing sessions end within one access-token lifetime.
      await db().rpc("admin_sign_out_user", { target: body.userId });
      await audit("user", body.userId); break;
    }
    case "set_flag":
      await db().from("feature_flags").update({ enabled: body.enabled }).eq("key", body.key);
      await audit("flag", body.key, { enabled: body.enabled }); break;
    case "add_term": {
      const { data } = await db().from("prohibited_terms").insert({ term: body.term.toLowerCase(), reason: body.reason }).select("id").single();
      await audit("prohibited_term", data?.id ?? body.term, { term: body.term }); break;
    }
    case "remove_term":
      await db().from("prohibited_terms").delete().eq("id", body.id);
      await audit("prohibited_term", body.id); break;
    case "resolve_report": await resolveReport(body.reportId, admin.id, body.outcome, body.resolution); await audit("report", body.reportId, { outcome: body.outcome }); break;
    case "resolve_risk": await db().from("risk_flags").update({ status: body.outcome }).eq("id", body.id).eq("status", "open"); await audit("risk_flag", body.id, { outcome: body.outcome }); break;
    case "decide_verification": await decideVerification(body.userId, body.ok); await audit("user", body.userId, { verified: body.ok }); break;
    case "refund_return":
      await refundReturn(body.returnId, admin.id, true);
      await audit("return", body.returnId); break;
  }
  return { ok: true };
});
