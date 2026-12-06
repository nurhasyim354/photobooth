import { Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import type { User } from "@prisma/client";
import { AuthGuard } from "../common/auth.guard";
import { CurrentUser } from "../common/current-user.decorator";
import { SessionsService } from "./sessions.service";

@Controller()
export class GalleryController {
  constructor(private readonly sessions: SessionsService) {}

  @Get("projects/:id/sessions")
  @UseGuards(AuthGuard)
  list(@CurrentUser() user: User, @Param("id") id: string, @Query("includeHidden") includeHidden?: string) {
    return this.sessions.list(user, id, includeHidden === "1");
  }

  @Get("sessions/:id")
  @UseGuards(AuthGuard)
  get(@CurrentUser() user: User, @Param("id") id: string) {
    return this.sessions.get(user, id);
  }

  @Post("sessions/:id/hide")
  @UseGuards(AuthGuard)
  hide(@CurrentUser() user: User, @Param("id") id: string) {
    return this.sessions.setHidden(user, id, true);
  }

  @Post("sessions/:id/unhide")
  @UseGuards(AuthGuard)
  unhide(@CurrentUser() user: User, @Param("id") id: string) {
    return this.sessions.setHidden(user, id, false);
  }
}

@Controller("public/sessions")
export class PublicSessionController {
  constructor(private readonly sessions: SessionsService) {}

  @Get(":publicCode")
  byCode(@Param("publicCode") publicCode: string) {
    return this.sessions.publicByCode(publicCode);
  }
}
