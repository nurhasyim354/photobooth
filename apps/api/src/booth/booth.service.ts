import { Injectable } from "@nestjs/common";
import { BoothDevice, SessionStatus } from "@prisma/client";
import sharp from "sharp";
import QRCode from "qrcode";
import { nanoid } from "nanoid";
import { renderSheet } from "@photobooth/renderer";
import type { TemplateDefinition } from "@photobooth/template-schema";
import { z } from "zod";
import { ApiError } from "../common/api-error";
import { isStaff } from "../auth/auth.service";
import { newId, randomToken, sha256 } from "../common/ids";
import { bearer } from "../common/auth.guard";
import { MediaService } from "../media/media.service";
import { PrismaService } from "../prisma/prisma.service";
import type { User } from "@prisma/client";

const openStates: SessionStatus[] = ["created", "countdown", "capturing", "captured", "review"];

@Injectable()
export class BoothService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
  ) {}

  async authenticate(header: string | undefined): Promise<BoothDevice> {
    const token = bearer(header);
    if (!token) throw new ApiError(401, "UNAUTHENTICATED", "Kunci perangkat tidak ada");
    const device = await this.prisma.boothDevice.findFirst({
      where: { apiKeyHash: sha256(token), status: "active" },
    });
    if (!device) throw new ApiError(401, "UNAUTHENTICATED", "Kunci perangkat tidak berlaku");
    await this.prisma.boothDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    return device;
  }

  async createDevice(user: User, body: unknown) {
    if (!isStaff(user.role)) throw new ApiError(404, "NOT_FOUND", "Tidak ditemukan");
    const parsed = z.object({ name: z.string().min(1).max(80) }).safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Nama perangkat tidak valid");
    const apiKey = randomToken();
    const device = await this.prisma.boothDevice.create({
      data: {
        id: newId(),
        organizationId: user.organizationId,
        name: parsed.data.name,
        apiKeyHash: sha256(apiKey),
      },
    });
    return { device: { id: device.id, name: device.name, status: device.status }, apiKey };
  }

  listDevices(user: User) {
    if (!isStaff(user.role)) throw new ApiError(404, "NOT_FOUND", "Tidak ditemukan");
    return this.prisma.boothDevice.findMany({
      where: { organizationId: user.organizationId },
      include: { projects: true },
      orderBy: { createdAt: "asc" },
    });
  }

  async bindProject(user: User, deviceId: string, body: unknown) {
    if (!isStaff(user.role)) throw new ApiError(404, "NOT_FOUND", "Tidak ditemukan");
    const parsed = z.object({ projectId: z.string().uuid() }).safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Project tidak valid");
    const device = await this.prisma.boothDevice.findFirst({
      where: { id: deviceId, organizationId: user.organizationId, status: "active" },
    });
    const project = await this.prisma.project.findFirst({
      where: { id: parsed.data.projectId, organizationId: user.organizationId, deletedAt: null },
    });
    if (!device || !project) throw new ApiError(404, "NOT_FOUND", "Perangkat atau project tidak ditemukan");
    await this.prisma.boothDeviceProject.upsert({
      where: { deviceId_projectId: { deviceId: device.id, projectId: project.id } },
      update: {},
      create: { deviceId: device.id, projectId: project.id },
    });
    return { ok: true };
  }

  async disableDevice(user: User, deviceId: string) {
    if (!isStaff(user.role)) throw new ApiError(404, "NOT_FOUND", "Tidak ditemukan");
    const device = await this.prisma.boothDevice.findFirst({
      where: { id: deviceId, organizationId: user.organizationId },
    });
    if (!device) throw new ApiError(404, "NOT_FOUND", "Perangkat tidak ditemukan");
    return this.prisma.boothDevice.update({ where: { id: device.id }, data: { status: "disabled" } });
  }

  async openSession(device: BoothDevice, body: unknown) {
    const parsed = z.object({ projectId: z.string().uuid() }).safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Project tidak valid");
    const link = await this.prisma.boothDeviceProject.findFirst({
      where: { deviceId: device.id, projectId: parsed.data.projectId },
      include: { project: { include: { templateVersion: true } } },
    });
    if (!link || link.project.status !== "live" || !link.project.templateVersion) {
      throw new ApiError(403, "DEVICE_FORBIDDEN", "Perangkat tidak boleh membuka sesi ini");
    }
    if (link.project.templateVersion.templateId) {
      const template = await this.prisma.template.findUnique({ where: { id: link.project.templateVersion.templateId } });
      if (!template || template.status !== "active") {
        throw new ApiError(403, "DEVICE_FORBIDDEN", "Template project tidak aktif");
      }
    }
    const definition = link.project.templateVersion.definition as TemplateDefinition;
    const session = await this.prisma.session.create({
      data: {
        id: newId(),
        organizationId: device.organizationId,
        projectId: link.project.id,
        deviceId: device.id,
        templateVersionId: link.project.templateVersion.id,
        templateSnapshot: definition,
        status: "created",
        shotCount: definition.session.shotCount,
        publicCode: nanoid(21),
      },
    });
    const version = link.project.templateVersion;
    return {
      session,
      snapshot: definition,
      downloadUrl: this.downloadUrl(session.publicCode),
      countdownSeconds: link.project.countdownSecondsOverride ?? definition.session.countdownSeconds,
      allowRetake: link.project.allowRetakeOverride ?? definition.session.allowRetake,
      assets: {
        overlayUrl: version.overlayKey ? this.media.sign(version.overlayKey) : null,
        backgroundUrl: version.backgroundKey ? this.media.sign(version.backgroundKey) : null,
      },
    };
  }

  async listBoundProjects(device: BoothDevice) {
    const links = await this.prisma.boothDeviceProject.findMany({
      where: { deviceId: device.id, project: { status: "live", deletedAt: null } },
      include: { project: true },
    });
    return links
      .map((link) => ({ id: link.project.id, name: link.project.name, venue: link.project.venue }))
      .sort((a, b) => a.name.localeCompare(b.name, "id"));
  }

  async addCapture(device: BoothDevice, sessionId: string, shotIndexRaw: string, attemptRaw: string, file?: Express.Multer.File) {
    const session = await this.ownedSession(device, sessionId);
    if (!openStates.includes(session.status)) throw new ApiError(409, "SESSION_STATE", "Sesi tidak menerima foto");
    const shotIndex = Number(shotIndexRaw);
    const attempt = Number(attemptRaw);
    if (!Number.isInteger(shotIndex) || shotIndex < 0 || shotIndex >= session.shotCount) {
      throw new ApiError(400, "VALIDATION", "shotIndex tidak valid");
    }
    if (!Number.isInteger(attempt) || attempt < 1) throw new ApiError(400, "VALIDATION", "attempt tidak valid");
    if (!file) throw new ApiError(400, "VALIDATION", "Berkas tidak ada");
    if (file.size > 12 * 1024 * 1024) throw new ApiError(413, "VALIDATION", "Foto melebihi 12 MB");
    const fitted = await this.limitEdge(file.buffer);
    const meta = await sharp(fitted).metadata();
    const key = `org/${session.organizationId}/projects/${session.projectId}/sessions/${session.id}/captures/${shotIndex}-a${attempt}.jpg`;
    await this.media.write(key, fitted);
    await this.prisma.capture.updateMany({
      where: { sessionId: session.id, shotIndex, selected: true },
      data: { selected: false },
    });
    const capture = await this.prisma.capture.create({
      data: {
        id: newId(),
        sessionId: session.id,
        shotIndex,
        attempt,
        selected: true,
        objectKey: key,
        width: meta.width ?? 0,
        height: meta.height ?? 0,
        bytes: fitted.length,
      },
    });
    await this.prisma.session.update({ where: { id: session.id }, data: { status: "captured" } });
    return capture;
  }

  async render(device: BoothDevice, sessionId: string) {
    const session = await this.ownedSession(device, sessionId);
    if (session.status === "ready") return this.present(session.id);
    const definition = session.templateSnapshot as TemplateDefinition;
    const captures = await this.selected(session.id, session.shotCount);
    const version = await this.prisma.templateVersion.findUnique({ where: { id: session.templateVersionId } });
    const shots = [];
    for (const capture of captures) {
      shots.push({ shotIndex: capture.shotIndex, jpegBytes: await this.media.read(capture.objectKey) });
    }
    const qrPng = await QRCode.toBuffer(this.downloadUrl(session.publicCode), {
      errorCorrectionLevel: "M",
      width: definition.qr.size,
      margin: 1,
    });
    await this.prisma.session.update({ where: { id: session.id }, data: { status: "rendering" } });
    try {
      const jpeg = await renderSheet({
        definition,
        overlayPng: version?.overlayKey ? await this.media.read(version.overlayKey) : null,
        background: version?.backgroundKey ? await this.media.read(version.backgroundKey) : null,
        shots,
        qrPng,
      });
      await this.storeRender(session, jpeg);
      return this.present(session.id);
    } catch (error) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { status: "failed", failureCode: "RENDER_FAILED" },
      });
      throw error instanceof ApiError ? error : new ApiError(422, "VALIDATION", "Gagal menyusun lembar");
    }
  }

  async storeUploadedRender(device: BoothDevice, sessionId: string, file?: Express.Multer.File) {
    const session = await this.ownedSession(device, sessionId);
    if (session.status === "ready") return this.present(session.id);
    await this.selected(session.id, session.shotCount);
    if (!file) throw new ApiError(400, "VALIDATION", "Berkas tidak ada");
    await this.storeRender(session, file.buffer);
    return this.present(session.id);
  }

  async cancel(device: BoothDevice, sessionId: string) {
    const session = await this.ownedSession(device, sessionId);
    if (session.status === "ready" || session.status === "failed" || session.status === "cancelled") {
      throw new ApiError(409, "SESSION_STATE", "Sesi sudah selesai");
    }
    return this.prisma.session.update({
      where: { id: session.id },
      data: { status: "cancelled", failureCode: "cancelled" },
    });
  }

  async fail(device: BoothDevice, sessionId: string, body: unknown) {
    const parsed = z.object({ failureCode: z.string().min(1).max(80) }).safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Kode kegagalan tidak valid");
    const session = await this.ownedSession(device, sessionId);
    if (session.status === "ready") throw new ApiError(409, "SESSION_STATE", "Sesi sudah selesai");
    return this.prisma.session.update({
      where: { id: session.id },
      data: { status: "failed", failureCode: parsed.data.failureCode },
    });
  }

  private async storeRender(session: { id: string; organizationId: string; projectId: string }, jpeg: Buffer) {
    const meta = await sharp(jpeg).metadata();
    const objectKey = `org/${session.organizationId}/projects/${session.projectId}/sessions/${session.id}/render.jpg`;
    const thumbKey = `org/${session.organizationId}/projects/${session.projectId}/sessions/${session.id}/thumb.jpg`;
    const thumb = await sharp(jpeg).resize({ width: 800, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    await this.media.write(objectKey, jpeg);
    await this.media.write(thumbKey, thumb);
    await this.prisma.renderOutput.upsert({
      where: { sessionId: session.id },
      update: { objectKey, thumbKey, width: meta.width ?? 0, height: meta.height ?? 0, bytes: jpeg.length },
      create: {
        id: newId(),
        sessionId: session.id,
        objectKey,
        thumbKey,
        width: meta.width ?? 0,
        height: meta.height ?? 0,
        bytes: jpeg.length,
      },
    });
    await this.prisma.session.update({
      where: { id: session.id },
      data: { status: "ready", completedAt: new Date(), failureCode: null },
    });
  }

  private async selected(sessionId: string, shotCount: number) {
    const captures = await this.prisma.capture.findMany({
      where: { sessionId, selected: true },
      orderBy: { shotIndex: "asc" },
    });
    if (captures.length !== shotCount || captures.some((capture, index) => capture.shotIndex !== index)) {
      throw new ApiError(409, "SESSION_STATE", "Foto terpilih belum lengkap");
    }
    return captures;
  }

  private async ownedSession(device: BoothDevice, sessionId: string) {
    const session = await this.prisma.session.findFirst({ where: { id: sessionId, deviceId: device.id } });
    if (!session) throw new ApiError(404, "NOT_FOUND", "Sesi tidak ditemukan");
    return session;
  }

  private async present(sessionId: string) {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId }, include: { render: true } });
    return {
      session,
      downloadUrl: session ? this.downloadUrl(session.publicCode) : null,
      renderUrl: session?.render ? this.media.sign(session.render.objectKey) : null,
    };
  }

  private downloadUrl(code: string): string {
    const origin = (process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");
    return `${origin}/s/${code}`;
  }

  private async limitEdge(jpeg: Buffer): Promise<Buffer> {
    const meta = await sharp(jpeg).metadata();
    const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0);
    if (longEdge <= 3000) return jpeg;
    return sharp(jpeg).resize({ width: meta.width! >= (meta.height ?? 0) ? 3000 : undefined, height: meta.height! > (meta.width ?? 0) ? 3000 : undefined }).jpeg().toBuffer();
  }
}
