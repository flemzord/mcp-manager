import { MCPInstance } from '../common/types.js';

export class ProcessManager {
  private readonly instances = new Map<string, MCPInstance>();
  private readonly bootTimestamp = Date.now();

  get uptimeMs(): number {
    return Date.now() - this.bootTimestamp;
  }

  listInstances(): MCPInstance[] {
    return Array.from(this.instances.values());
  }

  // Temporary placeholder until lifecycle management is implemented
  registerInstance(instance: MCPInstance): void {
    this.instances.set(instance.id, instance);
  }

  clearInstances(): void {
    this.instances.clear();
  }
}

export const processManager = new ProcessManager();
