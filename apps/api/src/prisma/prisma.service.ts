import { Injectable, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  async onModuleInit() {
    await this.$connect();
    await this.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS project_grants_active_uq
      ON project_grants (project_id, user_id)
      WHERE revoked_at IS NULL
    `);
    await this.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS captures_selected_uq
      ON captures (session_id, shot_index)
      WHERE selected = true
    `);
  }
}
