import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GpsExportController } from './gps-export.controller';
import { GpsExportService } from './gps-export.service';

@Module({
  imports: [AuthModule],
  controllers: [GpsExportController],
  providers: [GpsExportService],
  exports: [GpsExportService],
})
export class GpsExportModule {}
