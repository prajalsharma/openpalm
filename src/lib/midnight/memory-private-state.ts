// In-memory PrivateStateProvider (browser and node), midnight-js 5 shape:
// per-contract stores via forContract(address). The adapter writes the state
// each call needs (built from the vault) right before the call, so secrets
// live only in the vault and in this map for the page's lifetime.
import type { ContractAddress, SigningKey } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import type { ContractPrivateStates, PrivateStateProvider } from '@midnight-ntwrk/midnight-js-types';

export function memoryPrivateStateProvider<PS>(): PrivateStateProvider<string, PS> {
  const states = new Map<string, PS>();
  const keys = new Map<ContractAddress, SigningKey>();
  const unsupported = async (): Promise<never> => {
    throw new Error('Use the OpenPalm vault backup instead.');
  };
  const forContract = (address: ContractAddress): ContractPrivateStates<string, PS> => {
    const k = (id: string) => `${address}:${id}`;
    return {
      contractAddress: address,
      set: async (id: string, s: PS) => {
        states.set(k(id), s);
      },
      get: async (id: string) => states.get(k(id)) ?? null,
      remove: async (id: string) => {
        states.delete(k(id));
      },
      clear: async () => {
        for (const key of [...states.keys()]) if (key.startsWith(`${address}:`)) states.delete(key);
      },
      exportPrivateStates: unsupported,
      importPrivateStates: unsupported,
    } as unknown as ContractPrivateStates<string, PS>;
  };
  return {
    forContract,
    clearAll: async () => {
      states.clear();
    },
    setSigningKey: async (a: ContractAddress, key: SigningKey) => {
      keys.set(a, key);
    },
    getSigningKey: async (a: ContractAddress) => keys.get(a) ?? null,
    removeSigningKey: async (a: ContractAddress) => {
      keys.delete(a);
    },
    clearSigningKeys: async () => {
      keys.clear();
    },
    exportSigningKeys: unsupported,
    importSigningKeys: unsupported,
  } as unknown as PrivateStateProvider<string, PS>;
}
