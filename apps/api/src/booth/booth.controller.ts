import { Body, Controller, Get, Param, Post, Put, UploadedFile, UseGuards, UseInterceptors, createParamDecorator, ExecutionContext } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { BoothDevice, User } from "@prisma/client";
import { AuthGuard } from "../common/auth.guard";
import { CurrentUser } from "../common/current-user.decorator";
import { BoothService } from "./booth.service";
import { DeviceGuard } from "./device.guard";

export const CurrentDevice = createParamDecorator((_: unknown, ctx: ExecutionContext): BoothDevice => {
  return ctx.switchToHttp().getRequest().device;
});

@Controller("devices")
@UseGuards(AuthGuard)
export class DevicesController {
  constructor(private readonly booth: BoothService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.booth.listDevices(user);
  }

  @Post()
  create(@CurrentUser() user: User, @Body() body: unknown) {
    return this.booth.createDevice(user, body);
  }

  @Post(":id/projects")
  bind(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown) {
    return this.booth.bindProject(user, id, body);
  }

  @Post(":id/disable")
  disable(@CurrentUser() user: User, @Param("id") id: string) {
    return this.booth.disableDevice(user, id);
  }
}

@Controller("booth")
@UseGuards(DeviceGuard)
export class BoothProjectsController {
  constructor(private readonly booth: BoothService) {}

  @Get("projects")
  projects(@CurrentDevice() device: BoothDevice) {
    return this.booth.listBoundProjects(device);
  }
}

@Controller("booth/sessions")
@UseGuards(DeviceGuard)
export class BoothController {
  constructor(private readonly booth: BoothService) {}

  @Post()
  open(@Body() body: unknown, @CurrentDevice() device: BoothDevice) {
    return this.booth.openSession(device, body);
  }

  @Post(":id/captures")
  @UseInterceptors(FileInterceptor("file"))
  capture(
    @CurrentDevice() device: BoothDevice,
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body("shotIndex") shotIndex: string,
    @Body("attempt") attempt: string,
  ) {
    return this.booth.addCapture(device, id, shotIndex, attempt, file);
  }

  @Post(":id/render")
  render(@CurrentDevice() device: BoothDevice, @Param("id") id: string) {
    return this.booth.render(device, id);
  }

  @Put(":id/render-file")
  @UseInterceptors(FileInterceptor("file"))
  renderFile(
    @CurrentDevice() device: BoothDevice,
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.booth.storeUploadedRender(device, id, file);
  }

  @Post(":id/cancel")
  cancel(@CurrentDevice() device: BoothDevice, @Param("id") id: string) {
    return this.booth.cancel(device, id);
  }

  @Post(":id/fail")
  fail(@CurrentDevice() device: BoothDevice, @Param("id") id: string, @Body() body: unknown) {
    return this.booth.fail(device, id, body);
  }
}
