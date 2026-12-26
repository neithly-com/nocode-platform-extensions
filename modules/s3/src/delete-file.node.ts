import { field, node } from "@neithly-com/sdk";

import type { S3Settings } from "./address";
import { filePath } from "./file-path";
import { remove } from "./store";

export default node(
  "Delete a file",
  {
    description: "Removes a file of the bucket; nothing happens when there is none.",
    category: "storage",
    icon: "trash-2",
    input: { path: field("Path", filePath) },
  },
  async ({ input, settings }) => {
    await remove(settings as S3Settings, input.path);
    return { path: input.path };
  },
);
