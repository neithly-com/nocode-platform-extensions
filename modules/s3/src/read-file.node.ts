import { field, node } from "@neithly-com/sdk";

import type { S3Settings } from "./address";
import { filePath } from "./file-path";
import { read } from "./store";

export default node(
  "Read a file",
  {
    description: "Reads a text file of the bucket; found is false when there is none.",
    category: "storage",
    icon: "file-text",
    input: { path: field("Path", filePath) },
  },
  async ({ input, settings }) => {
    const bytes = await read(settings as S3Settings, input.path);
    return {
      found: bytes !== null,
      content: bytes === null ? "" : new TextDecoder().decode(bytes),
    };
  },
);
