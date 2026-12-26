/** The settings of the extension, each read when it is used: a variable left out fails there. */
export type S3Settings = {
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
};

/** The types a browser is told, so that a link shows a picture or a PDF instead of saving it. */
const TYPES: Readonly<Record<string, string>> = {
  csv: "text/csv; charset=utf-8",
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  json: "application/json",
  pdf: "application/pdf",
  png: "image/png",
  txt: "text/plain; charset=utf-8",
  webp: "image/webp",
};

/** No page nor SVG among them: opened from a link, one would run its scripts. */
export const contentTypeOf = (path: string) =>
  TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

/**
 * The path of a file typed in a workflow. `..` or an empty part would be rewritten by the address,
 * and name another file than the one typed, or another bucket.
 */
export const isFilePath = (path: string) =>
  path.length <= 500 &&
  // oxlint-disable-next-line no-control-regex -- what a path may not hold
  !/[\\\u0000-\u001f]/.test(path) &&
  path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

/**
 * The address of a file. AWS is asked by the name of the bucket in the host; another service, and a
 * bucket whose dots its certificate does not cover, by its name in the path.
 */
export function addressOf(path: string, { bucket, region, endpoint }: S3Settings) {
  const key = path.split("/").map(encodeURIComponent).join("/");
  if (endpoint !== "")
    return `${endpoint.replace(/\/+$/, "")}/${encodeURIComponent(bucket)}/${key}`;
  return bucket.includes(".")
    ? `https://s3.${region}.amazonaws.com/${bucket}/${key}`
    : `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
}

/** The code of an error of S3 (`NoSuchKey`): the rest of its answer may repeat the key used. */
export const errorCodeOf = (body: string) => /<Code>([A-Za-z0-9]{1,60})<\/Code>/.exec(body)?.[1];
