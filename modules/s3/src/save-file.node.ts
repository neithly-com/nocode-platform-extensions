import { field, node } from "@neithly-com/sdk";
import { z } from "zod";

import type { S3Settings } from "./address";
import { filePath } from "./file-path";
import { save } from "./store";

export default node(
  "Save a file",
  {
    description: "Writes a text file in the bucket, over the one that has this path.",
    category: "storage",
    icon: "upload",
    input: { path: field("Path", filePath), content: field("Text", z.string()) },
  },
  async ({ input, settings }) => {
    await save(settings as S3Settings, input.path, input.content);
    return { path: input.path };
  },
);
