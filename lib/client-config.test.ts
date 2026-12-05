import { clientConfig, clientConfigSchema, formatMonthlyRate, getSelectedClientId, loadClientConfig } from "./client-config";
import { clientConfig as defaultValues } from "../clients/default/config";

import { clientConfig as benValues } from "../clients/ben/config";

describe("client configuration", () => {
  const previousClient = process.env.NEXT_PUBLIC_CLIENT;
  afterEach(() => {
    if (previousClient === undefined) delete process.env.NEXT_PUBLIC_CLIENT;
    else process.env.NEXT_PUBLIC_CLIENT = previousClient;
  });

  it("selects default when NEXT_PUBLIC_CLIENT is unset", () => {
    delete process.env.NEXT_PUBLIC_CLIENT;
    expect(getSelectedClientId()).toBe("default");
    expect(clientConfig.id).toBe("default");
  });

  it("selects Ben from the environment and loads that client's config", () => {
    process.env.NEXT_PUBLIC_CLIENT = "ben";
    const id = getSelectedClientId();
    const ben = { ...benValues, defaultMonthlyRate: defaultValues.defaultMonthlyRate };
    expect(id).toBe("ben");
    expect(loadClientConfig(id, { ben })).toMatchObject({
      id: "ben",
      name: "RB Lending Management",
      shortName: "RB Lending",
    });
  });

  it("throws for an unknown client instead of falling back", () => {
    expect(() => getSelectedClientId("unknown")).toThrow(/Unknown NEXT_PUBLIC_CLIENT/);
  });

  it("rejects a rate above one and an empty business name", () => {
    expect(clientConfigSchema.safeParse({ ...defaultValues, defaultMonthlyRate: 1.01 }).success).toBe(false);
    expect(clientConfigSchema.safeParse({ ...defaultValues, name: "" }).success).toBe(false);
  });

  it("matches the current default brand and rate copy", () => {
    expect(clientConfig.name).toBe("MaiBuddy Lending");
    expect(clientConfig.shortName).toBe("Mai Lending");
    expect(clientConfig.tagline).toBe("Borrow what you need. Pay interest only on what you still owe.");
    expect(clientConfig.defaultMonthlyRate).toBe(0.05);
    expect(formatMonthlyRate()).toBe("5%");
  });
});
