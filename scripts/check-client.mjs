import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { loadEnvConfig } = nextEnv;
loadEnvConfig(root);
const selected = process.env.NEXT_PUBLIC_CLIENT ?? "default";
const knownClients = new Set(["default", "ben"]);
if (!knownClients.has(selected)) {
  console.error(`Unknown NEXT_PUBLIC_CLIENT "${selected}". Available clients: default, ben.`);
  process.exit(1);
}

const configPath = resolve(root, "clients", selected, "config.ts");
const source = await import("node:fs/promises").then((fs) => fs.readFile(configPath, "utf8"));
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true,
});
const errors = (compiled.diagnostics ?? []).filter((item) => item.category === ts.DiagnosticCategory.Error);
if (errors.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(errors, {
    getCurrentDirectory: () => root,
    getCanonicalFileName: (file) => file,
    getNewLine: () => "\n",
  }));
  process.exit(1);
}

const loadedModule = { exports: {} };
const load = new Function("exports", "require", "module", "__filename", "__dirname", compiled.outputText);
load(loadedModule.exports, createRequire(configPath), loadedModule, configPath, dirname(configPath));
const config = loadedModule.exports.clientConfig;
if (!config || config.id !== selected) {
  console.error(`Client config at ${configPath} must export clientConfig with id "${selected}".`);
  process.exit(1);
}

const isProductionBuild = process.env.NODE_ENV === "production" || process.env.npm_lifecycle_event === "prebuild";
if (selected !== "default" && isProductionBuild) {
  const problems = [];
  const requiredPaths = [
    "id", "name", "shortName", "tagline", "logoPath", "registrationNo", "domain", "defaultMonthlyRate",
    "contact.phone", "contact.email", "contact.address", "legal.termsUrl", "legal.privacyUrl", "legal.disclosureUrl",
    "supportContact.phone", "supportContact.email",
  ];
  for (const path of requiredPaths) {
    const value = path.split(".").reduce((current, key) => current?.[key], config);
    if (value === undefined || value === null || typeof value === "string" && value.trim() === "") {
      problems.push(`${path} is empty`);
    }
  }
  const visit = (value, path = "clientConfig") => {
    if (typeof value === "string") {
      if (value.trim() === "") problems.push(`${path} is empty`);
      else if (/\[add\b/i.test(value)) problems.push(`${path} still contains a placeholder`);
    } else if (typeof value === "number") {
      if (!Number.isFinite(value) || path.endsWith("defaultMonthlyRate") && (value < 0 || value > 1)) {
        problems.push(`${path} must be a finite rate from 0 to 1`);
      }
    } else if (value && typeof value === "object") {
      for (const [key, nested] of Object.entries(value)) visit(nested, `${path}.${key}`);
    } else {
      problems.push(`${path} is missing`);
    }
  };
  visit(config);
  if (typeof config.logoPath === "string" && config.logoPath.startsWith("/")) {
    const publicRoot = resolve(root, "public");
    const logoFile = resolve(publicRoot, config.logoPath.slice(1));
    if (!logoFile.startsWith(`${publicRoot}/`) && !logoFile.startsWith(`${publicRoot}\\`)) {
      problems.push("logoPath must point to a file inside public/");
    } else if (!existsSync(logoFile)) {
      problems.push(`logoPath does not exist in public/: ${config.logoPath}`);
    }
  }
  if (problems.length) {
    console.error(`Cannot build client "${selected}" until its configuration is complete:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
}

console.log(`Client configuration check passed for "${selected}"${selected !== "default" && !isProductionBuild ? " (development mode)" : ""}.`);
