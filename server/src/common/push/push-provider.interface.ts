export const PUSH_PROVIDER = Symbol('PUSH_PROVIDER');

export type PushMessage = {
  title: string;
  body: string;
  data: Record<string, string>;
  devCode?: string;
};

export type PushResult = {
  sent: number;
  failed: number;
  invalidTokens: string[];
};

export interface PushProvider {
  send(tokens: string[], message: PushMessage): Promise<PushResult>;
}
