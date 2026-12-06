import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import sharp from "sharp";
import { layoutForPreset } from "@photobooth/template-schema";
import { AppModule } from "../src/app.module";
import { ApiExceptionFilter } from "../src/common/api-exception.filter";
import { PrismaService } from "../src/prisma/prisma.service";

process.env.MEDIA_ROOT = process.env.MEDIA_ROOT ?? path.join(os.tmpdir(), "photobooth-test-media");
process.env.WEB_ORIGIN = "http://localhost:3000";
process.env.API_PUBLIC_URL = "http://localhost:4000";
process.env.JWT_ACCESS_SECRET = "test-access-secret-value";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-value";
process.env.MEDIA_SIGNING_SECRET = "test-media-secret-value";

describe("api", () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.MEDIA_ROOT = await mkdtemp(path.join(os.tmpdir(), "pb-media-"));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("v1");
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
    const prisma = app.get(PrismaService);
    await prisma.$executeRawUnsafe(
      "TRUNCATE TABLE render_outputs, captures, sessions, booth_device_projects, booth_devices, password_reset_tokens, refresh_tokens, project_grants, projects, template_versions, templates, users, organizations CASCADE",
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it("login, akses project, dan sesi contoh", async () => {
    const prisma = app.get(PrismaService);
    const { newId } = await import("../src/common/ids");
    const argon2 = await import("argon2");
    const org = await prisma.organization.create({ data: { id: newId(), name: "Uji", slug: "uji" } });
    await prisma.user.create({
      data: {
        id: newId(),
        organizationId: org.id,
        email: "owner@uji.local",
        name: "Owner",
        role: "owner",
        passwordHash: await argon2.hash("RahasiaPanjang1", { type: argon2.argon2id }),
      },
    });

    const bad = await request(app.getHttpServer()).post("/v1/auth/login").send({ email: "owner@uji.local", password: "salah" });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("INVALID_CREDENTIALS");

    const missing = await request(app.getHttpServer()).get("/v1/projects");
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe("UNAUTHENTICATED");

    const login = await request(app.getHttpServer()).post("/v1/auth/login").send({ email: "owner@uji.local", password: "RahasiaPanjang1" });
    expect(login.status).toBe(201);
    expect(login.body.accessToken).toBeTypeOf("string");
    const ownerToken = login.body.accessToken as string;

    const definition = layoutForPreset("Strip", "4x6", 1);
    const template = await request(app.getHttpServer())
      .post("/v1/templates")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Strip", definition });
    expect(template.status).toBe(201);
    const versionId = template.body.currentVersion.id as string;

    const projectA = await request(app.getHttpServer())
      .post("/v1/projects")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Acara A", slug: "acara-a" });
    const projectB = await request(app.getHttpServer())
      .post("/v1/projects")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Acara B", slug: "acara-b" });
    expect(projectA.status).toBe(201);

    const guestGrant = await request(app.getHttpServer())
      .post(`/v1/projects/${projectA.body.id}/grants`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ email: "tamu@uji.local", name: "Tamu", role: "guest" });
    expect(guestGrant.status).toBe(201);
    const token = new URL(guestGrant.body.resetUrl).searchParams.get("token");
    await request(app.getHttpServer()).post("/v1/auth/password-reset").send({ token, password: "SandiTamu123" });
    const guestLogin = await request(app.getHttpServer()).post("/v1/auth/login").send({ email: "tamu@uji.local", password: "SandiTamu123" });
    const guestToken = guestLogin.body.accessToken as string;

    const hidden = await request(app.getHttpServer())
      .get(`/v1/projects/${projectB.body.id}`)
      .set("Authorization", `Bearer ${guestToken}`);
    expect(hidden.status).toBe(404);

    const all = await request(app.getHttpServer()).get("/v1/projects").set("Authorization", `Bearer ${ownerToken}`);
    expect(all.body).toHaveLength(2);

    const clientGrant = await request(app.getHttpServer())
      .post(`/v1/projects/${projectA.body.id}/grants`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ email: "klien@uji.local", name: "Klien", role: "client" });
    const clientTokenRaw = new URL(clientGrant.body.resetUrl).searchParams.get("token");
    await request(app.getHttpServer()).post("/v1/auth/password-reset").send({ token: clientTokenRaw, password: "SandiKlien123" });
    const clientLogin = await request(app.getHttpServer()).post("/v1/auth/login").send({ email: "klien@uji.local", password: "SandiKlien123" });
    const clientToken = clientLogin.body.accessToken as string;
    const guestOnB = await request(app.getHttpServer())
      .post(`/v1/projects/${projectB.body.id}/grants`)
      .set("Authorization", `Bearer ${clientToken}`)
      .send({ email: "lain@uji.local", name: "Lain", role: "guest" });
    expect(guestOnB.status).toBe(404);
    const guestOnA = await request(app.getHttpServer())
      .post(`/v1/projects/${projectA.body.id}/grants`)
      .set("Authorization", `Bearer ${clientToken}`)
      .send({ email: "undangan@uji.local", name: "Undangan", role: "guest" });
    expect(guestOnA.status).toBe(201);

    await request(app.getHttpServer())
      .patch(`/v1/projects/${projectA.body.id}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ templateVersionId: versionId, status: "live" })
      .expect(200);

    const device = await request(app.getHttpServer())
      .post("/v1/devices")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Mesin uji" });
    await request(app.getHttpServer())
      .post(`/v1/devices/${device.body.device.id}/projects`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ projectId: projectA.body.id });

    const session = await request(app.getHttpServer())
      .post("/v1/booth/sessions")
      .set("Authorization", `Bearer ${device.body.apiKey}`)
      .send({ projectId: projectA.body.id });
    expect(session.status).toBe(201);
    expect(session.body.session.publicCode).toHaveLength(21);
    const tooSoon = await request(app.getHttpServer()).get(`/v1/public/sessions/${session.body.session.publicCode}`);
    expect(tooSoon.status).toBe(404);

    const jpeg = await sharp({ create: { width: 40, height: 30, channels: 3, background: "red" } }).jpeg().toBuffer();
    await request(app.getHttpServer())
      .post(`/v1/booth/sessions/${session.body.session.id}/captures`)
      .set("Authorization", `Bearer ${device.body.apiKey}`)
      .field("shotIndex", "0")
      .field("attempt", "1")
      .attach("file", jpeg, "shot.jpg")
      .expect(201);
    const rendered = await request(app.getHttpServer())
      .post(`/v1/booth/sessions/${session.body.session.id}/render`)
      .set("Authorization", `Bearer ${device.body.apiKey}`);
    expect(rendered.status).toBe(201);
    const pub = await request(app.getHttpServer()).get(`/v1/public/sessions/${session.body.session.publicCode}`);
    expect(pub.status).toBe(200);
    expect(pub.body.renderUrl).toContain("/v1/media");
    expect(pub.body.email).toBeUndefined();

    const logout = await request(app.getHttpServer())
      .post("/v1/auth/logout")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ refreshToken: login.body.refreshToken });
    expect(logout.status).toBe(201);
    const reused = await request(app.getHttpServer()).post("/v1/auth/refresh").send({ refreshToken: login.body.refreshToken });
    expect(reused.status).toBe(401);
  });
});
