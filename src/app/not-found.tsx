import { Trouble } from "@/components/trouble";
import { Button } from "@/components/ui";
import { getSessionUser } from "@/lib/server/auth";

export const metadata = { title: "Page not found" };

export default async function NotFound() {
  const user = await getSessionUser().catch(() => null);
  return (
    <Trouble kind="404" title="This page doesn't exist" body="The link may be old, or the address may have a typo.">
      <Button href={user ? "/home" : "/"} size="lg">{user ? "Go home" : "Go to the front page"}</Button>
      {user && <Button href="/marketplace" size="lg" variant="secondary">Browse the marketplace</Button>}
    </Trouble>
  );
}
