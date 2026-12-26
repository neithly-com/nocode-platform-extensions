import { AwsClient } from "aws4fetch";

import { addressOf, contentTypeOf, errorCodeOf, type S3Settings } from "./address";

/** How long one request may take, in milliseconds. */
const TIMEOUT = 30_000;

const clientOf = ({ accessKeyId, secretAccessKey, region }: S3Settings) =>
  // A request that fails for a moment is tried again, not ten times as by default.
  new AwsClient({ accessKeyId, secretAccessKey, region, service: "s3", retries: 2 });

async function call(settings: S3Settings, path: string, init: RequestInit) {
  const response = await clientOf(settings).fetch(addressOf(path, settings), {
    ...init,
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (response.ok) return response;
  const code = errorCodeOf(await response.text());
  // A missing file is for the caller to say; a missing bucket is a mistake of the settings.
  if (code === "NoSuchKey") return null;
  const said = code === undefined ? `${response.status}` : `${response.status} ${code}`;
  throw Object.assign(new Error(`The storage refused the request (${said})`), {
    ...(code === undefined ? {} : { code }),
  });
}

export async function save(settings: S3Settings, path: string, content: Uint8Array | string) {
  const written = await call(settings, path, {
    method: "PUT",
    // `fetch` takes both; the types of Node, without those of the DOM, name neither as `BodyInit`.
    body: content as NonNullable<RequestInit["body"]>,
    headers: { "content-type": contentTypeOf(path) },
  });
  if (written === null) throw new Error("The storage did not keep the file (404 NoSuchKey)");
}

/** The bytes of a file, `null` when there is none. */
export async function read(settings: S3Settings, path: string) {
  const found = await call(settings, path, { method: "GET" });
  return found === null ? null : new Uint8Array(await found.arrayBuffer());
}

/** Done as well when there is no such file. */
export async function remove(settings: S3Settings, path: string) {
  await call(settings, path, { method: "DELETE" });
}

/** A signed address: whoever has it opens the file for `seconds`, with no key. */
export async function link(settings: S3Settings, path: string, seconds: number) {
  const address = new URL(addressOf(path, settings));
  address.searchParams.set("X-Amz-Expires", String(seconds));
  const signed = await clientOf(settings).sign(address.toString(), { aws: { signQuery: true } });
  return signed.url;
}
