// What the SDK reads to write the plan; the tool reads extension.json and plans/.
import { defineExtension, setting, text } from "@neithly-com/sdk";

export default defineExtension({
  id: "neithly-com/s3",
  name: "S3 storage",
  version: "1.0.0",
  targets: ["nestjs"],
  settings: {
    bucket: text("Bucket"),
    region: text("Region", { default: "us-east-1" }),
    endpoint: text("Address of the service, empty for AWS", { default: "" }),
    accessKeyId: text("Access key ID"),
    secretAccessKey: setting.secret({
      env: "S3_SECRET_ACCESS_KEY",
      label: { en: "Secret access key", fr: "Clé d'accès secrète" },
    }),
  },
  exclude: ["**/*.test.ts"],
});
