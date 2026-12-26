import { files } from "@neithly-com/sdk";

import type { S3Settings } from "./address";
import * as store from "./store";

/** Keeps the files of the project, once S3 is chosen to answer them. */
export default files.answer({
  save: ({ path, content }, { settings }) => store.save(settings as S3Settings, path, content),
  read: ({ path }, { settings }) => store.read(settings as S3Settings, path),
  link: ({ path, seconds }, { settings }) => store.link(settings as S3Settings, path, seconds),
  remove: ({ path }, { settings }) => store.remove(settings as S3Settings, path),
});
