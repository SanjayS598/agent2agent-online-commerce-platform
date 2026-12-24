/** Re-mounts on every page change, so the two sides cross and meet at the top each time. */
export default function Template({ children }: { children: React.ReactNode }) {
  return (<><span className="route-l" aria-hidden /><span className="route-r" aria-hidden />{children}</>);
}
