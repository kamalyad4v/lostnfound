export interface NeonBranchPolicy {
  ttl?: string;
}

export interface NeonProjectConfig {
  auth: boolean;
  aiGateway: boolean;
  branch: (ctx: { isDefault: boolean; exists: boolean }) => NeonBranchPolicy;
}

/**
 * Declarative Neon Lakebase Postgres branch & AI Gateway configuration.
 */
export const neonProjectConfig: NeonProjectConfig = {
  auth: false,
  aiGateway: true,
  branch: ({ isDefault, exists }) => {
    if (isDefault) return {};
    if (!exists) return { ttl: "7d" };
    return {};
  },
};

export default neonProjectConfig;
