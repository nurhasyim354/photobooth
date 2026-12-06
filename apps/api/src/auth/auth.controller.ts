import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../common/auth.guard";
import { CurrentUser } from "../common/current-user.decorator";
import type { User } from "@prisma/client";
import { AuthService } from "./auth.service";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("login")
  login(@Body() body: unknown) {
    return this.auth.login(body);
  }

  @Post("refresh")
  refresh(@Body() body: unknown) {
    return this.auth.refresh(body);
  }

  @Post("logout")
  @UseGuards(AuthGuard)
  logout(@CurrentUser() user: User, @Body() body: unknown) {
    return this.auth.logout(user, body);
  }

  @Get("me")
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: User) {
    return this.auth.me(user);
  }

  @Post("password-reset")
  reset(@Body() body: unknown) {
    return this.auth.resetPassword(body);
  }
}
