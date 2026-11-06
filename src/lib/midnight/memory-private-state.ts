// In-memory PrivateStateProvider (browser and node). Pattern: shielded-chips UI
// inMemoryPrivateStateProvider, scoped by contract address.
import type { ContractAddress, SigningKey } from '@midnight-ntwrk/midnight-js-protocol/compact-runtime';
import type { PrivateStateProvider } from '@midnight-ntwrk/midnight-js-types';

/**
 * In-memory private state. The adapter writes the state each call needs
 * (built from the vault) right before the call, so secrets live only in the
 * vault and in this map for the page's lifetime.
 */
export function memoryPrivateStateProvider<PS>(): PrivateStateProvider<string, PS> {
  const states = new Map<string, PS>();
  const keys = new Map<ContractAddress, SigningKey>();
  let address = '';
  const k = (id: string) => `${address}:${id}`;
  const unsupported = async (): Promise<never> => {
    throw new Error('Use the OpenPalm vault backup instead.');
  };
  return {
    setContractAddress: (a: ContractAddress) => {
      address = a;
    },
    set: async (id, s) => {
      states.set(k(id), s);
    },
    get: async (id) => states.get(k(id)) ?? null,
    remove: async (id) => {
      states.delete(k(id));
    },
    clear: async () => {
      states.clear();
    },
    setSigningKey: async (a, key) => {
      keys.set(a, key);
    },
    getSigningKey: async (a) => keys.get(a) ?? null,
    removeSigningKey: async (a) => {
      keys.delete(a);
    },
    clearSigningKeys: async () => {
      keys.clear();
    },
    exportPrivateStates: unsupported,
    importPrivateStates: unsupported,
    exportSigningKeys: unsupported,
    importSigningKeys: unsupported,
  } as PrivateStateProvider<string, PS>;
}

