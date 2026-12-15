import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const basePath = path.resolve(process.cwd(), "src", specifier.slice(2));
      for (const extension of [".ts", ".tsx", "/index.ts"]) {
        try {
          const resolved = nextResolve(
            pathToFileURL(`${basePath}${extension}`).href,
            context,
          );
          if (resolved.url.endsWith(".ts") || resolved.url.endsWith(".tsx")) {
            return { ...resolved, format: "module-typescript" };
          }
          return resolved;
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
        const resolved = nextResolve(`${specifier}.ts`, context);
        return { ...resolved, format: "module-typescript" };
      } catch {
        // Let Node report the original unresolved import.
      }
    }

    const resolved = nextResolve(specifier, context);
    if (resolved.url.endsWith(".ts") || resolved.url.endsWith(".tsx")) {
      return { ...resolved, format: "module-typescript" };
    }
    return resolved;
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".ts") || url.endsWith(".tsx")) {
      return nextLoad(url, { ...context, format: "module-typescript" });
    }
    return nextLoad(url, context);
  },
});
