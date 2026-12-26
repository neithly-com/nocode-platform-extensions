/** The settings of the extension, each read when it is used: a variable left out fails there. */
export type SmtpSettings = {
  host: string;
  port: number;
  security: string;
  user: string;
  password: string;
  from: string;
};

/** How long the server has to take the connection, greet and answer, in milliseconds. */
const TIMEOUT = 20_000;

/** What nodemailer connects with. `starttls` refuses a server that offers no encryption. */
export function transportOptions(settings: SmtpSettings) {
  const { host, port, security } = settings;
  if (security !== "starttls" && security !== "tls" && security !== "none") {
    throw new Error("SMTP_SECURITY is starttls, tls or none");
  }
  // The password is not read without a user: a server with no sign-in needs none.
  const user = settings.user;
  return {
    host,
    port,
    secure: security === "tls",
    requireTLS: security === "starttls",
    ignoreTLS: security === "none",
    ...(user === "" ? {} : { auth: { user, pass: settings.password } }),
    connectionTimeout: TIMEOUT,
    greetingTimeout: TIMEOUT,
    socketTimeout: TIMEOUT,
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

/**
 * What is said of a failed send: the codes only. The words of the server may repeat an address or
 * what was sent, and end up in the log of the application.
 */
export function sendError(thrown: unknown) {
  const { code, responseCode } = (thrown ?? {}) as { code?: unknown; responseCode?: unknown };
  const said = [code, responseCode].filter(
    (each) => typeof each === "string" || typeof each === "number",
  );
  return Object.assign(
    new Error(
      `The SMTP server did not take the e-mail${said.length ? ` (${said.join(" ")})` : ""}`,
    ),
    typeof code === "string" ? { code } : {},
  );
}
