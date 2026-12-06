import { Injectable } from "@nestjs/common";
import { User } from "@prisma/client";
import { ApiError } from "../common/api-error";
import { isStaff } from "../auth/auth.service";
import { MediaService } from "../media/media.service";
import { PrismaService } from "../prisma/prisma.service";
import { ProjectsService } from "../projects/projects.service";

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly media: MediaService,
  ) {}

  async list(user: User, projectId: string, includeHidden: boolean) {
    await this.projects.requireVisible(user, projectId);
    const showHidden = includeHidden && isStaff(user.role);
    const sessions = await this.prisma.session.findMany({
      where: {
        projectId,
        status: "ready",
        hiddenAt: showHidden ? undefined : null,
      },
      include: { render: true },
      orderBy: { completedAt: "desc" },
    });
    return sessions.map((session) => ({
      id: session.id,
      publicCode: session.publicCode,
      completedAt: session.completedAt,
      hiddenAt: session.hiddenAt,
      shotCount: session.shotCount,
      thumbUrl: session.render ? this.media.sign(session.render.thumbKey) : null,
      renderUrl: session.render ? this.media.sign(session.render.objectKey) : null,
    }));
  }

  async get(user: User, sessionId: string) {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: { render: true, captures: { where: { selected: true }, orderBy: { shotIndex: "asc" } } },
    });
    if (!session) throw new ApiError(404, "NOT_FOUND", "Sesi tidak ditemukan");
    await this.projects.requireVisible(user, session.projectId);
    if (session.hiddenAt && !isStaff(user.role)) {
      throw new ApiError(404, "NOT_FOUND", "Sesi tidak ditemukan");
    }
    return {
      id: session.id,
      projectId: session.projectId,
      status: session.status,
      publicCode: session.publicCode,
      hiddenAt: session.hiddenAt,
      completedAt: session.completedAt,
      shotCount: session.shotCount,
      renderUrl: session.render ? this.media.sign(session.render.objectKey) : null,
      thumbUrl: session.render ? this.media.sign(session.render.thumbKey) : null,
      captures: session.captures.map((capture) => ({
        shotIndex: capture.shotIndex,
        url: this.media.sign(capture.objectKey),
        width: capture.width,
        height: capture.height,
      })),
    };
  }

  async setHidden(user: User, sessionId: string, hidden: boolean) {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId } });
    if (!session) throw new ApiError(404, "NOT_FOUND", "Sesi tidak ditemukan");
    const project = await this.projects.requireVisible(user, session.projectId);
    const allowed = isStaff(user.role) || user.role === "client";
    if (!allowed) throw new ApiError(404, "NOT_FOUND", "Sesi tidak ditemukan");
    if (!isStaff(user.role)) {
      const grant = await this.prisma.projectGrant.findFirst({
        where: { projectId: project.id, userId: user.id, revokedAt: null, role: "client" },
      });
      if (!grant) throw new ApiError(404, "NOT_FOUND", "Sesi tidak ditemukan");
    }
    return this.prisma.session.update({
      where: { id: session.id },
      data: { hiddenAt: hidden ? new Date() : null },
    });
  }

  async publicByCode(code: string) {
    const session = await this.prisma.session.findUnique({
      where: { publicCode: code },
      include: { render: true },
    });
    if (!session || session.status !== "ready" || session.hiddenAt || !session.render) {
      throw new ApiError(404, "NOT_FOUND", "Foto tidak ditemukan");
    }
    return {
      completedAt: session.completedAt,
      renderUrl: this.media.sign(session.render.objectKey),
      thumbUrl: this.media.sign(session.render.thumbKey),
    };
  }
}
