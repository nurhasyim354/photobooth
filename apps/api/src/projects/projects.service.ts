import { GrantRole, Project, ProjectGrant, ProjectStatus, User, UserRole } from "@prisma/client";
import * as argon2 from "argon2";
import { z } from "zod";
import { ApiError } from "../common/api-error";
import { newId, randomToken } from "../common/ids";
import { PrismaService } from "../prisma/prisma.service";
import { AuthService, isStaff } from "../auth/auth.service";
import { Injectable } from "@nestjs/common";

const slugSchema = z
  .string()
  .min(3)
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const createProjectSchema = z.object({
  name: z.string().min(1).max(120),
  slug: slugSchema,
  venue: z.string().max(160).nullable().optional(),
  eventStartsAt: z.string().datetime().nullable().optional(),
  eventEndsAt: z.string().datetime().nullable().optional(),
});

const patchProjectSchema = createProjectSchema.partial().extend({
  status: z.enum(["draft", "live", "closed", "archived"]).optional(),
  templateVersionId: z.string().uuid().nullable().optional(),
  countdownSecondsOverride: z.number().int().min(1).max(10).nullable().optional(),
  allowRetakeOverride: z.boolean().nullable().optional(),
});

const grantSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(80),
  role: z.enum(["client", "guest", "booth_operator"]),
});

