// Plain copy for wallet connection failures. Tiny on purpose: imported by WalletProvider
// (every page) while the picker itself loads on demand.

export interface PickerError {
  title: string;
  body?: string;
}

/** Plain copy for wallet connection failures (discovery codes and ChainError codes). */
export function walletErrorCopy(code: string, message?: string): PickerError {
  switch (code) {
    case 'LOCKED':
    case 'WALLET_LOCKED':
      return { title: 'Your wallet is locked.', body: 'Unlock it, then try again.' };
    case 'REJECTED':
    case 'WALLET_REJECTED':
      return { title: 'You declined in the wallet.', body: 'Nothing was shared. Try again when ready.' };
    case 'WRONG_NETWORK':
      return { title: 'Wrong network.', body: message || 'Switch your wallet to Midnight Preview, then try again.' };
    case 'UNSUPPORTED_VERSION':
    case 'UNSUPPORTED_WALLET':
      return { title: 'This wallet needs an update.', body: message || 'Update the wallet, then try again.' };
    case 'TIMEOUT':
    case 'WALLET_TIMEOUT':
      return { title: 'The wallet is not responding.', body: 'Open the wallet, check it is unlocked, then try again.' };
    case 'NOT_FOUND':
    case 'WALLET_NOT_FOUND':
      return { title: 'Wallet not found.', body: 'Install a Midnight wallet, then reload this page.' };
    default:
      return { title: message || 'The wallet did not connect.', body: undefined };
  }
}
