import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MediaService } from "../media/media.service";
import { TemplateVersionsController, TemplatesController } from "./templates.controller";
import { TemplatesService } from "./templates.service";

@Module({
  imports: [AuthModule],
  controllers: [TemplatesController, TemplateVersionsController],
  providers: [TemplatesService, MediaService],
  exports: [TemplatesService],
})
export class TemplatesModule {}
