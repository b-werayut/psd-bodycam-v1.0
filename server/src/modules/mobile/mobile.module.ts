import { Module } from '@nestjs/common';
import { MobileController } from './mobile.controller';
import { MobileService } from './mobile.service';
import { TeamScopeService } from './team-scope.service';

@Module({
  controllers: [MobileController],
  providers: [TeamScopeService, MobileService],
  exports: [TeamScopeService],
})
export class MobileModule {}
