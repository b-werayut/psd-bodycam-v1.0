import { Global, Logger, Module } from '@nestjs/common';
import { FcmPushProvider } from './fcm.push.provider';
import { MockPushProvider } from './mock.push.provider';
import { PUSH_PROVIDER, type PushProvider } from './push-provider.interface';

export function pushDriver(env: NodeJS.ProcessEnv = process.env): 'fcm' | 'mock' {
  return (env.PUSH_PROVIDER_DRIVER ?? '').trim().toLowerCase() === 'fcm' ? 'fcm' : 'mock';
}

@Global()
@Module({
  providers: [
    {
      provide: PUSH_PROVIDER,
      useFactory: (): PushProvider => {
        const driver = pushDriver();
        Logger.log(`Push provider = ${driver}`, 'PushModule');
        return driver === 'fcm' ? new FcmPushProvider() : new MockPushProvider();
      },
    },
  ],
  exports: [PUSH_PROVIDER],
})
export class PushModule {}
