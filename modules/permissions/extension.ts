// What the SDK reads to write the plans (ADR 0051); the tool reads extension.json and plans/.
import { defineExtension } from "@repo/extension-sdk";

export default defineExtension({
  id: "neithly-com/permissions",
  name: "Permissions",
  version: "1.0.0",
  targets: ["nestjs"],
  exclude: ["**/*.test.ts"],
});
