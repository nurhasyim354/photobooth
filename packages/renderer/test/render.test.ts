import sharp from "sharp";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { layoutForPreset, parseTemplateDefinition, type TemplateDefinition } from "@photobooth/template-schema";
import { renderSheet } from "../src/index";

async function solidJpeg(width: number, height: number, rgb: { r: number; g: number; b: number }) {
  return sharp({
    create: { width, height, channels: 3, background: rgb },
  })
    .jpeg()
    .toBuffer();
}

function fourUp(): TemplateDefinition {
  const definition = layoutForPreset("Uji", "custom", 4);
  definition.canvas = { width: 1000, height: 1000, dpi: 300, preset: "custom" };
  definition.slots = [0, 1, 2, 3].map((shotIndex) => ({
    id: `slot-${shotIndex}`,
    shotIndex,
    x: shotIndex % 2 === 0 ? 20 : 520,
    y: shotIndex < 2 ? 20 : 400,
    width: 400,
    height: 300,
    rotationDeg: 0,
    fit: "cover" as const,
    mirror: false,
  }));
  definition.qr = { x: 800, y: 820, size: 160 };
  const parsed = parseTemplateDefinition(definition);
  if (!parsed.ok) throw new Error(parsed.issues.map((issue) => issue.message).join("; "));
  return parsed.definition;
}

async function pixel(jpeg: Buffer, x: number, y: number) {
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * info.channels;
  return { r: data[offset], g: data[offset + 1], b: data[offset + 2] };
}

describe("renderSheet", () => {
  it("empat slot cover memakai foto yang berbeda dan ukuran kanvas", async () => {
    const definition = fourUp();
    const colors = [
      { r: 220, g: 20, b: 20 },
      { r: 20, g: 180, b: 40 },
      { r: 20, g: 40, b: 200 },
      { r: 230, g: 200, b: 20 },
    ];
    const shots = await Promise.all(
      colors.map(async (color, shotIndex) => ({
        shotIndex,
        jpegBytes: await solidJpeg(80, 80, color),
      })),
    );
    const qrPng = await QRCode.toBuffer("https://example.test/s/empat", { errorCorrectionLevel: "M", margin: 1, width: 160 });
    const jpeg = await renderSheet({
      definition,
      overlayPng: null,
      background: null,
      shots,
      qrPng,
    });
    const meta = await sharp(jpeg).metadata();
    expect(meta.width).toBe(1000);
    expect(meta.height).toBe(1000);
    const samples = await Promise.all(
      definition.slots.map((slot) => pixel(jpeg, slot.x + 40, slot.y + 40)),
    );
    expect(samples[0].r).toBeGreaterThan(samples[0].b);
    expect(samples[1].g).toBeGreaterThan(samples[1].r);
    expect(samples[2].b).toBeGreaterThan(samples[2].r);
    expect(samples[3].r).toBeGreaterThan(80);
    expect(samples[3].g).toBeGreaterThan(80);
  });

  it("overlay menutup tepi dan latar terlihat pada contain", async () => {
    const definition = layoutForPreset("Uji", "4x6", 1);
    definition.slots[0] = {
      ...definition.slots[0],
      fit: "contain",
      x: 100,
      y: 100,
      width: 400,
      height: 400,
    };
    const background = await sharp({
      create: { width: definition.canvas.width, height: definition.canvas.height, channels: 3, background: { r: 0, g: 0, b: 255 } },
    })
      .jpeg()
      .toBuffer();
    const overlay = await sharp({
      create: {
        width: definition.canvas.width,
        height: definition.canvas.height,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 20, height: 20, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
          })
            .png()
            .toBuffer(),
          left: definition.slots[0].x,
          top: definition.slots[0].y,
        },
      ])
      .png()
      .toBuffer();
    const jpeg = await renderSheet({
      definition,
      overlayPng: overlay,
      background,
      shots: [{ shotIndex: 0, jpegBytes: await solidJpeg(20, 20, { r: 0, g: 255, b: 0 }) }],
      qrPng: await QRCode.toBuffer("https://example.test/s/preview", { width: 160, margin: 0 }),
    });
    const edge = await pixel(jpeg, definition.slots[0].x + 2, definition.slots[0].y + 2);
    expect(edge.r).toBeGreaterThan(200);
    const outsidePhoto = await pixel(jpeg, definition.slots[0].x + 390, definition.slots[0].y + 20);
    expect(outsidePhoto.b).toBeGreaterThan(outsidePhoto.r);
  });

  it("mirror membalik slot tanpa mengubah byte masukan", async () => {
    const definition = layoutForPreset("Uji", "4x6", 1);
    definition.slots[0] = { ...definition.slots[0], x: 0, y: 0, width: 200, height: 100, fit: "cover", mirror: true };
    const original = await sharp({
      create: { width: 20, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 10, height: 10, channels: 3, background: { r: 255, g: 0, b: 0 } },
          })
            .jpeg()
            .toBuffer(),
          left: 0,
          top: 0,
        },
      ])
      .jpeg()
      .toBuffer();
    const before = Buffer.from(original);
    const jpeg = await renderSheet({
      definition,
      overlayPng: null,
      background: null,
      shots: [{ shotIndex: 0, jpegBytes: original }],
      qrPng: await QRCode.toBuffer("https://example.test/s/mirror", { width: 160, margin: 0 }),
    });
    expect(Buffer.compare(before, original)).toBe(0);
    const left = await pixel(jpeg, 20, 40);
    expect(left.r).toBeLessThan(40);
  });

  it("membaca QR pada persegi yang diminta", async () => {
    const definition = fourUp();
    const url = "https://example.test/s/kodepublik123";
    const qrPng = await QRCode.toBuffer(url, { errorCorrectionLevel: "M", margin: 1, width: definition.qr.size });
    const jpeg = await renderSheet({
      definition,
      overlayPng: null,
      background: null,
      shots: await Promise.all(
        [0, 1, 2, 3].map(async (shotIndex) => ({
          shotIndex,
          jpegBytes: await solidJpeg(40, 40, { r: 10, g: 10, b: 10 }),
        })),
      ),
      qrPng,
    });
    const region = await sharp(jpeg)
      .extract({
        left: definition.qr.x,
        top: definition.qr.y,
        width: definition.qr.size,
        height: definition.qr.size,
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const decoded = jsQR(new Uint8ClampedArray(region.data), region.info.width, region.info.height);
    expect(decoded?.data).toBe(url);
  });
});
