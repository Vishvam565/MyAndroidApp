import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const basePath = path.resolve(process.cwd(), "src", specifier.slice(2));
      for (const extension of [".ts", ".tsx", "/index.ts"]) {
        try {
          return nextResolve(
            pathToFileURL(`${basePath}${extension}`).href,
            context,
          );
        } catch {
          // Try the next supported TypeScript module extension.
        }
      }
    }

    if (
      specifier.startsWith(".") &&
      !/\.(?:[cm]?js|tsx?|json)$/.test(specifier)
    ) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        // Let Node report the original unresolved import.
      }
    }

    return nextResolve(specifier, context);
  },
});
