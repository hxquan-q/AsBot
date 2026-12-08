import { BASE } from "./generate-agent-docs.mjs";

export function deploymentGuidance() { return `## Canonical agent entry\n\nAsBot is deployed from its source repository, either with Docker Compose (${BASE}/en/deploy/langbot/docker.md) or by running from source (${BASE}/en/deploy/langbot/manual.md). This documentation index supplies the detailed guides referenced by that workflow.\n`; }
