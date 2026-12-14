// Keep each fill with its selection stroke so both cycle together for charts
// with more categories than there are colors.
const slices = [
  ["#F4A499", "#642F28"],
  ["#F7C394", "#5C361B"],
  ["#93D1B5", "#1E4633"],
  ["#9FC9EF", "#23425C"],
  ["#CCB5E6", "#4A375E"],
  ["#F3D99D", "#4E3C19"],
  ["#BAAE9D", "#473E30"],
  ["#ADBECC", "#314150"],
] as const;

export const sliceColors = slices.map(([fill]) => fill);
const sliceAt = (index: number) => slices[index % slices.length]!;
export const sliceColor = (index: number) => sliceAt(index)[0];
export const sliceOutlineColor = (index: number) => sliceAt(index)[1];
