import { Module } from '@nestjs/common';
import { WorkOrderWriter } from './work-order-writer.service';

@Module({
  providers: [WorkOrderWriter],
  exports: [WorkOrderWriter],
})
export class WorkOrdersWriterModule {}
