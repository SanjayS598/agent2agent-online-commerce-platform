import { NextResponse } from "next/server";
import { route } from "@/lib/server/http";
import { exportAccount } from "@/lib/domain/account";

export const GET = route({ rate: [3, 3600] }, async ({ userId }) => {
  const data = await exportAccount(userId);
  return new NextResponse(JSON.stringify(data, null, 2), { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="concordly-export-${new Date().toISOString().slice(0, 10)}.json"`, "cache-control": "no-store" } });
});
