import { Module } from '@nestjs/common';
import { AfiliadosModule } from '../afiliados/afiliados.module';
import { CatalogoModule } from '../catalogo/catalogo.module';
import { AuthModule } from '../auth/auth.module';
import { AutorizacionesController } from './autorizaciones.controller';
import { AutorizacionesService } from './autorizaciones.service';
import { LiquidacionService } from './liquidacion.service';

@Module({
  imports: [AuthModule, AfiliadosModule, CatalogoModule],
  controllers: [AutorizacionesController],
  providers: [AutorizacionesService, LiquidacionService],
  exports: [AutorizacionesService],
})
export class AutorizacionesModule {}
