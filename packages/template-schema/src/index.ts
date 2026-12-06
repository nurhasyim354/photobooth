import { z } from "zod";

export const PRESET_PIXELS = {
  "2x6": { width: 600, height: 1800 },
  "4x6": { width: 1200, height: 1800 },
  "6x4": { width: 1800, height: 1200 },
} as const;

export const presetSchema = z.enum(["2x6", "4x6", "6x4", "custom"]);

const slotSchema = z.object({
  id: z.string().min(1),
  shotIndex: z.number().int().min(0).max(3),
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(50),
  height: z.number().int().min(50),
  rotationDeg: z.number().min(-180).max(180),
  fit: z.enum(["cover", "contain"]),
  mirror: z.boolean(),
});

export const templateDefinitionSchema = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1).max(80),
    canvas: z.object({
      width: z.number().int().min(400).max(6000),
      height: z.number().int().min(400).max(6000),
      dpi: z.union([z.literal(150), z.literal(200), z.literal(300)]),
      preset: presetSchema,
    }),
    session: z.object({
      shotCount: z.number().int().min(1).max(4),
      countdownSeconds: z.number().int().min(1).max(10),
      gapSeconds: z.number().int().min(0).max(5),
      allowRetake: z.boolean(),
      maxRetakesPerShot: z.number().int().min(0).max(5),
      mirrorPreview: z.boolean(),
    }),
    slots: z.array(slotSchema).min(1).max(8),
    qr: z.object({
      x: z.number().int(),
      y: z.number().int(),
      size: z.number().int().min(96).max(400),
    }),
    layers: z.tuple([
      z.literal("background"),
      z.literal("photos"),
      z.literal("overlay"),
    ]),
    output: z.object({
      format: z.literal("jpeg"),
      quality: z.number().int().min(70).max(95),
    }),
  })
  .superRefine((definition, ctx) => {
    const { width, height, preset } = definition.canvas;
    if (preset !== "custom") {
      const expected = PRESET_PIXELS[preset];
      if (width !== expected.width || height !== expected.height) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["canvas"],
          message: `Preset ${preset} memakai ${expected.width}×${expected.height}`,
        });
      }
    }

    const ids = new Set<string>();
    for (const [index, slot] of definition.slots.entries()) {
      if (ids.has(slot.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["slots", index, "id"],
          message: "id slot harus unik",
        });
      }
      ids.add(slot.id);
      if (slot.shotIndex > definition.session.shotCount - 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["slots", index, "shotIndex"],
          message: "shotIndex di luar shotCount",
        });
      }
      if (
        slot.x < 0 ||
        slot.y < 0 ||
        slot.x + slot.width > width ||
        slot.y + slot.height > height
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["slots", index],
          message: "slot harus berada di dalam kanvas",
        });
      }
    }

    for (let shot = 0; shot < definition.session.shotCount; shot += 1) {
      if (!definition.slots.some((slot) => slot.shotIndex === shot)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["slots"],
          message: `shotIndex ${shot} tidak punya slot`,
        });
      }
    }

    const qr = definition.qr;
    if (
      qr.x < 0 ||
      qr.y < 0 ||
      qr.x + qr.size > width ||
      qr.y + qr.size > height
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["qr"],
        message: "persegi qr harus berada di dalam kanvas",
      });
    }
  });

export type TemplateDefinition = z.infer<typeof templateDefinitionSchema>;

export type FieldIssue = { path: string; message: string };

export function parseTemplateDefinition(input: unknown):
  | { ok: true; definition: TemplateDefinition }
  | { ok: false; issues: FieldIssue[] } {
  const result = templateDefinitionSchema.safeParse(input);
  if (result.success) return { ok: true, definition: result.data };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  };
}

export function layoutForPreset(
  name: string,
  preset: keyof typeof PRESET_PIXELS | "custom",
  shotCount: number,
): TemplateDefinition {
  const canvas =
    preset === "custom"
      ? { width: 1200, height: 1800, dpi: 300 as const, preset }
      : { ...PRESET_PIXELS[preset], dpi: 300 as const, preset };
  const qrSize = 160;
  const margin = 40;
  const qr = {
    x: canvas.width - margin - qrSize,
    y: canvas.height - margin - qrSize,
    size: qrSize,
  };
  const bandTop = margin;
  const bandBottom = qr.y - 20;
  const gap = 16;
  const slotHeight = Math.floor(
    (bandBottom - bandTop - gap * (shotCount - 1)) / shotCount,
  );
  const slots = Array.from({ length: shotCount }, (_, shotIndex) => ({
    id: `slot-${shotIndex + 1}`,
    shotIndex,
    x: margin,
    y: bandTop + shotIndex * (slotHeight + gap),
    width: canvas.width - margin * 2,
    height: slotHeight,
    rotationDeg: 0,
    fit: "cover" as const,
    mirror: false,
  }));
  return {
    schemaVersion: 1,
    name,
    canvas,
    session: {
      shotCount,
      countdownSeconds: 3,
      gapSeconds: 1,
      allowRetake: true,
      maxRetakesPerShot: 2,
      mirrorPreview: true,
    },
    slots,
    qr,
    layers: ["background", "photos", "overlay"],
    output: { format: "jpeg", quality: 90 },
  };
}
