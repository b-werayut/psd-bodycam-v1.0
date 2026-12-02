import { Logger } from '@nestjs/common';
import type { PushMessage, PushProvider, PushResult } from './push-provider.interface';

export class MockPushProvider implements PushProvider {
  private readonly logger = new Logger(MockPushProvider.name);

  send(tokens: string[], message: PushMessage): Promise<PushResult> {
    const invalidTokens = tokens.filter((token) => token.includes('invalid'));
    this.logger.log(`Mock push to ${tokens.length} token(s): ${message.title}`);
    return Promise.resolve({ sent: tokens.length - invalidTokens.length, failed: invalidTokens.length, invalidTokens });
  }
}
