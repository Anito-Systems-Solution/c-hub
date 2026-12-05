// The one registry of CHUB_E_* codes (verification.md §4). Each later Ticket adds its own codes here.
export interface ErrorEntry {
  readonly httpStatus: number;
  readonly message: string;
  readonly hint: string;
}

export const errorRegistry = {
  CHUB_E_INTERNAL: {
    httpStatus: 500,
    message: "Something went wrong inside chub.",
    hint: "Try again. If it keeps happening, report it with the correlation id.",
  },
  CHUB_E_VALIDATION: {
    httpStatus: 400,
    message: "The request isn't valid.",
    hint: "Check the fields named in the details, then send it again.",
  },
} as const satisfies Record<string, ErrorEntry>;

export type ChubErrorCode = keyof typeof errorRegistry;
