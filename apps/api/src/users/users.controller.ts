import { Controller, Get, UseGuards } from "@nestjs/common";
import { User, UserRole } from "@prisma/client";
import { ApiError } from "../common/api-error";
import { AuthGuard } from "../common/auth.guard";
import { CurrentUser } from "../common/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";

@Controller("users")
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@CurrentUser() user: User) {
    if (user.role !== UserRole.owner && user.role !== UserRole.project_admin) {
      throw new ApiError(404, "NOT_FOUND", "Tidak ditemukan");
    }
    return this.prisma.user.findMany({
      where: { organizationId: user.organizationId },
      select: { id: true, email: true, name: true, role: true, disabledAt: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
  }
}
