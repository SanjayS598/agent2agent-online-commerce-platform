import { describe, expect, it } from "vitest";
import { IDEMPOTENCY_KEY, approvalKey, transactionKey } from "@/lib/idempotency";

const id = "24ac11d4-c8cd-41a9-8f80-b17344f7a838";

describe("idempotency keys", () => {
  it("accepts every key our own buttons send", () => {
    expect(approvalKey(id, "approve")).toMatch(IDEMPOTENCY_KEY);
    expect(approvalKey(id, "reject")).toMatch(IDEMPOTENCY_KEY);
    for (const action of ["confirm_handover", "confirm_receipt", "propose_pickup", "answer_pickup", "request_return", "dispute", "review"]) expect(transactionKey(id, { action })).toMatch(IDEMPOTENCY_KEY);
    expect(crypto.randomUUID()).toMatch(IDEMPOTENCY_KEY);
  });
  it("refuses short keys, spaces and very long keys", () => {
    for (const k of ["abc", "has a space in it", "x".repeat(161)]) expect(k).not.toMatch(IDEMPOTENCY_KEY);
  });
});
