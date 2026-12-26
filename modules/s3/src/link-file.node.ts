import { field, node } from "@neithly-com/sdk";
import { z } from "zod";

import type { S3Settings } from "./address";
import { filePath } from "./file-path";
import { link } from "./store";

export default node(
  "Link to a file",
  {
    description: "An address anyone can open for a time, with no key.",
    category: "storage",
    icon: "link",
    input: {
      path: field("Path", filePath),
      // Seven days at most: what a signed address allows.
      minutes: field("Minutes it works", z.number().int().min(1).max(10_080).default(60)),
    },
  },
  async ({ input, settings }) => ({
    url: await link(settings as S3Settings, input.path, input.minutes * 60),
  }),
);
