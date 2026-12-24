import { MarkLoader } from "@/components/motion";
export default function Loading() {
  return <div className="grid min-h-[60dvh] place-items-center" aria-busy="true"><MarkLoader size={72} /></div>;
}
