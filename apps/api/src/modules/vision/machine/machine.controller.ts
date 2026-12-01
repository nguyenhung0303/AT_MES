import { Controller, Get } from '@nestjs/common';
import { MachineService } from './machine.service';

@Controller('machines')
export class MachineController {
  constructor(private readonly service: MachineService) {}

  @Get()
  list() {
    return this.service.listTables();
  }
}