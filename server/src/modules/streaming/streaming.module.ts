import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MobileModule } from '../mobile/mobile.module';
import { LiveStreamProvider } from './live-stream.provider';
import { RecordingProvider } from './recording-provider';
import { StreamingController } from './streaming.controller';
import { StreamingService } from './streaming.service';

@Module({ imports: [AuthModule, MobileModule], controllers: [StreamingController], providers: [StreamingService, LiveStreamProvider, RecordingProvider] })
export class StreamingModule {}
