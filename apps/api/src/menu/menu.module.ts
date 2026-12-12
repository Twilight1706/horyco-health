import { Module } from '@nestjs/common';
import { ModifiersModule } from '../modifiers/modifiers.module';
import { TariffsModule } from '../tariffs/tariffs.module';
import { MenuController } from './menu.controller';
import { MenuAdminController } from './admin/menu-admin.controller';
import { MenuService } from './menu.service';
import { MenuRepository } from './menu.repository';
import { MenuPhotoService } from './menu-photo.service';

@Module({
  imports: [ModifiersModule, TariffsModule],
  controllers: [MenuController, MenuAdminController],
  providers: [MenuService, MenuRepository, MenuPhotoService],
  exports: [MenuService, MenuRepository],
})
export class MenuModule {}
