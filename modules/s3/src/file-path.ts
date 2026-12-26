import { z } from "zod";

import { isFilePath } from "./address";

/** The path typed in a step of a workflow. */
export const filePath = z
  .string()
  .refine(isFilePath, "a path such as receipts/42.txt, with no .. in it");
