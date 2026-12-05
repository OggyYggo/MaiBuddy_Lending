import { z } from "zod";
import { clientConfig as defaultClientConfig } from "../clients/default/config";
import { clientConfig as benClientConfig } from "../clients/ben/config";

export const clientConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  shortName: z.string().min(1),
  tagline: z.string().min(1),
  logoPath: z.string(),
  registrationNo: z.string(),
  contact: z.object({ phone: z.string(), email: z.string(), address: z.string() }).strict(),
  domain: z.string(),
  defaultMonthlyRate: z.number().finite().min(0).max(1),
  legal: z.object({ termsUrl: z.string(), privacyUrl: z.string(), disclosureUrl: z.string() }).strict(),
  supportContact: z.object({ phone: z.string(), email: z.string() }).strict(),
}).strict();

export type ClientConfig = z.infer<typeof clientConfigSchema>;
export const clientConfigs: Record<string, unknown> = {
  default: defaultClientConfig,
  ben: benClientConfig,
};

export function getSelectedClientId(value = process.env.NEXT_PUBLIC_CLIENT) {
  const id = value === undefined ? "default" : value;
  if (!Object.hasOwn(clientConfigs, id)) {
    throw new Error(`Unknown NEXT_PUBLIC_CLIENT "${id}". Available clients: ${Object.keys(clientConfigs).join(", ")}.`);
  }
  return id;
}

export function loadClientConfig(id: string, configs: Record<string, unknown> = clientConfigs): ClientConfig {
  if (!Object.hasOwn(configs, id)) {
    throw new Error(`Unknown client "${id}". Available clients: ${Object.keys(configs).join(", ")}.`);
  }
  const result = clientConfigSchema.safeParse(configs[id]);
  if (!result.success) {
    const details = result.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`).join("; ");
    throw new Error(`Invalid configuration for client "${id}": ${details}`);
  }
  if (result.data.id !== id) {
    throw new Error(`Client config id "${result.data.id}" does not match selected client "${id}".`);
  }
  return result.data;
}

export const clientConfig = loadClientConfig(getSelectedClientId());

export function formatMonthlyRate(rate = clientConfig.defaultMonthlyRate) {
  return new Intl.NumberFormat("en-PH", { style: "percent", maximumFractionDigits: 2 }).format(rate);
}
