import assert from "node:assert/strict";
import { test } from "node:test";

import { sendError, transportOptions } from "./transport.ts";

const settings = {
  host: "smtp.example.com",
  port: 587,
  security: "starttls",
  user: "",
  password: "correct horse battery",
  from: "shop@example.com",
};

test("requires encryption unless none is asked for", () => {
  assert.equal(transportOptions(settings).requireTLS, true);
  assert.equal(transportOptions(settings).secure, false);
  assert.equal(transportOptions({ ...settings, security: "tls", port: 465 }).secure, true);
  assert.equal(transportOptions({ ...settings, security: "none" }).ignoreTLS, true);
});

test("refuses an encryption it does not know, rather than sending in clear", () => {
  assert.throws(() => transportOptions({ ...settings, security: "ssl" }), /SMTP_SECURITY/);
});

test("signs in only when a user is given, and reads no password otherwise", () => {
  const open = {
    ...settings,
    get password(): string {
      throw new Error("SMTP_PASSWORD is missing");
    },
  };
  assert.equal("auth" in transportOptions(open), false);
  assert.deepEqual((transportOptions({ ...settings, user: "shop" }) as { auth: unknown }).auth, {
    user: "shop",
    pass: "correct horse battery",
  });
});

test("says the codes of a failed send, never the words of the server", () => {
  const thrown = Object.assign(new Error("535 bad password hunter2 for ada@example.com"), {
    code: "EAUTH",
    responseCode: 535,
  });
  assert.equal(sendError(thrown).message, "The SMTP server did not take the e-mail (EAUTH 535)");
});
