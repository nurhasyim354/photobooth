import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { BoothController, BoothProjectsController, DevicesController } from "./booth/booth.controller";
import { BoothService } from "./booth/booth.service";
import { DeviceGuard } from "./booth/device.guard";
import { HealthController } from "./health/health.controller";
import { MediaController } from "./media/media.controller";
import { MediaService } from "./media/media.service";
import { PrismaModule } from "./prisma/prisma.module";
import { ProjectsModule } from "./projects/projects.module";
import { GalleryController, PublicSessionController } from "./sessions/sessions.controller";
import { SessionsService } from "./sessions/sessions.service";
import { TemplatesModule } from "./templates/templates.module";
import { UsersController } from "./users/users.controller";

@Module({
  imports: [PrismaModule, AuthModule, ProjectsModule, TemplatesModule],
  controllers: [
    HealthController,
    UsersController,
    MediaController,
    DevicesController,
    BoothProjectsController,
    BoothController,
    GalleryController,
    PublicSessionController,
  ],
  providers: [MediaService, BoothService, DeviceGuard, SessionsService],
})
export class AppModule {}
