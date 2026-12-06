import { Injectable } from "@nestjs/common";
import { User, UserRole } from "@prisma/client";
import * as argon2 from "argon2";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { ApiError } from "../common/api-error";
import { hashesEqual, newId, randomToken, sha256 } from "../common/ids";
import { PrismaService } from "../prisma/prisma.service";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({ refreshToken: z.string().min(1) });

const resetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(10),
});

const failures = new Map<string, number[]>();

function publicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    organizationId: user.organizationId,
  };
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async login(body: unknown) {
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION", "Email atau sandi tidak valid");
    }
    const email = parsed.data.email.toLowerCase();
    this.assertNotLimited(email);
    const user = await this.prisma.user.findFirst({ where: { email } });
    const passwordOk = user ? await argon2.verify(user.passwordHash, parsed.data.password) : false;
    if (!user || !passwordOk || user.disabledAt) {
      this.recordFailure(email);
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email atau sandi salah");
    }
    const tokens = await this.issue(user);
    return { ...tokens, user: publicUser(user) };
  }

  async refresh(body: unknown) {
    const parsed = refreshSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Refresh token tidak ada");
    const row = await this.consumeRefresh(parsed.data.refreshToken);
    const tokens = await this.issue(row);
    return { ...tokens, user: publicUser(row) };
  }

  async logout(user: User, body: unknown) {
    const parsed = refreshSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Refresh token tidak ada");
    const payload = this.readRefresh(parsed.data.refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({ where: { id: payload.jti } });
    if (!stored || stored.userId !== user.id || !hashesEqual(stored.tokenHash, sha256(parsed.data.refreshToken))) {
      throw new ApiError(401, "UNAUTHENTICATED", "Sesi tidak berlaku");
    }
    if (!stored.revokedAt) {
      await this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      });
    }
    return { ok: true };
  }

  async resetPassword(body: unknown) {
    const parsed = resetSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION", "Tautan atau sandi tidak berlaku");
    const tokenHash = sha256(parsed.data.token);
    const row = await this.prisma.passwordResetToken.findFirst({
      where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!row) throw new ApiError(400, "VALIDATION", "Tautan tidak berlaku");
    const passwordHash = await argon2.hash(parsed.data.password, { type: argon2.argon2id });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: row.userId }, data: { passwordHash } }),
      this.prisma.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      this.prisma.refreshToken.updateMany({
        where: { userId: row.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { ok: true };
  }

  async userFromAccessToken(token: string): Promise<User> {
    if (!token) throw new ApiError(401, "UNAUTHENTICATED", "Masuk diperlukan");
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(token, this.secret("JWT_ACCESS_SECRET")) as jwt.JwtPayload;
    } catch {
      throw new ApiError(401, "UNAUTHENTICATED", "Sesi tidak berlaku");
    }
    if (payload.typ !== "access" || typeof payload.sub !== "string") {
      throw new ApiError(401, "UNAUTHENTICATED", "Sesi tidak berlaku");
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.disabledAt) throw new ApiError(401, "UNAUTHENTICATED", "Sesi tidak berlaku");
    return user;
  }

  async createResetLink(userId: string): Promise<string> {
    const token = randomToken();
    await this.prisma.passwordResetToken.create({
      data: {
        id: newId(),
        userId,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const origin = (process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");
    return `${origin}/reset-password?token=${encodeURIComponent(token)}`;
  }

  me(user: User) {
    return publicUser(user);
  }

  private async issue(user: User) {
    const accessToken = jwt.sign({ sub: user.id, typ: "access" }, this.secret("JWT_ACCESS_SECRET"), {
      expiresIn: "15m",
    });
    const jti = newId();
    const refreshToken = jwt.sign({ sub: user.id, typ: "refresh", jti }, this.secret("JWT_REFRESH_SECRET"), {
      expiresIn: "30d",
    });
    await this.prisma.refreshToken.create({
      data: {
        id: jti,
        userId: user.id,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    return { accessToken, refreshToken, expiresIn: 900 };
  }

  private async consumeRefresh(token: string): Promise<User> {
    const payload = this.readRefresh(token);
    const stored = await this.prisma.refreshToken.findUnique({ where: { id: payload.jti } });
    if (
      !stored ||
      stored.revokedAt ||
      stored.expiresAt.getTime() <= Date.now() ||
      !hashesEqual(stored.tokenHash, sha256(token))
    ) {
      throw new ApiError(401, "UNAUTHENTICATED", "Sesi tidak berlaku");
    }
    const user = await this.prisma.user.findUnique({ where: { id: stored.userId } });
    if (!user || user.disabledAt) throw new ApiError(401, "UNAUTHENTICATED", "Sesi tidak berlaku");
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    return user;
  }

  private readRefresh(token: string): { sub: string; jti: string } {
    try {
      const payload = jwt.verify(token, this.secret("JWT_REFRESH_SECRET")) as jwt.JwtPayload;
      if (payload.typ !== "refresh" || typeof payload.sub !== "string" || typeof payload.jti !== "string") {
        throw new Error("jenis token");
      }
      return { sub: payload.sub, jti: payload.jti };
    } catch {
      throw new ApiError(401, "UNAUTHENTICATED", "Sesi tidak berlaku");
    }
  }

  private secret(name: string): string {
    const value = process.env[name];
    if (!value || value.length < 16) throw new ApiError(500, "INTERNAL", "Konfigurasi rahasia belum diisi");
    return value;
  }

  private assertNotLimited(email: string) {
    const now = Date.now();
    const recent = (failures.get(email) ?? []).filter((at) => now - at < 15 * 60 * 1000);
    failures.set(email, recent);
    if (recent.length >= 10) {
      throw new ApiError(429, "VALIDATION", "Terlalu banyak percobaan. Coba lagi nanti.");
    }
  }

  private recordFailure(email: string) {
    const recent = failures.get(email) ?? [];
    recent.push(Date.now());
    failures.set(email, recent);
  }
}

export function isStaff(role: UserRole): boolean {
  return role === "owner" || role === "project_admin";
}
