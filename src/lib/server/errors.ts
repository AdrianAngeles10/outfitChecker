import type { ErrorCode } from "../types";

export class LinkError extends Error {
  constructor(public code: ErrorCode, detail?: string) {
    super(detail ?? code);
  }
}
