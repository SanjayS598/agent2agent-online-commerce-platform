/** An error with an HTTP status and a stable code. Lives apart from the request layer so the worker can use it too. */
export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const conflict = (message: string, code = "conflict") => new HttpError(409, code, message);
