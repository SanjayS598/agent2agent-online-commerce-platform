/** What an `Idempotency-Key` header may look like. Our own buttons send composite keys such as `<id>:approve`, so colons are allowed. */
export const IDEMPOTENCY_KEY = /^[\w:-]{8,160}$/;

export const approvalKey = (approvalId: string, decision: string) => `${approvalId}:${decision}`;
export const transactionKey = (id: string, body: Record<string, unknown>) => `${id}:${body.action}:${JSON.stringify(body).length}:${Date.now() >> 12}`;
