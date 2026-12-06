import { Body, Controller, Get, Param, Post, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { User } from "@prisma/client";
import { AuthGuard } from "../common/auth.guard";
import { CurrentUser } from "../common/current-user.decorator";
import { TemplatesService } from "./templates.service";

@Controller("templates")
@UseGuards(AuthGuard)
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.templates.list(user);
  }

  @Post()
  create(@CurrentUser() user: User, @Body() body: unknown) {
    return this.templates.create(user, body);
  }

  @Get(":id")
  get(@CurrentUser() user: User, @Param("id") id: string) {
    return this.templates.get(user, id);
  }

  @Post(":id/versions")
  addVersion(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown) {
    return this.templates.addVersion(user, id, body);
  }
}

@Controller("template-versions")
@UseGuards(AuthGuard)
export class TemplateVersionsController {
  constructor(private readonly templates: TemplatesService) {}

  @Get(":id")
  get(@CurrentUser() user: User, @Param("id") id: string) {
    return this.templates.getVersion(user, id);
  }

  @Post(":id/overlay")
  @UseInterceptors(FileInterceptor("file"))
  overlay(@CurrentUser() user: User, @Param("id") id: string, @UploadedFile() file: Express.Multer.File) {
    return this.templates.saveAsset(user, id, "overlay", file);
  }

  @Post(":id/background")
  @UseInterceptors(FileInterceptor("file"))
  background(@CurrentUser() user: User, @Param("id") id: string, @UploadedFile() file: Express.Multer.File) {
    return this.templates.saveAsset(user, id, "background", file);
  }

  @Post(":id/preview")
  preview(@CurrentUser() user: User, @Param("id") id: string) {
    return this.templates.preview(user, id);
  }
}
