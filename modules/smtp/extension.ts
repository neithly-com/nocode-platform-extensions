// What the SDK reads to write the plan; the tool reads extension.json and plans/.
import { defineExtension, number, setting, text } from "@neithly-com/sdk";

export default defineExtension({
  id: "neithly-com/smtp",
  name: "SMTP",
  version: "1.0.0",
  targets: ["nestjs"],
  settings: {
    host: text("SMTP server"),
    port: number("SMTP port", { default: 587 }),
    security: text("Encryption: starttls, tls or none", { default: "starttls" }),
    user: text("User name, if the server asks for one", { default: "" }),
    password: setting.secret({
      env: "SMTP_PASSWORD",
      label: { en: "Password of that user", fr: "Mot de passe de ce compte" },
    }),
    from: text("Sender of the e-mails"),
  },
  exclude: ["**/*.test.ts"],
});
