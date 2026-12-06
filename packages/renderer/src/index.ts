import sharp from "sharp";
import type { TemplateDefinition } from "@photobooth/template-schema";

export type ShotInput = { shotIndex: number; jpegBytes: Buffer };

export type RenderSheetInput = {
  definition: TemplateDefinition;
  overlayPng: Buffer | null;
  background: Buffer | null;
  shots: ShotInput[];
  qrPng: Buffer;
};

type Slot = TemplateDefinition["slots"][number];

async function fittedPhoto(jpeg: Buffer, slot: Slot): Promise<Buffer> {
  let pipeline = sharp(jpeg).rotate();
  if (slot.mirror) pipeline = pipeline.flop();
  const meta = await pipeline.metadata();
  const sourceWidth = meta.width ?? 1;
  const sourceHeight = meta.height ?? 1;
  const source = await pipeline.png().toBuffer();

  if (slot.fit === "cover") {
    const scale = Math.max(slot.width / sourceWidth, slot.height / sourceHeight);
    const resizedWidth = Math.max(slot.width, Math.round(sourceWidth * scale));
    const resizedHeight = Math.max(slot.height, Math.round(sourceHeight * scale));
    const left = Math.max(0, Math.floor((resizedWidth - slot.width) / 2));
    const top = Math.max(0, Math.floor((resizedHeight - slot.height) / 2));
    return placeRotated(
      await sharp(source)
        .resize(resizedWidth, resizedHeight)
        .extract({ left, top, width: slot.width, height: slot.height })
        .png()
        .toBuffer(),
      slot,
    );
  }

  const scale = Math.min(slot.width / sourceWidth, slot.height / sourceHeight);
  const resizedWidth = Math.max(1, Math.round(sourceWidth * scale));
  const resizedHeight = Math.max(1, Math.round(sourceHeight * scale));
  const resized = await sharp(source).resize(resizedWidth, resizedHeight).png().toBuffer();
  const left = Math.floor((slot.width - resizedWidth) / 2);
  const top = Math.floor((slot.height - resizedHeight) / 2);
  const contained = await sharp({
    create: {
      width: slot.width,
      height: slot.height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: resized, left, top }])
    .png()
    .toBuffer();
  return placeRotated(contained, slot);
}

async function placeRotated(slotPng: Buffer, slot: Slot): Promise<Buffer> {
  if (slot.rotationDeg === 0) return slotPng;
  const rotated = await sharp(slotPng)
    .rotate(slot.rotationDeg, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const meta = await sharp(rotated).metadata();
  const width = meta.width ?? slot.width;
  const height = meta.height ?? slot.height;
  const left = Math.floor((slot.width - width) / 2);
  const top = Math.floor((slot.height - height) / 2);
  return sharp({
    create: {
      width: slot.width,
      height: slot.height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: rotated, left, top }])
    .png()
    .toBuffer();
}

export async function renderSheet(input: RenderSheetInput): Promise<Buffer> {
  const { definition } = input;
  const byShot = new Map(input.shots.map((shot) => [shot.shotIndex, shot.jpegBytes]));
  for (let index = 0; index < definition.session.shotCount; index += 1) {
    if (!byShot.has(index)) {
      throw new Error(`Foto shot ${index} tidak ada`);
    }
  }

  const layers: sharp.OverlayOptions[] = [];
  if (definition.layers.includes("background") && input.background) {
    const background = await sharp(input.background)
      .resize(definition.canvas.width, definition.canvas.height, { fit: "cover" })
      .png()
      .toBuffer();
    layers.push({ input: background, left: 0, top: 0 });
  }

  for (const slot of definition.slots) {
    const jpeg = byShot.get(slot.shotIndex);
    if (!jpeg) continue;
    layers.push({
      input: await fittedPhoto(jpeg, slot),
      left: slot.x,
      top: slot.y,
    });
  }

  if (definition.layers.includes("overlay") && input.overlayPng) {
    layers.push({ input: input.overlayPng, left: 0, top: 0 });
  }

  const qr = await sharp(input.qrPng)
    .resize(definition.qr.size, definition.qr.size, { fit: "fill" })
    .png()
    .toBuffer();
  layers.push({ input: qr, left: definition.qr.x, top: definition.qr.y });

  return sharp({
    create: {
      width: definition.canvas.width,
      height: definition.canvas.height,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite(layers)
    .jpeg({ quality: definition.output.quality })
    .toBuffer();
}
