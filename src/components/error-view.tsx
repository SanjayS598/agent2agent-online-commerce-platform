"use client";
import { useEffect } from "react";
import { Trouble } from "./trouble";
import { Button } from "./ui";

export function ErrorView({ error, retry, inApp }: { error: Error & { digest?: string }; retry: () => void; inApp?: boolean }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <Trouble inApp={inApp} kind="broken" title="Something broke on our side" body="This page didn't load. Your deals and limits haven't changed. Try again, and if it keeps happening, come back in a few minutes.">
      <Button size="lg" onClick={() => retry()}>Try again</Button>
      <Button size="lg" variant="secondary" href={inApp ? "/home" : "/"}>Go home</Button>
      {error.digest && <p className="num w-full pt-3 text-[13.5px] text-ink-2">Error code {error.digest}</p>}
    </Trouble>
  );
}
