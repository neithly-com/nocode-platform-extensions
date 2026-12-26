import { field, node } from "@neithly-com/sdk";
import { z } from "zod";

import { send } from "./send";
import type { SmtpSettings } from "./transport";

export default node(
  "Send an e-mail",
  {
    description: "Sends an e-mail through your SMTP server.",
    category: "email",
    icon: "mail",
    input: {
      to: field("To", z.email()),
      subject: field("Subject", z.string().regex(/^[^\r\n]+$/, "one line of text")),
      text: field("Message", z.string().min(1)),
    },
  },
  async ({ input, settings }) => {
    await send(input, settings as SmtpSettings);
    return { sent: true };
  },
);
