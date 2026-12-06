import { Injectable } from "@nestjs/common";
import { TemplateVersion, User } from "@prisma/client";
import sharp from "sharp";
import QRCode from "qrcode";
import { renderSheet } from "@photobooth/renderer";
import { parseTemplateDefinition, type TemplateDefinition } from "@photobooth/template-schema";
import { z } from "zod";
import { ApiError } from "../common/api-error";
import { isStaff } from "../auth/auth.service";
import { newId } from "../common/ids";
import { MediaService } from "../media/media.service";
import { PrismaService } from "../prisma/prisma.service";

const createSchema = z.object({
  name: z.string().min(1).max(80),
  definition: z.unknown(),
});

@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
  ) {}

  list(user: User) {
    this.requireStaff(user);
    return this.prisma.template.findMany({
      where: { organizationId: user.organizationId, deletedAt: null },
      include: { currentVersion: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async create(user: User, body: unknown) {
    this.requireStaff(user);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Data template tidak valid");
    const definition = this.definition(parsed.data.definition);
    const templateId = newId();
    const versionId = newId();
    await this.prisma.template.create({
      data: {
        id: templateId,
        organizationId: user.organizationId,
        name: parsed.data.name,
        versions: {
          create: {
            id: versionId,
            version: 1,
            definition,
            createdById: user.id,
          },
        },
      },
    });
    return this.prisma.template.update({
      where: { id: templateId },
      data: { currentVersionId: versionId },
      include: { currentVersion: true },
    });
  }

  async get(user: User, id: string) {
    this.requireStaff(user);
    const template = await this.prisma.template.findFirst({
      where: { id, organizationId: user.organizationId, deletedAt: null },
      include: { currentVersion: true, versions: { orderBy: { version: "desc" } } },
    });
    if (!template) throw new ApiError(404, "NOT_FOUND", "Template tidak ditemukan");
    return template;
  }

  async addVersion(user: User, templateId: string, body: unknown) {
    this.requireStaff(user);
    const template = await this.owned(user, templateId);
    const parsed = z.object({ definition: z.unknown() }).safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Data template tidak valid");
    const definition = this.definition(parsed.data.definition);
    const current = await this.current(template.currentVersionId);
    return this.spawn(template.id, user.id, definition, current.overlayKey, current.backgroundKey);
  }

  async saveAsset(user: User, versionId: string, kind: "overlay" | "background", file?: Express.Multer.File) {
    this.requireStaff(user);
    if (!file) throw new ApiError(400, "VALIDATION", "Berkas tidak ada");
    if (file.size > 15 * 1024 * 1024) throw new ApiError(413, "VALIDATION", "Berkas melebihi 15 MB");
    const version = await this.versionForUser(user, versionId);
    const definition = version.definition as TemplateDefinition;
    const meta = await sharp(file.buffer).metadata();
    if (meta.width !== definition.canvas.width || meta.height !== definition.canvas.height) {
      throw new ApiError(422, "OVERLAY_DIMENSION_MISMATCH", "Ukuran gambar harus sama dengan kanvas");
    }
    if (kind === "overlay" && meta.format !== "png") {
      throw new ApiError(415, "VALIDATION", "Overlay harus PNG");
    }
    if (kind === "background" && meta.format !== "png" && meta.format !== "jpeg") {
      throw new ApiError(415, "VALIDATION", "Latar harus PNG atau JPEG");
    }
    const ext = meta.format === "png" ? "png" : "jpg";
    const key = `org/${user.organizationId}/templates/${version.templateId}/v${version.version}-${Date.now()}/${kind}.${ext}`;
    await this.media.write(key, file.buffer);
    const existing = kind === "overlay" ? version.overlayKey : version.backgroundKey;
    if (!existing) {
      return this.prisma.templateVersion.update({
        where: { id: version.id },
        data: kind === "overlay" ? { overlayKey: key } : { backgroundKey: key },
      });
    }
    return this.spawn(
      version.templateId,
      user.id,
      definition,
      kind === "overlay" ? key : version.overlayKey,
      kind === "background" ? key : version.backgroundKey,
    );
  }

  async preview(user: User, versionId: string) {
    this.requireStaff(user);
    const version = await this.versionForUser(user, versionId);
    const definition = version.definition as TemplateDefinition;
    const shots = [];
    for (let index = 0; index < definition.session.shotCount; index += 1) {
      const svg = `<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#d6d3d1"/><text x="50%" y="54%" font-size="180" text-anchor="middle" fill="#44403c" font-family="sans-serif">${index + 1}</text></svg>`;
      shots.push({ shotIndex: index, jpegBytes: await sharp(Buffer.from(svg)).jpeg().toBuffer() });
    }
    const origin = (process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");
    const qrPng = await QRCode.toBuffer(`${origin}/s/preview`, {
      errorCorrectionLevel: "M",
      width: definition.qr.size,
      margin: 1,
    });
    const jpeg = await renderSheet({
      definition,
      overlayPng: version.overlayKey ? await this.media.read(version.overlayKey) : null,
      background: version.backgroundKey ? await this.media.read(version.backgroundKey) : null,
      shots,
      qrPng,
    });
    const previewKey = `org/${user.organizationId}/templates/${version.templateId}/v${version.version}/preview.jpg`;
    await this.media.write(previewKey, jpeg);
    const updated = await this.prisma.templateVersion.update({
      where: { id: version.id },
      data: { previewKey },
    });
    return this.presentVersion(updated);
  }

  async getVersion(user: User, versionId: string) {
    this.requireStaff(user);
    const version = await this.versionForUser(user, versionId);
    return this.presentVersion(version);
  }

  private presentVersion(version: TemplateVersion) {
    return {
      ...version,
      overlayUrl: version.overlayKey ? this.media.sign(version.overlayKey) : null,
      backgroundUrl: version.backgroundKey ? this.media.sign(version.backgroundKey) : null,
      previewUrl: version.previewKey ? this.media.sign(version.previewKey) : null,
    };
  }

  private async spawn(
    templateId: string,
    userId: string,
    definition: TemplateDefinition,
    overlayKey: string | null,
    backgroundKey: string | null,
  ) {
    const last = await this.prisma.templateVersion.findFirst({
      where: { templateId },
      orderBy: { version: "desc" },
    });
    const created = await this.prisma.templateVersion.create({
      data: {
        id: newId(),
        templateId,
        version: (last?.version ?? 0) + 1,
        definition,
        overlayKey,
        backgroundKey,
        createdById: userId,
      },
    });
    await this.prisma.template.update({
      where: { id: templateId },
      data: { currentVersionId: created.id, name: definition.name },
    });
    return created;
  }

  private definition(input: unknown): TemplateDefinition {
    const parsed = parseTemplateDefinition(input);
    if (!parsed.ok) {
      throw new ApiError(422, "TEMPLATE_INVALID", "Definition template tidak valid", parsed.issues);
    }
    return parsed.definition;
  }

  private async owned(user: User, templateId: string) {
    const template = await this.prisma.template.findFirst({
      where: { id: templateId, organizationId: user.organizationId, deletedAt: null },
    });
    if (!template || !template.currentVersionId) throw new ApiError(404, "NOT_FOUND", "Template tidak ditemukan");
    return template;
  }

  private async current(id: string | null) {
    if (!id) throw new ApiError(404, "NOT_FOUND", "Versi template tidak ditemukan");
    const version = await this.prisma.templateVersion.findUnique({ where: { id } });
    if (!version) throw new ApiError(404, "NOT_FOUND", "Versi template tidak ditemukan");
    return version;
  }

  private async versionForUser(user: User, versionId: string) {
    const version = await this.prisma.templateVersion.findFirst({
      where: { id: versionId, template: { organizationId: user.organizationId, deletedAt: null } },
    });
    if (!version) throw new ApiError(404, "NOT_FOUND", "Versi template tidak ditemukan");
    return version;
  }

  private requireStaff(user: User) {
    if (!isStaff(user.role)) throw new ApiError(404, "NOT_FOUND", "Template tidak ditemukan");
  }
}
