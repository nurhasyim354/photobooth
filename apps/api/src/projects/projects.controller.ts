import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import type { User } from "@prisma/client";
import { AuthGuard } from "../common/auth.guard";
import { CurrentUser } from "../common/current-user.decorator";
import { ProjectsService } from "./projects.service";

@Controller("projects")
@UseGuards(AuthGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.projects.list(user);
  }

  @Post()
  create(@CurrentUser() user: User, @Body() body: unknown) {
    return this.projects.create(user, body);
  }

  @Get(":id")
  get(@CurrentUser() user: User, @Param("id") id: string) {
    return this.projects.get(user, id);
  }

  @Patch(":id")
  update(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown) {
    return this.projects.update(user, id, body);
  }

  @Delete(":id")
  remove(@CurrentUser() user: User, @Param("id") id: string) {
    return this.projects.remove(user, id);
  }

  @Post(":projectId/grants")
  grant(@CurrentUser() user: User, @Param("projectId") projectId: string, @Body() body: unknown) {
    return this.projects.grant(user, projectId, body);
  }

  @Post(":projectId/grants/:grantId/revoke")
  revoke(
    @CurrentUser() user: User,
    @Param("projectId") projectId: string,
    @Param("grantId") grantId: string,
  ) {
    return this.projects.revoke(user, projectId, grantId);
  }
}
