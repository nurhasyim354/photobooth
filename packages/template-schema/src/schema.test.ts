import { describe, expect, it } from "vitest";
import { layoutForPreset, parseTemplateDefinition } from "./index";

describe("template definition", () => {
  it("menerima layout 4 foto", () => {
    const definition = layoutForPreset("Strip", "4x6", 4);
    expect(parseTemplateDefinition(definition).ok).toBe(true);
  });

  it("menolak shotCount 0 atau 5, slot di luar kanvas, shotIndex hilang, dan qr di luar kanvas", () => {
    const base = layoutForPreset("Strip", "4x6", 1);
    expect(parseTemplateDefinition({ ...base, session: { ...base.session, shotCount: 0 } }).ok).toBe(false);
    expect(parseTemplateDefinition({ ...base, session: { ...base.session, shotCount: 5 } }).ok).toBe(false);

    const outside = structuredClone(base);
    outside.slots[0].x = 1100;
    outside.slots[0].width = 200;
    expect(parseTemplateDefinition(outside).ok).toBe(false);

    const missing = layoutForPreset("Strip", "4x6", 2);
    missing.slots = missing.slots.filter((slot) => slot.shotIndex === 0);
    const missingResult = parseTemplateDefinition(missing);
    expect(missingResult.ok).toBe(false);

    const qr = structuredClone(base);
    qr.qr = { x: 1100, y: 1700, size: 160 };
    expect(parseTemplateDefinition(qr).ok).toBe(false);
  });
});
