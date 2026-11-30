import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { AutorizacionesModule } from './autorizaciones/autorizaciones.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [PrismaModule, AuthModule, AutorizacionesModule],
})
export class AppModule {}