const rank: Record<GrantRole, number> = { booth_operator: 3, client: 2, guest: 1 };

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  async list(user: User) {
    if (isStaff(user.role)) {
      return this.prisma.project.findMany({
        where: { organizationId: user.organizationId, deletedAt: null },
        orderBy: { createdAt: "desc" },
      });
    }
    const grants = await this.prisma.projectGrant.findMany({
      where: { userId: user.id, revokedAt: null, project: { deletedAt: null, status: { in: ["live", "closed"] } } },
      include: { project: true },
    });
    return grants.map((grant) => grant.project);
  }

  async create(user: User, body: unknown) {
    this.requireStaff(user);
    const parsed = this.parse(createProjectSchema, body);
    this.assertDates(parsed.eventStartsAt, parsed.eventEndsAt);
    try {
      return await this.prisma.project.create({
        data: {
          id: newId(),
          organizationId: user.organizationId,
          name: parsed.name,
          slug: parsed.slug,
          venue: parsed.venue ?? null,
          eventStartsAt: parsed.eventStartsAt ? new Date(parsed.eventStartsAt) : null,
          eventEndsAt: parsed.eventEndsAt ? new Date(parsed.eventEndsAt) : null,
          createdById: user.id,
        },
      });
    } catch {
      throw new ApiError(409, "VALIDATION", "Slug project sudah dipakai");
    }
  }

  async get(user: User, id: string) {
    return this.requireVisible(user, id);
  }

  async update(user: User, id: string, body: unknown) {
    this.requireStaff(user);
    const project = await this.requireExisting(id, user.organizationId);
    const parsed = this.parse(patchProjectSchema, body);
    this.assertDates(
      parsed.eventStartsAt === undefined ? project.eventStartsAt?.toISOString() : parsed.eventStartsAt,
      parsed.eventEndsAt === undefined ? project.eventEndsAt?.toISOString() : parsed.eventEndsAt,
    );
    const nextStatus = (parsed.status ?? project.status) as ProjectStatus;
    const nextTemplate = parsed.templateVersionId === undefined ? project.templateVersionId : parsed.templateVersionId;
    this.assertTransition(project.status, nextStatus, nextTemplate);
    if (parsed.templateVersionId) {
      await this.requireActiveTemplate(user.organizationId, parsed.templateVersionId);
    }
    return this.prisma.project.update({
      where: { id: project.id },
      data: {
        name: parsed.name,
        slug: parsed.slug,
        venue: parsed.venue,
        eventStartsAt: parsed.eventStartsAt === undefined ? undefined : parsed.eventStartsAt ? new Date(parsed.eventStartsAt) : null,
        eventEndsAt: parsed.eventEndsAt === undefined ? undefined : parsed.eventEndsAt ? new Date(parsed.eventEndsAt) : null,
        status: parsed.status,
        templateVersionId: parsed.templateVersionId,
        countdownSecondsOverride: parsed.countdownSecondsOverride,
        allowRetakeOverride: parsed.allowRetakeOverride,
      },
    });
  }

  async remove(user: User, id: string) {
    this.requireStaff(user);
    const project = await this.requireExisting(id, user.organizationId);
    return this.prisma.project.update({
      where: { id: project.id },
      data: { deletedAt: new Date() },
    });
  }

  async grant(user: User, projectId: string, body: unknown) {
    const project = await this.requireExisting(projectId, user.organizationId);
    const parsed = this.parse(grantSchema, body);
    if (isStaff(user.role)) {
      // pemilik dan admin project boleh mengundang ketiga peran
    } else {
      const own = await this.activeGrant(user.id, project.id);
      if (!own || own.role !== "client" || parsed.role !== "guest") {
        throw new ApiError(404, "NOT_FOUND", "Project tidak ditemukan");
      }
    }
    const email = parsed.email.toLowerCase();
    let account = await this.prisma.user.findFirst({
      where: { organizationId: user.organizationId, email },
    });
    let resetUrl: string | undefined;
    if (!account) {
      const passwordHash = await argon2.hash(randomToken(), { type: argon2.argon2id });
      account = await this.prisma.user.create({
        data: {
          id: newId(),
          organizationId: user.organizationId,
          email,
          name: parsed.name,
          passwordHash,
          role: parsed.role,
        },
      });
      resetUrl = await this.auth.createResetLink(account.id);
    } else if (account.role !== "owner" && account.role !== "project_admin") {
      const next = this.higherRole(account.role, parsed.role);
      if (next !== account.role) {
        account = await this.prisma.user.update({ where: { id: account.id }, data: { role: next } });
      }
    }
    const existing = await this.activeGrant(account.id, project.id);
    if (existing) throw new ApiError(409, "GRANT_EXISTS", "Akses project ini sudah ada");
    const grant = await this.prisma.projectGrant.create({
      data: {
        id: newId(),
        projectId: project.id,
        userId: account.id,
        role: parsed.role,
        invitedById: user.id,
      },
    });
    return {
      grant,
      user: { id: account.id, email: account.email, name: account.name, role: account.role },
      resetUrl: resetUrl ?? null,
    };
  }

  async revoke(user: User, projectId: string, grantId: string) {
    const grant = await this.prisma.projectGrant.findFirst({
      where: { id: grantId, projectId, revokedAt: null },
      include: { project: true },
    });
    if (!grant || grant.project.organizationId !== user.organizationId || grant.project.deletedAt) {
      throw new ApiError(404, "NOT_FOUND", "Akses tidak ditemukan");
    }
    if (isStaff(user.role)) {
      // boleh mencabut
    } else if (!(grant.role === "guest" && grant.invitedById === user.id)) {
      throw new ApiError(404, "NOT_FOUND", "Akses tidak ditemukan");
    }
    return this.prisma.projectGrant.update({
      where: { id: grant.id },
      data: { revokedAt: new Date() },
    });
  }

  async requireVisible(user: User, id: string): Promise<Project> {
    const project = await this.prisma.project.findFirst({
      where: { id, organizationId: user.organizationId, deletedAt: null },
    });
    if (!project) throw new ApiError(404, "NOT_FOUND", "Project tidak ditemukan");
    if (isStaff(user.role)) return project;
    const grant = await this.activeGrant(user.id, project.id);
    if (!grant || (project.status !== "live" && project.status !== "closed")) {
      throw new ApiError(404, "NOT_FOUND", "Project tidak ditemukan");
    }
    return project;
  }

  private async requireExisting(id: string, organizationId: string): Promise<Project> {
    const project = await this.prisma.project.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!project) throw new ApiError(404, "NOT_FOUND", "Project tidak ditemukan");
    return project;
  }

  private async activeGrant(userId: string, projectId: string): Promise<ProjectGrant | null> {
    return this.prisma.projectGrant.findFirst({ where: { userId, projectId, revokedAt: null } });
  }

  private requireStaff(user: User) {
    if (!isStaff(user.role)) throw new ApiError(404, "NOT_FOUND", "Project tidak ditemukan");
  }

  private assertTransition(from: ProjectStatus, to: ProjectStatus, templateVersionId: string | null) {
    if (from === to) {
      if (to === "live" && !templateVersionId) {
        throw new ApiError(422, "PROJECT_NOT_LIVE", "Project live wajib memakai template");
      }
      return;
    }
    const allowed =
      (from === "draft" && to === "live") ||
      (from === "live" && to === "closed") ||
      (from === "closed" && to === "archived") ||
      (from === "archived" && to === "closed");
    if (!allowed) throw new ApiError(409, "VALIDATION", "Perpindahan status tidak diizinkan");
    if (to === "live" && !templateVersionId) {
      throw new ApiError(422, "PROJECT_NOT_LIVE", "Project live wajib memakai template");
    }
  }

  private async requireActiveTemplate(organizationId: string, templateVersionId: string) {
    const version = await this.prisma.templateVersion.findFirst({
      where: { id: templateVersionId, template: { organizationId, status: "active", deletedAt: null } },
    });
    if (!version) throw new ApiError(422, "TEMPLATE_INVALID", "Template tidak bisa dipilih");
  }

  private assertDates(start?: string | null, end?: string | null) {
    if (start && end && new Date(end) <= new Date(start)) {
      throw new ApiError(400, "VALIDATION", "Waktu selesai harus sesudah waktu mulai");
    }
  }

  private higherRole(current: UserRole, incoming: GrantRole): UserRole {
    if (current === "owner" || current === "project_admin") return current;
    const currentRank = current in rank ? rank[current as GrantRole] : 0;
    return rank[incoming] > currentRank ? incoming : current;
  }

  private parse<T>(schema: z.ZodType<T>, body: unknown): T {
    const result = schema.safeParse(body);
    if (!result.success) {
      throw new ApiError(
        400,
        "VALIDATION",
        "Data tidak valid",
        result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      );
    }
    return result.data;
  }
}
