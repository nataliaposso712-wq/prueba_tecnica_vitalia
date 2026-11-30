import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AfiliadosService } from './afiliados.service';

@Module({
  imports: [PrismaModule],
  providers: [AfiliadosService],
  exports: [AfiliadosService],
})
export class AfiliadosModule {}
