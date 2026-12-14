// Keep the Figma disk unchanged. Reserve real native bounds for the selected tip.
export const pieDiameter = 154;
export const selectedPieScale = 1.05;
export const pieGutter = Math.ceil((pieDiameter * (selectedPieScale - 1)) / 2);
export const pieCanvasSize = pieDiameter + 2 * pieGutter;
