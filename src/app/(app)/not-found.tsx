import { Trouble } from "@/components/trouble";
import { Button } from "@/components/ui";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <Trouble inApp kind="404" title="We can't find that" body="It may have been removed, or it belongs to another account.">
      <Button href="/home" size="lg">Go home</Button><Button href="/marketplace" size="lg" variant="secondary">Browse the marketplace</Button>
    </Trouble>
  );
}
