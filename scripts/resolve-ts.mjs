// Lets `node` load the files of a module that import each other without their extension, as they do in
// a project: `./context` is `./context.ts`. Used by the tests with a database: `node --import`.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    const mine = !(context.parentURL ?? "").includes("/node_modules/");
    const local = mine && /^\.\.?\//.test(specifier) && !/\.(ts|js|mjs|json)$/.test(specifier);
    return next(local ? `${specifier}.ts` : specifier, context);
  },
});
