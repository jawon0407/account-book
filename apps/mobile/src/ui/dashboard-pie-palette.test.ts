import { describe, expect, it } from "vitest";
import {
  sliceColor,
  sliceColors,
  sliceOutlineColor,
} from "./dashboard-pie-palette";

const existingFills = [
  "#F4A499",
  "#F7C394",
  "#93D1B5",
  "#9FC9EF",
  "#CCB5E6",
  "#F3D99D",
  "#BAAE9D",
  "#ADBECC",
];

// Independent of the palette implementation. WCAG 2.2 relative luminance
// uses linearized sRGB; test the raw ratio, not a rounded display value.
function luminance(hex: string) {
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, channel) => {
    const start = 1 + channel * 2;
    const srgb = parseInt(hex.slice(start, start + 2), 16) / 255;
    const linear =
      srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    return sum + weight * linear;
  }, 0);
}

function contrast(a: string, b: string) {
  const l1 = luminance(a),
    l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe("analysis pie palette", () => {
  it("keeps the eight original category fills and repeats each fill–outline pair together", () => {
    expect(sliceColors).toEqual(existingFills);
    const outlines = existingFills.map((_, i) => sliceOutlineColor(i));
    expect(new Set(outlines).size).toBe(existingFills.length);
    for (let i = 0; i < existingFills.length * 3; i++) {
      const position = i % existingFills.length;
      expect(sliceColor(i)).toBe(existingFills[position]);
      expect(sliceOutlineColor(i)).toBe(outlines[position]);
    }
  });

  it.each(existingFills.map((fill, i) => [i, fill] as const))(
    "outline %i for %s stays opaque and legible against every possible neighbor, including white",
    (i) => {
      const outline = sliceOutlineColor(i);
      expect(outline).toMatch(/^#[0-9A-F]{6}$/i);
      for (const background of [...existingFills, "#FFFFFF"]) {
        expect(
          contrast(outline, background),
          outline + " / " + background,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
