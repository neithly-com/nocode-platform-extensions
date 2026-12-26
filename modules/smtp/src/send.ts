import { createTransport } from "nodemailer";

import { sendError, type SmtpSettings, transportOptions } from "./transport";

export type Email = { to: string; subject: string; text: string; html?: string | undefined };

/** Sends one e-mail, over a connection of its own: a change of the variables is taken at once. */
export async function send(email: Email, settings: SmtpSettings) {
  const transport = createTransport(transportOptions(settings));
  const { from } = settings;
  try {
    await transport.sendMail({ from, ...email });
  } catch (error) {
    throw sendError(error);
  } finally {
    transport.close();
  }
}
