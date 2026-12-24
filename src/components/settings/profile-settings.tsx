"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeCheck, Camera, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { Button, Field, Input, Select, UserAvatar } from "@/components/ui";
import { US_STATES } from "@/lib/geo";

type P = { id: string; display_name: string; handle: string | null; bio: string | null; city: string | null; region: string | null; postal_code: string | null; avatar_url: string | null; verification_status: string };

const V: Record<string, [string, string]> = {
  unverified: ["Not verified yet", "A person on our team checks your account. Verified sellers get a badge buyers' agents can see."],
  pending: ["Verification requested", "Someone on our team is looking at it."],
  verified: ["Verified", "Your profile and listings carry the badge."],
  rejected: ["We couldn't verify you", "You can ask again once you've completed a few deals."],
};

/** Square-crops and shrinks a photo to 512px JPEG. Re-encoding also drops EXIF data such as GPS location. */
async function toAvatar(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const out = 512;
  const c = document.createElement("canvas"); c.width = out; c.height = out;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't read that image"))), "image/jpeg", 0.88));
}

export function ProfileSettings({ profile }: { profile: P }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [avatar, setAvatar] = useState(profile.avatar_url);
  const [uploading, setUploading] = useState(false);
  const [f, setF] = useState({ name: profile.display_name, handle: profile.handle ?? "", bio: profile.bio ?? "", city: profile.city ?? "", region: profile.region ?? "CA", zip: profile.postal_code ?? "" });
  const [busy, setBusy] = useState(false);

  const [asking, setAsking] = useState(false);

  async function upload(picked: File) {
    if (!/^image\//.test(picked.type)) return toast.error("Choose a photo.");
    setUploading(true);
    try {
      const blob = await toAvatar(picked);
      const { path, token } = await api<{ path: string; token: string }>("/api/uploads", { body: { contentType: "image/jpeg", size: blob.size } });
      const { error } = await supabaseBrowser().storage.from("media").uploadToSignedUrl(path, token, blob, { contentType: "image/jpeg" });
      if (error) throw error;
      await api("/api/profile", { method: "PATCH", body: { avatarPath: path } });
      setAvatar(`/api/media/${path}`); toast.success("Photo updated"); router.refresh();
    } catch (e) { if (!(e as { status?: number }).status) toast.error((e as Error).message || "Upload failed"); }
    finally { setUploading(false); if (file.current) file.current.value = ""; }
  }
  async function removePhoto() { await api("/api/profile", { method: "PATCH", body: { avatarPath: null } }); setAvatar(null); toast.success("Photo removed"); router.refresh(); }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const body: Record<string, unknown> = { displayName: f.name, bio: f.bio, city: f.city || null, postalCode: f.zip || null };
      if (f.handle && f.handle !== profile.handle) body.handle = f.handle;
      if (f.region !== profile.region) body.region = f.region;
      await api("/api/profile", { method: "PATCH", body });
      toast.success("Profile saved"); router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-5">
        <button type="button" onClick={() => file.current?.click()} className="group relative rounded-full" aria-label="Change profile photo">
          <UserAvatar name={f.name} src={avatar} size={96} className="text-[36px]" />
          <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{uploading ? <span className="size-5 animate-spin rounded-full border-2 border-white border-t-transparent" /> : <Camera className="size-6" />}</span>
        </button>
        <div className="space-y-2">
          <p className="text-[15px] font-semibold">Profile photo</p>
          <p className="text-[13px] text-muted">Buyers and sellers see this next to your listings.</p>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="secondary" loading={uploading} onClick={() => file.current?.click()}>{avatar ? "Change photo" : "Add photo"}</Button>
            {avatar && <Button type="button" size="sm" variant="ghost" onClick={removePhoto}><Trash2 className="size-3.5" />Remove</Button>}
          </div>
        </div>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; if (x) void upload(x); }} />
        <Link href={`/profile/${profile.handle ?? profile.id}`} className="ml-auto text-[15px] font-bold"><span className="meet-line">View your public profile</span></Link>
      </div>

      <div className="flex flex-wrap items-center gap-4 rounded-[22px] bg-surface p-5">
        <BadgeCheck className={profile.verification_status === "verified" ? "size-8 fill-bid text-white" : "size-8 text-faint"} strokeWidth={2.2} />
        <div className="min-w-0 flex-1 basis-[220px]"><p className="text-[17px] font-bold">{V[profile.verification_status]?.[0] ?? V.unverified[0]}</p><p className="text-[14px] text-ink-2">{V[profile.verification_status]?.[1] ?? V.unverified[1]}</p></div>
        {["unverified", "rejected"].includes(profile.verification_status) && <Button size="sm" loading={asking} onClick={async () => { setAsking(true); try { await api("/api/verification", { body: {} }); toast.success("Request sent"); router.refresh(); } catch { /* the toast says why */ } finally { setAsking(false); } }}>Request verification</Button>}
      </div>

      <form onSubmit={save} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={60} autoComplete="name" /></Field>
          <Field label="Username" hint="Your profile link. Letters, numbers, dots, underscores.">
            <div className="relative"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] text-muted">@</span>
              <Input value={f.handle} onChange={(e) => setF({ ...f, handle: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 24) })} minLength={3} className="pl-7" autoComplete="off" /></div>
          </Field>
        </div>
        <Field label="About you" hint={`${f.bio.length}/300. Shown on your profile.`}>
          <textarea value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value.slice(0, 300) })} rows={3} placeholder="Collector of film cameras. Quick to reply, happy to meet near downtown."
            className="w-full resize-none rounded-[10px] border-2 border-line-2 bg-paper px-3 py-2.5 text-[15px] font-medium placeholder:text-faint focus:border-ink focus:outline-none" />
        </Field>
        <div className="grid grid-cols-[1fr_90px_110px] gap-3">
          <Field label="City"><Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} autoComplete="address-level2" /></Field>
          <Field label="State"><Select value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}>{US_STATES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          <Field label="ZIP"><Input value={f.zip} onChange={(e) => setF({ ...f, zip: e.target.value.replace(/\D/g, "").slice(0, 5) })} inputMode="numeric" className="num" autoComplete="postal-code" /></Field>
        </div>
        <p className="text-[13px] text-muted">Your profile shows your city and state only. Your ZIP is used for distances and is never shown.</p>
        <Button type="submit" loading={busy}>Save profile</Button>
      </form>
    </div>
  );
}
