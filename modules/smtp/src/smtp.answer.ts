import { email } from "@neithly-com/sdk";

import { send } from "./send";
import type { SmtpSettings } from "./transport";

/** Sends the e-mails of the project, once SMTP is chosen to answer them. */
export default email.answer({
  send: (message, { settings }) => send(message, settings as SmtpSettings),
});
